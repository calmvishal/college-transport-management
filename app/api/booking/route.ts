import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { requireRole } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import { getBookingWindowStatus } from "@/lib/bookingWindow";
import {
  createBooking,
  findExistingBooking,
  getStudentById,
  initDailyOperation,
} from "@/lib/repository";
import { dbAddSaitmAudit } from "@/lib/supabaseSaitmStore";
import { nextBookableDateKey } from "@/lib/dateUtils";

/** POST /api/booking — student books transport for the next bookable day.
 * Uses the centralized calendar service so permanent weekly rules, specific
 * holidays, temporary weekly activation overrides, and past-date rules are
 * always enforced server-side. */
export async function POST() {
  const session = await requireRole(["student"]);
  if (session instanceof NextResponse) return session;

  const studentId = session.user.studentId;
  if (!studentId) {
    return NextResponse.json(
      { error: "This account is not linked to a student record." },
      { status: 400 }
    );
  }

  const travelDate = nextBookableDateKey();
  const [student, availability, windowStatus, existing] = await Promise.all([
    getStudentById(studentId),
    evaluateDateAvailability(travelDate),
    getBookingWindowStatus(),
    findExistingBooking(studentId, travelDate),
  ]);

  if (!student || student.status !== "Active") {
    return NextResponse.json({ error: "Student record not found or inactive." }, { status: 404 });
  }

  if (!availability.available) {
    return NextResponse.json(
      { error: `${travelDate} is not bookable (${availability.reason}).` },
      { status: 409 }
    );
  }

  if (!windowStatus.isOpen) {
    return NextResponse.json(
      { error: windowStatus.reason || "Booking window is currently closed." },
      { status: 403 }
    );
  }

  if (existing) {
    return NextResponse.json(
      { error: `You already have a booking for ${travelDate}.` },
      { status: 409 }
    );
  }

  const timestamp = new Date().toISOString();
  const bookingId = uuid();

  await createBooking({
    bookingId,
    travelDate,
    studentId,
    defaultVehicleId: student.defaultVehicleId,
    bookingStatus: "Booked",
    timestamp,
  });

  await initDailyOperation({
    date: travelDate,
    studentId,
    defaultVehicleId: student.defaultVehicleId,
    operationalVehicleId: student.defaultVehicleId,
    clubbed: false,
    changedBy: "",
    changedAt: timestamp,
    reason: "",
  });

  await dbAddSaitmAudit(
    session.user.name || studentId,
    "CREATE",
    "Booking",
    bookingId,
    "",
    `${studentId} booked ${travelDate}`
  );

  return NextResponse.json({
    success: true,
    bookingId,
    travelDate,
    defaultVehicleId: student.defaultVehicleId,
  });
}
