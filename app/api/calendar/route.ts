import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import { addDays, listDateRange } from "@/lib/dateUtils";
import {
  addCalendarRule,
  deleteCalendarOverride,
  deleteCalendarRule,
  listCalendarOverrides,
  listCalendarRules,
  toggleCalendarRule,
  upsertCalendarOverride,
  addSaitmAudit,
} from "@/lib/saitmStore";

/** GET /api/calendar?start=yyyy-MM-dd&end=yyyy-MM-dd — returns rules, overrides,
 * and optional computed availability for a range. */
export async function GET(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const start = searchParams.get("start");
  const end = searchParams.get("end");

  const rules = listCalendarRules();
  const overrides = listCalendarOverrides();

  let availability = undefined;
  if (start && end && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)) {
    const dates = listDateRange(start, end);
    availability = await Promise.all(dates.map((d) => evaluateDateAvailability(d)));
  }

  return NextResponse.json({ rules, overrides, availability });
}

const createRuleSchema = z.object({
  kind: z.literal("rule"),
  ruleType: z.enum(["weekly_recurring", "specific_date"]),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().min(1),
});

const createOverrideSchema = z.object({
  kind: z.literal("override"),
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1),
  overrideType: z.enum(["enable_booking", "disable_booking"]).default("enable_booking"),
  reason: z.string().min(1),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const postSchema = z.discriminatedUnion("kind", [createRuleSchema, createOverrideSchema]);

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid calendar request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const actor = session.user.name || session.user.id;

  if (parsed.data.kind === "rule") {
    const rule = addCalendarRule({
      ruleType: parsed.data.ruleType,
      dayOfWeek: parsed.data.dayOfWeek,
      targetDate: parsed.data.targetDate,
      reason: parsed.data.reason,
      createdBy: actor,
    });
    addSaitmAudit(
      actor,
      "CREATE",
      "CalendarRule",
      rule.ruleId,
      "",
      `${rule.ruleType}: ${rule.reason} (${rule.targetDate || `DOW=${rule.dayOfWeek}`})`
    );
    return NextResponse.json({ success: true, rule });
  }

  // Temporary override — expires automatically at end of the last overridden date (23:59:59 IST)
  const createdOverrides = [];
  for (const d of parsed.data.dates) {
    const expiresAt = `${addDays(d, 1)}T00:00:00+05:30`;
    const ov = upsertCalendarOverride({
      targetDate: d,
      overrideType: parsed.data.overrideType,
      reason: parsed.data.reason,
      weekStart: parsed.data.weekStart,
      expiresAt,
      createdBy: actor,
    });
    createdOverrides.push(ov);
  }
  addSaitmAudit(
    actor,
    "UPSERT",
    "CalendarOverride",
    parsed.data.dates.join(","),
    "",
    `${parsed.data.overrideType}: ${parsed.data.reason}`
  );
  return NextResponse.json({ success: true, overrides: createdOverrides });
}

const patchSchema = z.object({
  ruleId: z.string().min(1),
  active: z.boolean(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const ok = toggleCalendarRule(parsed.data.ruleId, parsed.data.active);
  if (!ok) return NextResponse.json({ error: "Rule not found." }, { status: 404 });
  addSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "CalendarRule",
    parsed.data.ruleId,
    "",
    `active=${parsed.data.active}`
  );
  return NextResponse.json({ success: true });
}

const deleteSchema = z.object({
  kind: z.enum(["rule", "override"]),
  id: z.string().min(1), // ruleId or targetDate for override
});

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const ok =
    parsed.data.kind === "rule"
      ? deleteCalendarRule(parsed.data.id)
      : deleteCalendarOverride(parsed.data.id);
  if (!ok) return NextResponse.json({ error: "Not found." }, { status: 404 });

  addSaitmAudit(
    session.user.name || session.user.id,
    "DELETE",
    parsed.data.kind === "rule" ? "CalendarRule" : "CalendarOverride",
    parsed.data.id,
    "",
    ""
  );
  return NextResponse.json({ success: true });
}
