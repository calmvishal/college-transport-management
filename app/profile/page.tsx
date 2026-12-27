"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import NavBar from "@/components/NavBar";
import InstallAppCard from "@/components/InstallAppCard";
import { useToast } from "@/components/ToastProvider";

export default function ProfilePage() {
  const { data: session, update } = useSession();
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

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

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6">
        <h1 className="section-title">Account & App</h1>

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

        {/* Download / Add to Home Screen (Android & iOS) */}
        <InstallAppCard />
      </main>
    </div>
  );
}
