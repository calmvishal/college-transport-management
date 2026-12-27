/** Formats a Date as yyyy-MM-dd using UTC parts so UTC-constructed dates
 * never shift backward by one day in timezones west of UTC. */
export function toDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Returns today's date key in the app's configured timezone (Asia/Kolkata). */
export function todayKey(): string {
  const tz = process.env.APP_TIMEZONE || "Asia/Kolkata";
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(new Date()); // en-CA yields yyyy-MM-dd
  } catch {
    return toDateKey(new Date());
  }
}

/** Next bookable date: tomorrow relative to today in Asia/Kolkata. */
export function nextBookableDateKey(): string {
  return addDays(todayKey(), 1);
}

export function formatDisplayDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Formats yyyy-MM-dd as "28 Dec" (never MM/DD). */
export function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return toDateKey(date);
}

/** Day of week for yyyy-MM-dd (0 = Sunday .. 6 = Saturday) in UTC calendar math. */
export function dayOfWeek(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isPastDate(dateKey: string): boolean {
  return dateKey < todayKey();
}

export function monthRange(yearMonth: string): { start: string; end: string } {
  const [y, m] = yearMonth.split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

/** Returns YYYY-MM for the current month and the previous complete month. */
export function retentionMonthBounds(): { prevStart: string; currEnd: string } {
  const today = todayKey();
  const [y, m] = today.split("-").map(Number);
  const prevMonthDate = new Date(Date.UTC(y, m - 2, 1));
  const prevYM = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, "0")}`;
  const currYM = `${y}-${String(m).padStart(2, "0")}`;
  return {
    prevStart: monthRange(prevYM).start,
    currEnd: monthRange(currYM).end,
  };
}

/** Enumerate all yyyy-MM-dd date keys between start and end inclusive. */
export function listDateRange(start: string, end: string): string[] {
  const keys: string[] = [];
  let cur = start;
  let guard = 0;
  while (cur <= end && guard < 370) {
    keys.push(cur);
    cur = addDays(cur, 1);
    guard++;
  }
  return keys;
}

/** Current hour (0-23) in Asia/Kolkata. */
export function currentIstHour(): number {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: process.env.APP_TIMEZONE || "Asia/Kolkata",
      hour: "numeric",
      hour12: false,
    });
    return Number(formatter.format(new Date())) % 24;
  } catch {
    return new Date().getHours();
  }
}
