import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import { evaluateDateAvailability } from "@/lib/calendarService";
import { addDays, listDateRange } from "@/lib/dateUtils";
import {
  dbAddCalendarRule,
  dbAddSaitmAudit,
  dbDeleteCalendarOverride,
  dbDeleteCalendarRule,
  dbListCalendarOverrides,
  dbListCalendarRules,
  dbToggleCalendarRule,
  dbUpsertCalendarOverride,
} from "@/lib/supabaseSaitmStore";

export async function GET(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const start = searchParams.get("start");
  const end = searchParams.get("end");

  const [rules, overrides] = await Promise.all([
    dbListCalendarRules(),
    dbListCalendarOverrides(),
  ]);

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
    const rule = await dbAddCalendarRule({
      ruleType: parsed.data.ruleType,
      dayOfWeek: parsed.data.dayOfWeek,
      targetDate: parsed.data.targetDate,
      reason: parsed.data.reason,
      createdBy: actor,
    });
    await dbAddSaitmAudit(
      actor,
      "CREATE",
      "CalendarRule",
      rule.ruleId,
      "",
      `${rule.ruleType}: ${rule.reason} (${rule.targetDate || `DOW=${rule.dayOfWeek}`})`
    );
    return NextResponse.json({ success: true, rule });
  }

  const createdOverrides = [];
  for (const d of parsed.data.dates) {
    const expiresAt = `${addDays(d, 1)}T00:00:00+05:30`;
    const ov = await dbUpsertCalendarOverride({
      targetDate: d,
      overrideType: parsed.data.overrideType,
      reason: parsed.data.reason,
      weekStart: parsed.data.weekStart,
      expiresAt,
      createdBy: actor,
    });
    createdOverrides.push(ov);
  }
  await dbAddSaitmAudit(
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
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const ok = await dbToggleCalendarRule(parsed.data.ruleId, parsed.data.active);
  if (!ok) return NextResponse.json({ error: "Rule not found." }, { status: 404 });
  await dbAddSaitmAudit(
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
  id: z.string().min(1),
});

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const ok =
    parsed.data.kind === "rule"
      ? await dbDeleteCalendarRule(parsed.data.id)
      : await dbDeleteCalendarOverride(parsed.data.id);
  if (!ok) return NextResponse.json({ error: "Not found." }, { status: 404 });

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "DELETE",
    parsed.data.kind === "rule" ? "CalendarRule" : "CalendarOverride",
    parsed.data.id,
    "",
    ""
  );
  return NextResponse.json({ success: true });
}
