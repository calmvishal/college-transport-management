"use client";

import { useCallback, useEffect, useState } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";
import { todayKey } from "@/lib/dateUtils";

interface DriverOpt {
  driverId: string;
  name: string;
  vehicleId: string;
}

interface PermRow {
  permissionId: string;
  driverId: string;
  driverName: string;
  permissionType: "permanent" | "single_day" | "specified_days";
  singleDate?: string;
  allowedDates: string[];
  active: boolean;
  grantedBy: string;
  grantedAt: string;
  revokedBy?: string;
  notes: string;
}

export default function DriverPermissionsPage() {
  const { showToast } = useToast();
  const [drivers, setDrivers] = useState<DriverOpt[]>([]);
  const [permissions, setPermissions] = useState<PermRow[]>([]);
  const [pendingRevokes, setPendingRevokes] = useState<Set<string>>(new Set());
  const [driverId, setDriverId] = useState("");
  const [permissionType, setPermissionType] = useState<"permanent" | "single_day" | "specified_days">("single_day");
  const [singleDate, setSingleDate] = useState(todayKey());
  const [multiDatesInput, setMultiDatesInput] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/driver-permissions");
    if (res.ok) {
      const json = await res.json();
      setDrivers(json.drivers || []);
      setPermissions(json.permissions || []);
      setPendingRevokes(new Set());
      if (!driverId && json.drivers?.length) setDriverId(json.drivers[0].driverId);
    }
  }, [driverId]);

  useEffect(() => {
    load();
  }, [load]);

  function toggleRevoke(permissionId: string) {
    setPendingRevokes((prev) => {
      const next = new Set(prev);
      if (next.has(permissionId)) next.delete(permissionId);
      else next.add(permissionId);
      return next;
    });
  }

  async function saveRevocations() {
    setSaving(true);
    for (const permissionId of Array.from(pendingRevokes)) {
      await fetch("/api/driver-permissions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissionId }),
      });
    }
    showToast("Driver permission changes saved.", "success");
    await load();
    setSaving(false);
  }

  async function grant(e: React.FormEvent) {
    e.preventDefault();
    const allowedDates =
      permissionType === "specified_days"
        ? multiDatesInput
            .split(",")
            .map((d) => d.trim())
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        : undefined;

    const res = await fetch("/api/driver-permissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        driverId,
        permissionType,
        singleDate: permissionType === "single_day" ? singleDate : undefined,
        allowedDates,
        notes,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast("Driver attendance permission saved.", "success");
      setNotes("");
      setMultiDatesInput("");
      load();
    } else {
      showToast(out.error || "Failed to grant permission.", "error");
    }
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        <div>
          <h1 className="section-title">Driver Attendance Permissions</h1>
          <p className="text-xs text-slate-500">
            Drivers can only submit attendance when authorized here (enforced server-side). Revocations require clicking <strong>Save Changes</strong>.
          </p>
        </div>

        <form onSubmit={grant} className="card space-y-3">
          <h2 className="text-sm font-bold text-brand-800">Grant Attendance Permission</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Driver</label>
              <select
                className="input-field"
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
              >
                {drivers.map((d) => (
                  <option key={d.driverId} value={d.driverId}>
                    {d.name} ({d.vehicleId || d.driverId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Permission Type</label>
              <select
                className="input-field"
                value={permissionType}
                onChange={(e) => setPermissionType(e.target.value as typeof permissionType)}
              >
                <option value="single_day">Single Day (auto-expires)</option>
                <option value="specified_days">Specified Days (comma-separated)</option>
                <option value="permanent">Permanent (until revoked)</option>
              </select>
            </div>
          </div>

          {permissionType === "single_day" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Allowed Date</label>
              <input
                type="date"
                required
                className="input-field sm:w-52"
                value={singleDate}
                onChange={(e) => setSingleDate(e.target.value)}
              />
            </div>
          )}

          {permissionType === "specified_days" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Allowed Dates (yyyy-MM-dd, comma separated)
              </label>
              <input
                type="text"
                required
                className="input-field"
                placeholder="2026-12-28, 2026-12-30, 2027-01-02"
                value={multiDatesInput}
                onChange={(e) => setMultiDatesInput(e.target.value)}
              />
            </div>
          )}

          <input
            type="text"
            className="input-field"
            placeholder="Optional note"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button type="submit" className="btn-primary">
            Save Permission
          </button>
        </form>

        <div className="space-y-2">
          {permissions.map((p) => {
            const isRevoking = pendingRevokes.has(p.permissionId);
            return (
              <div
                key={p.permissionId}
                className={`card flex flex-wrap items-center justify-between gap-3 ${
                  isRevoking ? "border-red-200 bg-red-50 opacity-80" : ""
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{p.driverName}</span>
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-brand-700">
                      {p.permissionType.replace("_", " ")}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p.active && !isRevoking
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {isRevoking ? "Pending Revoke" : p.active ? "Active" : "Revoked"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    {p.permissionType === "permanent"
                      ? "All dates until revoked"
                      : `Dates: ${p.allowedDates.join(", ")}`}
                    {p.notes ? ` · ${p.notes}` : ""}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Granted by {p.grantedBy}
                    {p.revokedBy ? ` · Revoked by ${p.revokedBy}` : ""}
                  </div>
                </div>
                {p.active && (
                  <button
                    type="button"
                    onClick={() => toggleRevoke(p.permissionId)}
                    className="btn-secondary border-red-200 text-xs text-red-700 hover:bg-red-50"
                  >
                    {isRevoking ? "Undo" : "Revoke"}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <SaveChangesBar
          dirtyCount={pendingRevokes.size}
          saving={saving}
          onSave={saveRevocations}
          onDiscard={() => setPendingRevokes(new Set())}
        />
      </main>
    </div>
  );
}
