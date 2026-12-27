import { NextResponse } from "next/server";
import { requireRole } from "@/lib/apiAuth";
import { evaluateDateWithHoliday } from "@/lib/calendarService";
import { getBookingWindowStatus } from "@/lib/bookingWindow";
import {
  findDailyOperation,
  findExistingBooking,
  getAllVehicles,
  getAttendanceForDate,
  getStudentById,
  getVehicleStatusForDate,
} from "@/lib/repository";
import {
  dbGetCoordinatorRoutesForStudent,
  dbGetStudentMeta,
  dbListExamPeriods,
  dbListRoutes,
  dbListStops,
} from "@/lib/supabaseSaitmStore";
import { nextBookableDateKey, todayKey } from "@/lib/dateUtils";
import { deriveAttendanceStatus, resolveOperationalVehicle } from "@/lib/transportLogic";

export async function GET(req: Request) {
  const session = await requireRole(["student"]);
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date") || todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date must be yyyy-MM-dd." }, { status: 400 });
  }

  const studentId = session.user.studentId;
  const student = await getStudentById(studentId);
  if (!student) {
    return NextResponse.json({ error: "Student record not found." }, { status: 404 });
  }

  const bookableDate = nextBookableDateKey();
  const isBookableDay = date === bookableDate;

  const [
    booking,
    dailyOp,
    vehicles,
    vehicleStatuses,
    attendanceForDate,
    calEval,
    meta,
    routes,
    stops,
    examPeriods,
    coordinatorRoutes,
    bookingWindow,
  ] = await Promise.all([
    findExistingBooking(studentId, date),
    findDailyOperation(date, studentId),
    getAllVehicles(),
    getVehicleStatusForDate(date),
    getAttendanceForDate(date),
    evaluateDateWithHoliday(date),
    dbGetStudentMeta(studentId),
    dbListRoutes(),
    dbListStops(student.route),
    dbListExamPeriods(),
    dbGetCoordinatorRoutesForStudent(studentId),
    getBookingWindowStatus(),
  ]);
  const { availability, isHoliday, holidayReason } = calEval;

  const routeObj = routes.find((r) => r.routeCode === student.route);
  const stop = meta.pickupStopId ? stops.find((s) => s.stopId === meta.pickupStopId) : undefined;

  const operationalVehicleId = resolveOperationalVehicle(studentId, booking, dailyOp);
  const statusForOperationalVehicle = operationalVehicleId
    ? vehicleStatuses.find((v) => v.vehicleId === operationalVehicleId)?.status ?? null
    : null;
  const vehicleSent =
    statusForOperationalVehicle === "Sent" ? true : statusForOperationalVehicle === "Not Sent" ? false : null;

  const myAttendance = attendanceForDate.find((a) => a.studentId === studentId) || null;
  const driverMarkedPresent = myAttendance ? myAttendance.status === "Present" : null;

  const attendance = deriveAttendanceStatus({
    operationalVehicleId,
    vehicleSent,
    driverMarkedPresent,
  });

  const vehicleNumber = (id: string | null) =>
    id ? vehicles.find((v) => v.vehicleId === id)?.vehicleNumber ?? id : null;

  const activeExamPeriods = examPeriods.filter((p) => p.active && p.endDate >= todayKey());

  return NextResponse.json({
    date,
    isToday: date === todayKey(),
    isBookableDay,
    bookableDate,
    routeCode: student.route,
    routeName: routeObj?.name || `SAITM ${student.route}`,
    pickupStopId: stop?.stopId || null,
    pickupStopName: stop?.stopName || null,
    stopSequence: stop?.sequenceNumber || null,
    expectedPickupTime: stop?.expectedPickupTime || null,
    isRegularHosteler: Boolean(meta.isRegularHosteler),
    defaultVehicleId: student.defaultVehicleId,
    defaultVehicleNumber: vehicleNumber(student.defaultVehicleId),
    booked: !!booking,
    operationalVehicleId,
    operationalVehicleNumber: vehicleNumber(operationalVehicleId),
    clubbed: !!dailyOp?.clubbed,
    vehicleStatus: statusForOperationalVehicle,
    attendance,
    holidayOnBookableDate: !availability.available && isBookableDay ? availability.reason : null,
    isHoliday,
    holidayReason,
    availability,
    bookingWindow,
    activeExamPeriods,
    coordinatorRoutes,
  });
}
