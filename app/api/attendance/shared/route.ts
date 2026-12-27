import { NextResponse } from "next/server";
import { z } from "zod";
import { v4 as uuid } from "uuid";
import { requireSession } from "@/lib/apiAuth";
import { canDriverMarkAttendance, canStudentCoordinateRoute } from "@/lib/permissions";
import {
  bulkUpsertAttendance,
  createBooking,
  findExistingBooking,
  getAllStudents,
  getAllVehicles,
  getAttendanceForDate,
  getBookingsForDate,
  getDailyOperationsForDate,
  getVehicleStatusForDate,
  initDailyOperation,
} from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbBulkDeleteAttendanceNotes,
  dbBulkUpsertAttendanceNotes,
  dbGetAllStudentMeta,
  dbListAttendanceNotesForDate,
  dbListRoutes,
  dbListStops,
} from "@/lib/supabaseSaitmStore";
import {
  buildStudentDailyViews,
  buildVehicleSentMap,
  enrichAndSortByStopSequence,
} from "@/lib/transportLogic";
import { todayKey } from "@/lib/dateUtils";

async function authorizeRouteAccess(session: any, routeCode: string, date: string) {
  if (session.user.role === "incharge" && session.user.route === routeCode) {
    return { allowed: true, roleLabel: "incharge", reason: "Incharge full access" };
  }
  if (
    session.user.role === "student" &&
    (await canStudentCoordinateRoute(session.user.studentId, routeCode))
  ) {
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
  const canView = auth.allowed || (session.user.role === "driver" && session.user.route === routeCode);
  if (!canView) return NextResponse.json({ error: auth.reason }, { status: 403 });

  const [students, vehicles, bookings, dailyOps, vehicleStatuses, attendance, stops, routes, notes, meta] =
    await Promise.all([
      getAllStudents(),
      getAllVehicles(),
      getBookingsForDate(date),
      getDailyOperationsForDate(date),
      getVehicleStatusForDate(date),
      getAttendanceForDate(date),
      dbListStops(routeCode),
      dbListRoutes(),
      dbListAttendanceNotesForDate(date, routeCode),
      dbGetAllStudentMeta(),
    ]);

  const vehicleNameById = new Map(vehicles.map((v) => [v.vehicleId, v.vehicleNumber]));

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

  const routeObj = routes.find((r) => r.routeCode === routeCode);
  const ordered = enrichAndSortByStopSequence({
    views: baseViews,
    stops,
    studentMeta: meta,
    notes,
  }).map((row) => ({
    ...row,
    defaultVehicleNumber: vehicleNameById.get(row.defaultVehicleId) || row.defaultVehicleId,
    operationalVehicleNumber: row.operationalVehicleId
      ? vehicleNameById.get(row.operationalVehicleId) || row.operationalVehicleId
      : null,
  }));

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
  if (!auth.allowed) return NextResponse.json({ error: auth.reason }, { status: 403 });

  const students = await getAllStudents();
  const studentMap = new Map(students.filter((s) => s.route === routeCode).map((s) => [s.studentId, s]));
  const timestamp = new Date().toISOString();
  const actor = session.user.name || session.user.id;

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
      await dbAddSaitmAudit(actor, "MANUAL_ADD_ATTENDANCE", "Attendance", `${date}:${stuId}`, "", stu.name);
    }
  }

  const dailyOps = await getDailyOperationsForDate(date);
  const opByStudent = new Map(dailyOps.map((o) => [o.studentId, o.operationalVehicleId]));

  // Single batched attendance upsert (was N x 2 sequential DB round trips!)
  const attendanceBatch = marks
    .map((m) => {
      const stu = studentMap.get(m.studentId);
      if (!stu) return null;
      const opVehicleId = opByStudent.get(m.studentId) || stu.defaultVehicleId;
      return {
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
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const notesToUpsert = notes
    .filter((n) => studentMap.has(n.studentId) && n.noteText.trim())
    .map((n) => ({
      date,
      studentId: n.studentId,
      route: routeCode,
      noteType: n.noteType,
      noteText: n.noteText.trim(),
      createdBy: actor,
      updatedAt: timestamp,
    }));
  const noteIdsToDelete = notes
    .filter((n) => studentMap.has(n.studentId) && !n.noteText.trim())
    .map((n) => n.studentId);

  await Promise.all([
    bulkUpsertAttendance(attendanceBatch),
    dbBulkUpsertAttendanceNotes(date, routeCode, notesToUpsert),
    dbBulkDeleteAttendanceNotes(date, noteIdsToDelete),
  ]);

  const savedCount = attendanceBatch.length;

  await dbAddSaitmAudit(
    actor,
    "SAVE_ATTENDANCE",
    "Attendance",
    `${date}:${routeCode}`,
    "",
    `${auth.roleLabel} saved ${savedCount} mark(s), ${notes.length} note(s)`
  );

  return NextResponse.json({ success: true, savedCount });
}
