import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { canDriverMarkAttendance } from "@/lib/permissions";
import {
  getAllStudents,
  getAttendanceForDate,
  getBookingsForDate,
  getDailyOperationsForDate,
  getVehicleStatusForDate,
  upsertAttendance,
} from "@/lib/repository";
import {
  addSaitmAudit,
  getAllStudentMeta,
  listAttendanceNotesForDate,
  listRoutes,
  listStops,
} from "@/lib/saitmStore";
import {
  buildStudentDailyViews,
  buildVehicleSentMap,
  enrichAndSortByStopSequence,
} from "@/lib/transportLogic";

/** GET /api/attendance?date=yyyy-MM-dd — driver's stop-ordered roster,
 * route stop timings, hosteler flags, single-day notes, and active
 * attendance permission status. */
export async function GET(req: Request) {
  const session = await requireRole(["driver"]);
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "A valid ?date=yyyy-MM-dd is required." }, { status: 400 });
  }

  const vehicleId = session.user.vehicleId;
  if (!vehicleId) {
    return NextResponse.json({ error: "This driver has no assigned vehicle." }, { status: 400 });
  }

  const [students, bookings, dailyOps, vehicleStatuses, attendance, permission] = await Promise.all([
    getAllStudents(),
    getBookingsForDate(date),
    getDailyOperationsForDate(date),
    getVehicleStatusForDate(date),
    getAttendanceForDate(date),
    canDriverMarkAttendance({
      driverIdOrUserId: session.user.id,
      vehicleId,
      routeCode: session.user.route,
      date,
    }),
  ]);

  const vehicleSentMap = buildVehicleSentMap(vehicleStatuses);
  const allViews = buildStudentDailyViews({
    date,
    students,
    bookings,
    dailyOps,
    vehicleSentMap,
    attendance,
  });

  const stops = listStops(session.user.route);
  const routeObj = listRoutes().find((r) => r.routeCode === session.user.route);
  const notes = listAttendanceNotesForDate(date, session.user.route);
  const roster = enrichAndSortByStopSequence({
    views: allViews.filter((v) => v.operationalVehicleId === vehicleId),
    stops,
    studentMeta: getAllStudentMeta(),
    notes,
  });
  const vehicleSent = vehicleSentMap.get(vehicleId) ?? null;

  return NextResponse.json({
    date,
    routeCode: session.user.route,
    routeName: routeObj?.name || `SAITM ${session.user.route}`,
    vehicleId,
    vehicleSent,
    stops,
    roster,
    permission,
  });
}

const submitSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marks: z
    .array(
      z.object({
        studentId: z.string(),
        present: z.boolean(),
        absenceReason: z.string().optional().default(""),
      })
    )
    .min(1),
});

/** POST /api/attendance — enforces driver attendance permissions AND
 * verifies every submitted student belongs to this driver's operational
 * roster for the requested date. */
export async function POST(req: Request) {
  const session = await requireRole(["driver"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { date, marks } = parsed.data;
  const vehicleId = session.user.vehicleId;

  const permission = await canDriverMarkAttendance({
    driverIdOrUserId: session.user.id,
    vehicleId,
    routeCode: session.user.route,
    date,
  });
  if (!permission.allowed) {
    return NextResponse.json({ error: permission.reason }, { status: 403 });
  }

  const [students, bookings, dailyOps, vehicleStatuses] = await Promise.all([
    getAllStudents(),
    getBookingsForDate(date),
    getDailyOperationsForDate(date),
    getVehicleStatusForDate(date),
  ]);
  const vehicleSentMap = buildVehicleSentMap(vehicleStatuses);
  const vehicleSent = vehicleSentMap.get(vehicleId);

  if (vehicleSent === false) {
    return NextResponse.json(
      {
        error:
          "This vehicle is marked Not Sent for this date. All scheduled students are automatically " +
          "Absent - Vehicle Not Sent; no manual attendance is needed.",
      },
      { status: 409 }
    );
  }

  // Verify submitted students are actually on this driver's operational roster
  const opByStudent = new Map(dailyOps.map((o) => [o.studentId, o.operationalVehicleId]));
  const bookingByStudent = new Map(bookings.map((b) => [b.studentId, b.defaultVehicleId]));

  const timestamp = new Date().toISOString();
  let updatedCount = 0;

  for (const mark of marks) {
    const student = students.find((s) => s.studentId === mark.studentId && s.route === session.user.route);
    if (!student) continue;
    const opVeh = opByStudent.get(mark.studentId) || bookingByStudent.get(mark.studentId);
    if (opVeh !== vehicleId) continue;

    await upsertAttendance({
      attendanceId: `${date}-${mark.studentId}`,
      date,
      studentId: mark.studentId,
      studentName: student.name,
      defaultVehicleId: student.defaultVehicleId,
      operationalVehicleId: vehicleId,
      vehicleId,
      driverId: session.user.id,
      status: mark.present ? "Present" : "Absent - Student",
      absenceReason: mark.present ? "" : mark.absenceReason,
      timestamp,
    });
    updatedCount++;
  }

  addSaitmAudit(
    session.user.name || session.user.id,
    "MARK_ATTENDANCE",
    "Attendance",
    `${date}:${vehicleId}`,
    "",
    `Driver marked ${updatedCount} student(s)`
  );

  return NextResponse.json({ success: true, count: updatedCount });
}
