import { NextResponse } from "next/server";
import { evaluateDateAvailability } from "@/lib/calendarService";
import { nextBookableDateKey } from "@/lib/dateUtils";
import { isWebPushConfigured, sendWebPushNotification } from "@/lib/push";
import {
  disableNotificationSubscription,
  hasSentReminderForDate,
  listNotificationSubscriptions,
  logNotificationAttempt,
} from "@/lib/saitmStore";

/**
 * GET /api/cron/booking-reminder
 * Scheduled job for daily 7:00 PM IST (13:30 UTC) student booking reminders.
 * Protected by CRON_SECRET bearer header (also compatible with Vercel Cron
 * or free external schedulers like GitHub Actions / cron-job.org).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }

  const targetDate = nextBookableDateKey();

  // Duplicate prevention
  if (hasSentReminderForDate(targetDate)) {
    logNotificationAttempt({
      targetDate,
      notificationType: "daily_7pm_reminder",
      status: "skipped",
      detail: "Reminder already sent for this target date.",
    });
    return NextResponse.json({ skipped: true, reason: "Already sent.", targetDate });
  }

  // Centralized calendar check (permanent rules + overrides + holidays)
  const avail = await evaluateDateAvailability(targetDate);
  if (!avail.available) {
    logNotificationAttempt({
      targetDate,
      notificationType: "daily_7pm_reminder",
      status: "skipped",
      detail: `Tomorrow is not bookable: ${avail.reason}`,
    });
    return NextResponse.json({ skipped: true, reason: avail.reason, targetDate });
  }

  if (!isWebPushConfigured()) {
    logNotificationAttempt({
      targetDate,
      notificationType: "daily_7pm_reminder",
      status: "skipped",
      detail: "VAPID keys not configured.",
    });
    return NextResponse.json({
      skipped: true,
      reason: "Web Push VAPID keys not configured.",
      targetDate,
    });
  }

  const subs = listNotificationSubscriptions().filter((s) => s.enabled && s.studentId);
  let sent = 0;
  let expired = 0;
  let failed = 0;

  for (const sub of subs) {
    const res = await sendWebPushNotification({
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      title: "SAITM Bus Booking Reminder",
      body: "SAITM Bus Booking Reminder: Book your bus for tomorrow before the booking deadline.",
      url: "/student",
    });
    if (res.ok) {
      sent++;
    } else if (res.expired) {
      expired++;
      disableNotificationSubscription(sub.endpoint);
    } else {
      failed++;
    }
  }

  logNotificationAttempt({
    targetDate,
    notificationType: "daily_7pm_reminder",
    status: sent > 0 || subs.length === 0 ? "sent" : "failed",
    detail: `sent=${sent}, expired=${expired}, failed=${failed}, total=${subs.length}`,
  });

  return NextResponse.json({ success: true, targetDate, sent, expired, failed, total: subs.length });
}
