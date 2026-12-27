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
import { buildWhatsAppAttendanceMessage } from "@/lib/whatsapp";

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
    (session.user.role === "student" && (await canStudentCoordinateRoute(session.user.studentId, routeCode)));
  if (!allowed) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  const [students, bookings, dailyOps, vehicleStatuses, attendance, notes, stops, routes, meta] =
    await Promise.all([
      getAllStudents(),
      getBookingsForDate(date),
      getDailyOperationsForDate(date),
      getVehicleStatusForDate(date),
      getAttendanceForDate(date),
      dbListAttendanceNotesForDate(date, routeCode),
      dbListStops(routeCode),
      dbListRoutes(),
      dbGetAllStudentMeta(),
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

  const notesByStudent = new Map(notes.map((n) => [n.studentId, n]));
  const routeObj = routes.find((r) => r.routeCode === routeCode);

  const orderedViews = enrichAndSortByStopSequence({
    views: baseViews,
    stops,
    studentMeta: meta,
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
