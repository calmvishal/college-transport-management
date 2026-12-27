import { NextResponse } from "next/server";
import { requireSession } from "@/lib/apiAuth";
import { retentionMonthBounds } from "@/lib/dateUtils";
import { getAllBookings, getAllStudents, getAllVehicles } from "@/lib/repository";

/** GET /api/booking/history — returns booking history for the previous
 * complete calendar month + current month (per spec Phase 9C retention).
 * Students see only their own bookings; Incharge sees their route. */
export async function GET(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const { prevStart, currEnd } = retentionMonthBounds();
  const from = searchParams.get("from") || prevStart;
  const to = searchParams.get("to") || currEnd;

  const [bookings, students, vehicles] = await Promise.all([
    getAllBookings(),
    getAllStudents(),
    getAllVehicles(),
  ]);

  const studentById = new Map(students.map((s) => [s.studentId, s]));
  const vehicleById = new Map(vehicles.map((v) => [v.vehicleId, v]));

  let filtered = bookings.filter((b) => b.travelDate >= from && b.travelDate <= to);

  if (session.user.role === "student") {
    filtered = filtered.filter((b) => b.studentId === session.user.studentId);
  } else if (session.user.role === "incharge") {
    filtered = filtered.filter((b) => studentById.get(b.studentId)?.route === session.user.route);
  } else {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const enriched = filtered
    .sort((a, b) => b.travelDate.localeCompare(a.travelDate))
    .map((b) => ({
      ...b,
      studentName: studentById.get(b.studentId)?.name || b.studentId,
      vehicleNumber: vehicleById.get(b.defaultVehicleId)?.vehicleNumber || b.defaultVehicleId,
    }));

  return NextResponse.json({ from, to, bookings: enriched });
}
