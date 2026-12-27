import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/apiAuth";
import { isWebPushConfigured } from "@/lib/push";
import {
  disableNotificationSubscription,
  listNotificationLogs,
  listNotificationSubscriptions,
  upsertNotificationSubscription,
} from "@/lib/saitmStore";

/** GET /api/notifications/subscribe — returns Web Push config status, caller
 * subscription status, and (for incharge) recent delivery logs. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const subs = listNotificationSubscriptions().filter(
    (s) => s.userId === session.user.id && s.enabled
  );

  return NextResponse.json({
    configured: isWebPushConfigured(),
    vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null,
    subscribed: subs.length > 0,
    subscriptionCount: session.user.role === "incharge" ? listNotificationSubscriptions().filter((s) => s.enabled).length : undefined,
    logs: session.user.role === "incharge" ? listNotificationLogs(30) : undefined,
  });
}

const subSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  enabled: z.boolean().optional().default(true),
});

export async function POST(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = subSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid subscription." }, { status: 400 });

  const sub = upsertNotificationSubscription({
    userId: session.user.id,
    studentId: session.user.studentId || "",
    endpoint: parsed.data.endpoint,
    p256dh: parsed.data.keys.p256dh,
    auth: parsed.data.keys.auth,
    enabled: parsed.data.enabled,
    userAgent: req.headers.get("user-agent") || "",
  });

  return NextResponse.json({ success: true, subscriptionId: sub.subscriptionId });
}

const delSchema = z.object({ endpoint: z.string().url() });

export async function DELETE(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = delSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  disableNotificationSubscription(parsed.data.endpoint);
  return NextResponse.json({ success: true });
}
