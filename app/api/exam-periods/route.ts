import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import { listDateRange } from "@/lib/dateUtils";
import { getExistingBookingDates } from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbCreateExamPeriod,
  dbDeleteExamPeriod,
  dbListExamPeriodBookings,
  dbListExamPeriods,
  dbUpdateExamPeriod,
} from "@/lib/supabaseSaitmStore";

/** GET /api/exam-periods — eliminates N+1 per-date booking lookups using a
 * single batched .in("travel_date", allDates) query. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const periods = await dbListExamPeriods();
  if (session.user.role === "student" && session.user.studentId) {
    const active = periods.filter((p) => p.active);
    if (active.length === 0) return NextResponse.json({ examPeriods: [] });

    const allDates = Array.from(
      new Set(active.flatMap((p) => listDateRange(p.startDate, p.endDate)))
    );
    const [existingSet, availResults] = await Promise.all([
      getExistingBookingDates(session.user.studentId, allDates),
      Promise.all(allDates.map((d) => evaluateDateAvailability(d))),
    ]);
    const availMap = new Map(availResults.map((a) => [a.date, a]));

    const enriched = active.map((p) => ({
      ...p,
      calendar: listDateRange(p.startDate, p.endDate).map((date) => {
        const av = availMap.get(date);
        return {
          date,
          available: Boolean(av?.available),
          reason: av?.reason || "",
          alreadyBooked: existingSet.has(date),
        };
      }),
    }));
    return NextResponse.json({ examPeriods: enriched });
  }

  const withCounts = await Promise.all(
    periods.map(async (p) => ({
      ...p,
      bookingCount: (await dbListExamPeriodBookings(p.examPeriodId)).length,
    }))
  );
  return NextResponse.json({ examPeriods: withCounts });
}

const createSchema = z.object({
  name: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().optional().default(""),
  active: z.boolean().optional().default(true),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid exam period.", details: parsed.error.flatten() }, { status: 400 });
  }
  if (parsed.data.endDate < parsed.data.startDate) {
    return NextResponse.json({ error: "End date must be on or after start date." }, { status: 400 });
  }

  const period = await dbCreateExamPeriod({
    ...parsed.data,
    createdBy: session.user.name || session.user.id,
  });
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "CREATE",
    "ExamPeriod",
    period.examPeriodId,
    "",
    `${period.name} (${period.startDate} to ${period.endDate})`
  );
  return NextResponse.json({ success: true, examPeriod: period });
}

const patchSchema = z.object({
  examPeriodId: z.string().min(1),
  name: z.string().min(1).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  description: z.string().optional(),
  active: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { examPeriodId, ...patch } = parsed.data;
  const updated = await dbUpdateExamPeriod(examPeriodId, patch);
  if (!updated) return NextResponse.json({ error: "Exam period not found." }, { status: 404 });

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "ExamPeriod",
    examPeriodId,
    "",
    JSON.stringify(patch)
  );
  return NextResponse.json({ success: true, examPeriod: updated });
}

const deleteSchema = z.object({
  examPeriodId: z.string().min(1),
});

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json().catch(() => null);
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "examPeriodId is required." }, { status: 400 });
  }

  const ok = await dbDeleteExamPeriod(parsed.data.examPeriodId);
  if (!ok) {
    return NextResponse.json({ error: "Exam period not found." }, { status: 404 });
  }

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "DELETE",
    "ExamPeriod",
    parsed.data.examPeriodId,
    "",
    "Deleted exam period"
  );
  return NextResponse.json({ success: true });
}
