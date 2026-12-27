"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import NavBar from "@/components/NavBar";
import { useToast } from "@/components/ToastProvider";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function ProfilePage() {
  const { data: session, update } = useSession();
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const [pushState, setPushState] = useState<{
    configured: boolean;
    vapidPublicKey: string | null;
    subscribed: boolean;
  } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    fetch("/api/notifications/subscribe")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPushState(d))
      .catch(() => {});
  }, []);

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showToast("New passwords do not match.", "error");
      return;
    }
    setSaving(true);
    const res = await fetch("/api/passwords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "self", currentPassword, newPassword }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast("Password updated successfully.", "success");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await update({ forcePasswordChange: false });
    } else {
      showToast(out.error || "Password update failed.", "error");
    }
    setSaving(false);
  }

  async function enablePush() {
    if (!pushState?.vapidPublicKey) return;
    setPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        showToast("Notification permission was denied.", "error");
        setPushBusy(false);
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(pushState.vapidPublicKey) as unknown as BufferSource,
      });
      const res = await fetch("/api/notifications/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (res.ok) {
        setPushState((s) => (s ? { ...s, subscribed: true } : s));
        showToast("7 PM IST reminders enabled.", "success");
      }
    } catch (err: any) {
      showToast(err?.message || "Could not enable push notifications.", "error");
    }
    setPushBusy(false);
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6">
        <h1 className="section-title">Account & Settings</h1>

        {session?.user?.forcePasswordChange && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            Your password was reset by the Route Incharge. Please set a new password below.
          </div>
        )}

        <div className="card space-y-1 text-sm">
          <div>
            <span className="text-slate-500">Name:</span>{" "}
            <strong className="text-slate-900">{session?.user?.name}</strong>
          </div>
          <div>
            <span className="text-slate-500">Role:</span>{" "}
            <strong className="capitalize text-brand-700">
              {session?.user?.role}
              {((session?.user?.coordinatorRoutes || []) as string[]).length > 0
                ? " + Student Coordinator"
                : ""}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Route:</span>{" "}
            <strong>{session?.user?.route || "—"}</strong>
          </div>
        </div>

        {/* Change Password */}
        <div className="card">
          <h2 className="text-base font-bold text-brand-800">Change Password</h2>
          <form onSubmit={handlePasswordSubmit} className="mt-3 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Current Password</label>
              <input
                type="password"
                required
                className="input-field"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">New Password</label>
              <input
                type="password"
                required
                minLength={6}
                className="input-field"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={6}
                className="input-field"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <button type="submit" disabled={saving} className="btn-primary w-full sm:w-auto">
              {saving ? "Updating…" : "Update Password"}
            </button>
          </form>
        </div>

        {/* Push Notifications & Android PWA Install */}
        <div className="card space-y-3">
          <h2 className="text-base font-bold text-brand-800">
            Daily 7:00 PM IST Booking Reminders
          </h2>
          {!pushState?.configured ? (
            <p className="text-xs text-slate-600">
              Web Push reminders require free VAPID keys in <code>.env.local</code> (see{" "}
              <code>docs/CRON_AND_PUSH_SETUP.md</code>). Once configured, students can opt in here.
            </p>
          ) : pushState.subscribed ? (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
              Reminders are enabled on this device.
            </p>
          ) : (
            <button type="button" onClick={enablePush} disabled={pushBusy} className="btn-primary">
              {pushBusy ? "Enabling…" : "Enable 7 PM Reminders"}
            </button>
          )}

          <div className="border-t border-stone-200 pt-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Install on Android Phone (PWA)
            </h3>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs text-slate-600">
              <li>Open this site in <strong>Google Chrome</strong> on your Android phone.</li>
              <li>Tap the <strong>⋮ Menu</strong> button at the top-right corner.</li>
              <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            </ol>
          </div>
        </div>
      </main>
    </div>
  );
}
