import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import {
  bulkCreateBookingsAndOps,
  getExistingBookingDates,
  getStudentById,
} from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbBulkRecordExamPeriodBookings,
  dbListExamPeriods,
} from "@/lib/supabaseSaitmStore";

const batchSchema = z.object({
  examPeriodId: z.string().min(1),
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(60),
});

/** POST /api/booking/batch — optimized single-batch multi-date exam booking. */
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

  const [periods, student] = await Promise.all([
    dbListExamPeriods(),
    getStudentById(studentId),
  ]);
  const period = periods.find((p) => p.examPeriodId === parsed.data.examPeriodId && p.active);
  if (!period) {
    return NextResponse.json({ error: "Selected exam period is not active." }, { status: 404 });
  }
  if (!student || student.status !== "Active") {
    return NextResponse.json({ error: "Student record not found or inactive." }, { status: 404 });
  }

  const uniqueDates = Array.from(new Set(parsed.data.dates)).sort();
  const existingSet = await getExistingBookingDates(studentId, uniqueDates);
  const availChecks = await Promise.all(uniqueDates.map((d) => evaluateDateAvailability(d)));
  const availMap = new Map(availChecks.map((a) => [a.date, a]));

  const results: { date: string; success: boolean; message: string }[] = [];
  const toInsert: {
    bookingId: string;
    travelDate: string;
    defaultVehicleId: string;
    reason: string;
    timestamp: string;
  }[] = [];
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
    const avail = availMap.get(travelDate);
    if (!avail || !avail.available) {
      results.push({ date: travelDate, success: false, message: avail?.reason || "Not bookable." });
      continue;
    }
    if (existingSet.has(travelDate)) {
      results.push({ date: travelDate, success: false, message: "Already booked." });
      continue;
    }

    toInsert.push({
      bookingId: uuid(),
      travelDate,
      defaultVehicleId: student.defaultVehicleId,
      reason: `Exam Period: ${period.name}`,
      timestamp,
    });
    results.push({ date: travelDate, success: true, message: "Booked." });
  }

  if (toInsert.length > 0) {
    const inserted = await bulkCreateBookingsAndOps(studentId, toInsert);
    await dbBulkRecordExamPeriodBookings(period.examPeriodId, studentId, inserted);
  }

  await dbAddSaitmAudit(
    session.user.name || studentId,
    "EXAM_BATCH_BOOK",
    "ExamPeriod",
    period.examPeriodId,
    "",
    `${studentId} booked ${toInsert.length}/${uniqueDates.length} date(s)`
  );

  return NextResponse.json({
    success: toInsert.length > 0,
    bookedCount: toInsert.length,
    totalRequested: uniqueDates.length,
    results,
  });
}
