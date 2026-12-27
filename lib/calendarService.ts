import "server-only";
import type { DateAvailability } from "@/types";
import { dayOfWeek, isPastDate } from "./dateUtils";
import { getNonWorkingDay } from "./repository";
import { dbListCalendarOverrides, dbListCalendarRules } from "./supabaseSaitmStore";

export async function evaluateDateAvailability(dateKey: string): Promise<DateAvailability> {
  if (isPastDate(dateKey)) {
    return { date: dateKey, available: false, reason: "Past dates cannot be booked.", source: "past" };
  }

  const nowMs = Date.now();
  const [overrides, allRules] = await Promise.all([
    dbListCalendarOverrides(),
    dbListCalendarRules(),
  ]);

  const override = overrides.find((o) => o.targetDate === dateKey);
  if (override) {
    const expired = override.expiresAt ? Date.parse(override.expiresAt) < nowMs : false;
    if (!expired) {
      if (override.overrideType === "enable_booking") {
        return {
          date: dateKey,
          available: true,
          reason: override.reason || "Temporarily activated by Route Incharge.",
          source: "override_enable",
        };
      }
      return {
        date: dateKey,
        available: false,
        reason: override.reason || "Temporarily disabled by Route Incharge.",
        source: "override_disable",
      };
    }
  }

  const rules = allRules.filter((r) => r.active);
  const dow = dayOfWeek(dateKey);

  const weeklyRule = rules.find((r) => r.ruleType === "weekly_recurring" && r.dayOfWeek === dow);
  if (weeklyRule) {
    return { date: dateKey, available: false, reason: weeklyRule.reason, source: "rule_weekly" };
  }

  const specificRule = rules.find((r) => r.ruleType === "specific_date" && r.targetDate === dateKey);
  if (specificRule) {
    return { date: dateKey, available: false, reason: specificRule.reason, source: "rule_date" };
  }

  const legacyHoliday = await getNonWorkingDay(dateKey);
  if (legacyHoliday) {
    return { date: dateKey, available: false, reason: legacyHoliday.reason, source: "holiday" };
  }

  return { date: dateKey, available: true, reason: "", source: "open" };
}
