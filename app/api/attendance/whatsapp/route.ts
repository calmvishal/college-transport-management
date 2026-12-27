import { NextResponse } from "next/server";
import { requireSession } from "@/lib/apiAuth";
import { canStudentCoordinateRoute } from "@/lib/permissions";
import {
  getAllStudents,
  getAttendanceForDate,
  getBookingsForDate,
  getDailyOperationsForDate,
  getVehicleStatusForDate,
} from "@/lib/repository";
import {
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
import { buildWhatsAppAttendanceMessage } from "@/lib/whatsapp";

/** GET /api/attendance/whatsapp?date=yyyy-MM-dd&routeCode=Route+15
 * Generates the exact SAITM WhatsApp attendance share message strictly from
 * persisted database records ordered by route stop sequence. */
export async function GET(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date=yyyy-MM-dd is required." }, { status: 400 });
  }
  const routeCode = searchParams.get("routeCode") || session.user.route;

  const allowed =
    (session.user.role === "incharge" && session.user.route === routeCode) ||
    (session.user.role === "driver" && session.user.route === routeCode) ||
    (session.user.role === "student" && canStudentCoordinateRoute(session.user.studentId, routeCode));
  if (!allowed) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  const [students, bookings, dailyOps, vehicleStatuses, attendance] = await Promise.all([
    getAllStudents(),
    getBookingsForDate(date),
    getDailyOperationsForDate(date),
    getVehicleStatusForDate(date),
    getAttendanceForDate(date),
  ]);

  const routeStudents = students.filter((s) => s.route === routeCode);
  const vehicleSentMap = buildVehicleSentMap(vehicleStatuses);
  const baseViews = buildStudentDailyViews({
    date,
    students: routeStudents,
    bookings,
    dailyOps,
    vehicleSentMap,
    attendance,
  });

  const notes = listAttendanceNotesForDate(date, routeCode);
  const notesByStudent = new Map(notes.map((n) => [n.studentId, n]));
  const stops = listStops(routeCode);
  const routeObj = listRoutes().find((r) => r.routeCode === routeCode);

  const orderedViews = enrichAndSortByStopSequence({
    views: baseViews,
    stops,
    studentMeta: getAllStudentMeta(),
    notes,
  });

  const result = buildWhatsAppAttendanceMessage({
    routeName: routeObj?.name || `SAITM ${routeCode}`,
    date,
    orderedViews,
    notesByStudent,
  });

  return NextResponse.json(result);
}
