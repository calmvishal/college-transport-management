import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/apiAuth";
import { canDriverMarkAttendance, canStudentCoordinateRoute } from "@/lib/permissions";
import {
  createBooking,
  findExistingBooking,
  getAllStudents,
  getAttendanceForDate,
  getBookingsForDate,
  getDailyOperationsForDate,
  getVehicleStatusForDate,
  initDailyOperation,
  upsertAttendance,
} from "@/lib/repository";
import {
  addSaitmAudit,
  deleteAttendanceNote,
  getAllStudentMeta,
  listAttendanceNotesForDate,
  listRoutes,
  listStops,
  upsertAttendanceNote,
} from "@/lib/saitmStore";
import {
  buildStudentDailyViews,
  buildVehicleSentMap,
  enrichAndSortByStopSequence,
} from "@/lib/transportLogic";
import { todayKey } from "@/lib/dateUtils";
import { v4 as uuid } from "uuid";

async function authorizeRouteAccess(session: any, routeCode: string, date: string) {
  if (session.user.role === "incharge" && session.user.route === routeCode) {
    return { allowed: true, roleLabel: "incharge", reason: "Incharge full access" };
  }
  if (session.user.role === "student" && canStudentCoordinateRoute(session.user.studentId, routeCode)) {
    return { allowed: true, roleLabel: "coordinator", reason: "Student Coordinator access" };
  }
  if (session.user.role === "driver" && session.user.route === routeCode) {
    const perm = await canDriverMarkAttendance({
      driverIdOrUserId: session.user.id,
      vehicleId: session.user.vehicleId,
      routeCode,
      date,
    });
    return { allowed: perm.allowed, roleLabel: "driver", reason: perm.reason };
  }
  return { allowed: false, roleLabel: "none", reason: "Not authorized for this route." };
}

/** GET /api/attendance/shared?date=yyyy-MM-dd&routeCode=Route+15
 * Unified stop-ordered attendance workspace shared by Incharge, Coordinator,
 * and authorized Driver — single source of truth. */
export async function GET(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date") || todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date must be yyyy-MM-dd." }, { status: 400 });
  }
  const defaultRoute =
    session.user.role === "student" && (session.user.coordinatorRoutes || []).length > 0
      ? session.user.coordinatorRoutes[0]
      : session.user.route;
  const routeCode = searchParams.get("routeCode") || defaultRoute;

  const auth = await authorizeRouteAccess(session, routeCode, date);
  // Drivers may view read-only roster even without active mark permission
  const canView = auth.allowed || (session.user.role === "driver" && session.user.route === routeCode);
  if (!canView) {
    return NextResponse.json({ error: auth.reason }, { status: 403 });
  }

  const [students, bookings, dailyOps, vehicleStatuses, attendance] = await Promise.all([
    getAllStudents(),
    getBookingsForDate(date),
    getDailyOperationsForDate(date),
    getVehicleStatusForDate(date),
    getAttendanceForDate(date),
  ]);

  const routeStudents = students.filter((s) => s.route === routeCode && s.status === "Active");
  const vehicleSentMap = buildVehicleSentMap(vehicleStatuses);
  const baseViews = buildStudentDailyViews({
    date,
    students: routeStudents,
    bookings,
    dailyOps,
    vehicleSentMap,
    attendance,
  });

  const stops = listStops(routeCode);
  const routeObj = listRoutes().find((r) => r.routeCode === routeCode);
  const notes = listAttendanceNotesForDate(date, routeCode);
  const ordered = enrichAndSortByStopSequence({
    views: baseViews,
    stops,
    studentMeta: getAllStudentMeta(),
    notes,
  });

  // Compute summary distinguishing total booked vs present vs absent vs pending vs hostelers
  const bookedIds = new Set(ordered.map((v) => v.studentId));
  const summary = {
    totalBooked: ordered.length,
    present: ordered.filter((v) => v.attendance === "Present").length,
    absent: ordered.filter(
      (v) => v.attendance === "Absent - Student" || v.attendance === "Absent - Vehicle Not Sent"
    ).length,
    pending: ordered.filter((v) => v.attendance === "Pending").length,
    hostelers: ordered.filter((v) => v.isRegularHosteler || v.note?.noteType === "single_day_hosteler").length,
    notesCount: notes.length,
  };

  // Eligible unbooked students who can be manually added by authorized users
  const unbookedStudents = routeStudents
    .filter((s) => !bookedIds.has(s.studentId))
    .map((s) => ({ studentId: s.studentId, name: s.name, defaultVehicleId: s.defaultVehicleId }));

  return NextResponse.json({
    date,
    routeCode,
    routeName: routeObj?.name || `SAITM ${routeCode}`,
    canEdit: auth.allowed,
    roleLabel: auth.roleLabel,
    permissionReason: auth.reason,
    stops,
    roster: ordered,
    summary,
    unbookedStudents,
  });
}

const saveSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  routeCode: z.string().min(1),
  marks: z.array(
    z.object({
      studentId: z.string().min(1),
      status: z.enum(["Present", "Absent - Student"]),
      absenceReason: z.string().optional().default(""),
    })
  ),
  notes: z
    .array(
      z.object({
        studentId: z.string().min(1),
        noteType: z.enum(["single_day_hosteler", "special_pickup", "temp_route_change", "other"]),
        noteText: z.string(),
      })
    )
    .optional()
    .default([]),
  manualAddStudentIds: z.array(z.string()).optional().default([]),
});

/** POST /api/attendance/shared — saves marks, single-day notes, and optional
 * manual student additions to the single centralized attendance store. */
export async function POST(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const { date, routeCode, marks, notes, manualAddStudentIds } = parsed.data;
  const auth = await authorizeRouteAccess(session, routeCode, date);
  if (!auth.allowed) {
    return NextResponse.json({ error: auth.reason }, { status: 403 });
  }

  const students = await getAllStudents();
  const studentMap = new Map(students.filter((s) => s.route === routeCode).map((s) => [s.studentId, s]));
  const timestamp = new Date().toISOString();
  const actor = session.user.name || session.user.id;

  // Handle manually added eligible students first (recorded in audit log)
  for (const stuId of manualAddStudentIds) {
    const stu = studentMap.get(stuId);
    if (!stu) continue;
    const existing = await findExistingBooking(stuId, date);
    if (!existing) {
      await createBooking({
        bookingId: uuid(),
        travelDate: date,
        studentId: stuId,
        defaultVehicleId: stu.defaultVehicleId,
        bookingStatus: "Booked",
        timestamp,
      });
      await initDailyOperation({
        date,
        studentId: stuId,
        defaultVehicleId: stu.defaultVehicleId,
        operationalVehicleId: stu.defaultVehicleId,
        clubbed: false,
        changedBy: actor,
        changedAt: timestamp,
        reason: "Manually added during attendance",
      });
      addSaitmAudit(actor, "MANUAL_ADD_ATTENDANCE", "Attendance", `${date}:${stuId}`, "", stu.name);
    }
  }

  const dailyOps = await getDailyOperationsForDate(date);
  const opByStudent = new Map(dailyOps.map((o) => [o.studentId, o.operationalVehicleId]));

  let savedCount = 0;
  for (const m of marks) {
    const stu = studentMap.get(m.studentId);
    if (!stu) continue;
    const opVehicleId = opByStudent.get(m.studentId) || stu.defaultVehicleId;
    await upsertAttendance({
      attendanceId: `${date}-${m.studentId}`,
      date,
      studentId: m.studentId,
      studentName: stu.name,
      defaultVehicleId: stu.defaultVehicleId,
      operationalVehicleId: opVehicleId,
      vehicleId: opVehicleId,
      driverId: actor,
      status: m.status,
      absenceReason: m.status === "Present" ? "" : m.absenceReason,
      timestamp,
    });
    savedCount++;
  }

  // Save/clear single-day notes without altering permanent student profile
  for (const n of notes) {
    if (!studentMap.has(n.studentId)) continue;
    if (!n.noteText.trim()) {
      deleteAttendanceNote(date, n.studentId);
    } else {
      upsertAttendanceNote({
        date,
        studentId: n.studentId,
        route: routeCode,
        noteType: n.noteType,
        noteText: n.noteText.trim(),
        createdBy: actor,
        updatedAt: timestamp,
      });
    }
  }

  addSaitmAudit(
    actor,
    "SAVE_ATTENDANCE",
    "Attendance",
    `${date}:${routeCode}`,
    "",
    `${auth.roleLabel} saved ${savedCount} mark(s), ${notes.length} note(s)`
  );

  return NextResponse.json({ success: true, savedCount });
}
