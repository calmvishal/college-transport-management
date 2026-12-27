import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import {
  createBooking,
  findExistingBooking,
  getStudentById,
  initDailyOperation,
} from "@/lib/repository";
import { dbAddSaitmAudit, dbListExamPeriods, dbRecordExamPeriodBooking } from "@/lib/supabaseSaitmStore";

const batchSchema = z.object({
  examPeriodId: z.string().min(1),
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(60),
});

/** POST /api/booking/batch — exam-period multi-day booking with strict
 * server-side validation for every date and per-date feedback. Outside an
 * active exam period, normal booking remains strictly next-day-only. */
export async function POST(req: Request) {
  const session = await requireRole(["student"]);
  if (session instanceof NextResponse) return session;

  const studentId = session.user.studentId;
  if (!studentId) {
    return NextResponse.json({ error: "Account not linked to a student record." }, { status: 400 });
  }

  const body = await req.json();
  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const periods = await dbListExamPeriods();
  const period = periods.find((p) => p.examPeriodId === parsed.data.examPeriodId && p.active);
  if (!period) {
    return NextResponse.json({ error: "Selected exam period is not active." }, { status: 404 });
  }

  const student = await getStudentById(studentId);
  if (!student || student.status !== "Active") {
    return NextResponse.json({ error: "Student record not found or inactive." }, { status: 404 });
  }

  const uniqueDates = Array.from(new Set(parsed.data.dates)).sort();
  const results: { date: string; success: boolean; message: string }[] = [];
  const timestamp = new Date().toISOString();

  for (const travelDate of uniqueDates) {
    if (travelDate < period.startDate || travelDate > period.endDate) {
      results.push({
        date: travelDate,
        success: false,
        message: `Outside exam period (${period.startDate} to ${period.endDate}).`,
      });
      continue;
    }

    const avail = await evaluateDateAvailability(travelDate);
    if (!avail.available) {
      results.push({ date: travelDate, success: false, message: avail.reason });
      continue;
    }

    const existing = await findExistingBooking(studentId, travelDate);
    if (existing) {
      results.push({ date: travelDate, success: false, message: "Already booked." });
      continue;
    }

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
      reason: `Exam Period: ${period.name}`,
    });
    await dbRecordExamPeriodBooking(period.examPeriodId, studentId, travelDate, bookingId);
    results.push({ date: travelDate, success: true, message: "Booked." });
  }

  const bookedCount = results.filter((r) => r.success).length;
  await dbAddSaitmAudit(
    session.user.name || studentId,
    "EXAM_BATCH_BOOK",
    "ExamPeriod",
    period.examPeriodId,
    "",
    `${studentId} booked ${bookedCount}/${uniqueDates.length} date(s)`
  );

  return NextResponse.json({
    success: bookedCount > 0,
    bookedCount,
    totalRequested: uniqueDates.length,
    results,
  });
}
