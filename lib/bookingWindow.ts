import "server-only";
import fs from "fs";
import path from "path";
import { getSupabaseAdmin, isSupabaseEnabled } from "./supabaseServer";

export interface BookingWindowConfig {
  enabled: boolean;
  startTime: string; // 24h "HH:mm" in Asia/Kolkata
  endTime: string;   // 24h "HH:mm" in Asia/Kolkata
  updatedBy: string;
  updatedAt: string;
  needsMigration?: boolean;
}

export interface BookingWindowStatus {
  config: BookingWindowConfig;
  currentIstTime: string; // "HH:mm"
  isOpen: boolean;
  reason: string; // empty when open
  formattedStart: string;
  formattedEnd: string;
}

const DEFAULT_CONFIG: BookingWindowConfig = {
  enabled: false,
  startTime: "06:00",
  endTime: "22:00",
  updatedBy: "",
  updatedAt: "",
};

const LOCAL_FILE = path.join(process.cwd(), ".saitm-booking-window.json");

function loadLocal(): BookingWindowConfig {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_FILE, "utf8")) as BookingWindowConfig;
      if (parsed && typeof parsed.enabled === "boolean" && parsed.startTime && parsed.endTime) {
        return parsed;
      }
    }
  } catch {
    // Fall back to default config
  }
  return { ...DEFAULT_CONFIG };
}

function saveLocal(cfg: BookingWindowConfig): void {
  try {
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(cfg, null, 2), "utf8");
  } catch {
    // Ignore write failure in read-only runtimes
  }
}

export function currentIstHHMM(): string {
  const tz = process.env.APP_TIMEZONE || "Asia/Kolkata";
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const h = parts.find((p) => p.type === "hour")?.value ?? "00";
    const m = parts.find((p) => p.type === "minute")?.value ?? "00";
    return `${h === "24" ? "00" : h}:${m}`;
  } catch {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Pure evaluator — handles both same-day (e.g. 06:00–22:00) and overnight
 * (e.g. 20:00–06:00) booking windows accurately in Asia/Kolkata (IST). */
export function evaluateBookingWindow(
  config: BookingWindowConfig,
  nowHHMM: string = currentIstHHMM()
): BookingWindowStatus {
  const formattedStart = formatTime12h(config.startTime);
  const formattedEnd = formatTime12h(config.endTime);

  if (!config.enabled) {
    return {
      config,
      currentIstTime: nowHHMM,
      isOpen: true,
      reason: "",
      formattedStart,
      formattedEnd,
    };
  }

  const now = toMinutes(nowHHMM);
  const start = toMinutes(config.startTime);
  const end = toMinutes(config.endTime);

  let isOpen = false;
  if (start === end) {
    isOpen = true;
  } else if (start < end) {
    // Same-day window: open when start <= now <= end
    isOpen = now >= start && now <= end;
  } else {
    // Overnight window: open when now >= start OR now <= end
    isOpen = now >= start || now <= end;
  }

  let reason = "";
  if (!isOpen) {
    if (start < end && now < start) {
      reason = `Booking for tomorrow has not started yet. Booking opens at ${formattedStart} IST (closes at ${formattedEnd} IST).`;
    } else if (start < end && now > end) {
      reason = `Booking cutoff time has passed (${formattedEnd} IST). Tomorrow's booking window is now closed.`;
    } else {
      reason = `Booking is currently closed. Allowed window: ${formattedStart} – ${formattedEnd} IST.`;
    }
  }

  return {
    config,
    currentIstTime: nowHHMM,
    isOpen,
    reason,
    formattedStart,
    formattedEnd,
  };
}

export async function getBookingWindowConfig(): Promise<BookingWindowConfig> {
  if (!isSupabaseEnabled()) return loadLocal();
  try {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("booking_settings")
      .select("enabled, start_time, end_time, updated_by, updated_at")
      .eq("id", 1)
      .maybeSingle();
    if (error) {
      // Table not yet created — fall back gracefully without crashing
      return { ...DEFAULT_CONFIG, needsMigration: true };
    }
    if (!data) return { ...DEFAULT_CONFIG };
    return {
      enabled: Boolean(data.enabled),
      startTime: data.start_time || "06:00",
      endTime: data.end_time || "22:00",
      updatedBy: data.updated_by || "",
      updatedAt: data.updated_at || "",
    };
  } catch {
    return { ...DEFAULT_CONFIG, needsMigration: true };
  }
}

export async function saveBookingWindowConfig(input: {
  enabled: boolean;
  startTime: string;
  endTime: string;
  updatedBy: string;
}): Promise<BookingWindowConfig> {
  const nowIso = new Date().toISOString();
  if (!isSupabaseEnabled()) {
    const next: BookingWindowConfig = { ...input, updatedAt: nowIso };
    saveLocal(next);
    return next;
  }

  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("booking_settings")
    .upsert(
      {
        id: 1,
        enabled: input.enabled,
        start_time: input.startTime,
        end_time: input.endTime,
        updated_by: input.updatedBy,
        updated_at: nowIso,
      },
      { onConflict: "id" }
    )
    .select("enabled, start_time, end_time, updated_by, updated_at")
    .single();
  if (error) throw error;
  return {
    enabled: Boolean(data.enabled),
    startTime: data.start_time,
    endTime: data.end_time,
    updatedBy: data.updated_by || "",
    updatedAt: data.updated_at || "",
  };
}

export async function getBookingWindowStatus(): Promise<BookingWindowStatus> {
  const cfg = await getBookingWindowConfig();
  return evaluateBookingWindow(cfg);
}
