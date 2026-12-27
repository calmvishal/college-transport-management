import "server-only";
import type { DateAvailability } from "@/types";
import { dayOfWeek, isPastDate } from "./dateUtils";
import { getNonWorkingDay } from "./repository";
import { dbListCalendarOverrides, dbListCalendarRules } from "./supabaseSaitmStore";

export interface CalendarEvaluation {
  availability: DateAvailability;
  isHoliday: boolean;
  holidayReason: string;
}

/** Evaluates both booking availability AND holiday status (permanent weekly
 * off days, single-day dated holidays, legacy non-working days, and active
 * disable/enable overrides) in a single DB read pass. */
export async function evaluateDateWithHoliday(dateKey: string): Promise<CalendarEvaluation> {
  const past = isPastDate(dateKey);
  const nowMs = Date.now();
  const [overrides, allRules, legacyHoliday] = await Promise.all([
    dbListCalendarOverrides(),
    dbListCalendarRules(),
    getNonWorkingDay(dateKey),
  ]);

  let isHoliday = false;
  let holidayReason = "";
  let ruleAvail: DateAvailability = { date: dateKey, available: true, reason: "", source: "open" };

  const override = overrides.find((o) => o.targetDate === dateKey);
  const activeOverride =
    override && !(override.expiresAt && Date.parse(override.expiresAt) < nowMs) ? override : null;

  if (activeOverride) {
    if (activeOverride.overrideType === "enable_booking") {
      ruleAvail = {
        date: dateKey,
        available: true,
        reason: activeOverride.reason || "Temporarily activated by Route Incharge.",
        source: "override_enable",
      };
    } else {
      isHoliday = true;
      holidayReason = activeOverride.reason || "Temporarily disabled by Route Incharge.";
      ruleAvail = {
        date: dateKey,
        available: false,
        reason: holidayReason,
        source: "override_disable",
      };
    }
  } else {
    const rules = allRules.filter((r) => r.active);
    const dow = dayOfWeek(dateKey);
    const weeklyRule = rules.find((r) => r.ruleType === "weekly_recurring" && r.dayOfWeek === dow);
    const specificRule = rules.find((r) => r.ruleType === "specific_date" && r.targetDate === dateKey);

    if (weeklyRule) {
      isHoliday = true;
      holidayReason = weeklyRule.reason;
      ruleAvail = { date: dateKey, available: false, reason: weeklyRule.reason, source: "rule_weekly" };
    } else if (specificRule) {
      isHoliday = true;
      holidayReason = specificRule.reason;
      ruleAvail = { date: dateKey, available: false, reason: specificRule.reason, source: "rule_date" };
    } else if (legacyHoliday) {
      isHoliday = true;
      holidayReason = legacyHoliday.reason;
      ruleAvail = { date: dateKey, available: false, reason: legacyHoliday.reason, source: "holiday" };
    }
  }

  const availability: DateAvailability = past
    ? { date: dateKey, available: false, reason: "Past dates cannot be booked.", source: "past" }
    : ruleAvail;

  return { availability, isHoliday, holidayReason };
}

export async function evaluateDateAvailability(dateKey: string): Promise<DateAvailability> {
  if (isPastDate(dateKey)) {
    return { date: dateKey, available: false, reason: "Past dates cannot be booked.", source: "past" };
  }
  const { availability } = await evaluateDateWithHoliday(dateKey);
  return availability;
}
