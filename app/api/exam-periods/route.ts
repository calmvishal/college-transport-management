import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import { listDateRange } from "@/lib/dateUtils";
import { findExistingBooking } from "@/lib/repository";
import {
  addSaitmAudit,
  createExamPeriod,
  listExamPeriodBookings,
  listExamPeriods,
  updateExamPeriod,
} from "@/lib/saitmStore";

/** GET /api/exam-periods — returns exam periods. For students, also includes
 * per-date eligibility + alreadyBooked status for active exam periods. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const periods = listExamPeriods();
  if (session.user.role === "student" && session.user.studentId) {
    const active = periods.filter((p) => p.active);
    const enriched = await Promise.all(
      active.map(async (p) => {
        const dates = listDateRange(p.startDate, p.endDate);
        const calendar = await Promise.all(
          dates.map(async (date) => {
            const avail = await evaluateDateAvailability(date);
            const existing = await findExistingBooking(session.user.studentId, date);
            return {
              date,
              available: avail.available,
              reason: avail.reason,
              alreadyBooked: !!existing,
            };
          })
        );
        return { ...p, calendar };
      })
    );
    return NextResponse.json({ examPeriods: enriched });
  }

  const withCounts = periods.map((p) => ({
    ...p,
    bookingCount: listExamPeriodBookings(p.examPeriodId).length,
  }));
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

  const period = createExamPeriod({
    ...parsed.data,
    createdBy: session.user.name || session.user.id,
  });
  addSaitmAudit(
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
  const updated = updateExamPeriod(examPeriodId, patch);
  if (!updated) return NextResponse.json({ error: "Exam period not found." }, { status: 404 });

  addSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "ExamPeriod",
    examPeriodId,
    "",
    JSON.stringify(patch)
  );
  return NextResponse.json({ success: true, examPeriod: updated });
}
