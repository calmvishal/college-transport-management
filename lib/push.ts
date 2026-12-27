import "server-only";
import * as webpush from "web-push";

/**
 * Free, open-source Web Push helper (MIT license, zero paid SaaS).
 * Configure VAPID keys in .env.local:
 *   npx web-push generate-vapid-keys
 */
export function isWebPushConfigured(): boolean {
  return !!(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    process.env.VAPID_SUBJECT
  );
}

let configured = false;

function ensureConfigured(): void {
  if (configured) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:transport@saitm.ac.in",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
    process.env.VAPID_PRIVATE_KEY || ""
  );
  configured = true;
}

export async function sendWebPushNotification(params: {
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string;
  url?: string;
}): Promise<{ ok: boolean; expired?: boolean; error?: string }> {
  if (!isWebPushConfigured()) {
    return { ok: false, error: "VAPID keys not configured." };
  }
  ensureConfigured();

  try {
    await webpush.sendNotification(
      {
        endpoint: params.endpoint,
        keys: { p256dh: params.p256dh, auth: params.auth },
      },
      JSON.stringify({
        title: params.title,
        body: params.body,
        url: params.url || "/student",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
      })
    );
    return { ok: true };
  } catch (err: any) {
    const status = err?.statusCode;
    if (status === 404 || status === 410) {
      return { ok: false, expired: true, error: `Subscription expired (${status})` };
    }
    return { ok: false, error: err?.message || "Push delivery failed." };
  }
}
