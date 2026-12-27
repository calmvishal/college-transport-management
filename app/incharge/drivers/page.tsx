"use client";

import { useEffect, useState, useCallback } from "react";
import NavBar from "@/components/NavBar";
import StatusBadge from "@/components/StatusBadge";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";

interface Driver {
  driverId: string;
  name: string;
  phone: string;
  vehicleId: string;
  route: string;
  status: "Active" | "Inactive";
}

interface DriverDraft {
  name?: string;
  phone?: string;
  vehicleId?: string;
  status?: "Active" | "Inactive";
}

interface Vehicle {
  vehicleId: string;
  vehicleNumber: string;
}

export default function DriversPage() {
  const { showToast } = useToast();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DriverDraft>>({});
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", vehicleId: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [dRes, vRes] = await Promise.all([fetch("/api/drivers"), fetch("/api/vehicles")]);
    if (dRes.ok) setDrivers((await dRes.json()).drivers);
    if (vRes.ok) setVehicles((await vRes.json()).vehicles);
    setDrafts({});
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function updateDraft(drv: Driver, patch: DriverDraft) {
    setDrafts((prev) => {
      const merged: DriverDraft = { ...(prev[drv.driverId] || {}), ...patch };
      const cleaned: DriverDraft = {};
      if (merged.name !== undefined && merged.name !== drv.name) cleaned.name = merged.name;
      if (merged.phone !== undefined && merged.phone !== drv.phone) cleaned.phone = merged.phone;
      if (merged.vehicleId !== undefined && merged.vehicleId !== drv.vehicleId) {
        cleaned.vehicleId = merged.vehicleId;
      }
      if (merged.status !== undefined && merged.status !== drv.status) cleaned.status = merged.status;
      const next = { ...prev };
      if (Object.keys(cleaned).length === 0) delete next[drv.driverId];
      else next[drv.driverId] = cleaned;
      return next;
    });
  }

  async function saveAllChanges() {
    setSaving(true);
    let okCount = 0;
    let errMsg: string | null = null;
    for (const [driverId, patch] of Object.entries(drafts)) {
      const res = await fetch("/api/drivers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driverId, ...patch }),
      });
      if (res.ok) okCount++;
      else errMsg = (await res.json().catch(() => ({}))).error || "Failed to update driver.";
    }
    if (errMsg) showToast(errMsg, "error");
    else showToast(`Saved ${okCount} driver change(s).`, "success");
    await load();
    setSaving(false);
  }

  async function addDriver(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/drivers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (res.ok) {
      showToast("Driver added.", "success");
      setShowAdd(false);
      setForm({ name: "", phone: "", vehicleId: "" });
      load();
    } else {
      showToast(data.error || "Failed to add driver.", "error");
    }
    setSaving(false);
  }

  const filtered = drivers.filter((d) => d.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="section-title">Drivers</h1>
            <p className="text-xs text-slate-500">
              Edit driver assignments or status below and click <strong>Save Changes</strong> to apply.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowAdd((s) => !s)}>
            {showAdd ? "Cancel" : "+ Add Driver"}
          </button>
        </div>

        {showAdd && (
          <form onSubmit={addDriver} className="card mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Full name"
              className="input-field"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              required
              placeholder="Phone"
              className="input-field"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <select
              className="input-field"
              value={form.vehicleId}
              onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}
            >
              <option value="">Assign vehicle (optional)…</option>
              {vehicles.map((v) => (
                <option key={v.vehicleId} value={v.vehicleId}>
                  {v.vehicleNumber}
                </option>
              ))}
            </select>
            <button type="submit" disabled={saving} className="btn-primary sm:col-span-2">
              {saving ? "Saving…" : "Save New Driver"}
            </button>
          </form>
        )}

        <input
          placeholder="Search drivers…"
          className="input-field mt-4 sm:max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="table-scroll mt-4">
          {loading ? (
            <div className="p-4 text-sm text-slate-400">Loading drivers…</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Vehicle</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const dr = drafts[d.driverId] || {};
                  const isDirty = Object.keys(dr).length > 0;
                  const curName = dr.name ?? d.name;
                  const curPhone = dr.phone ?? d.phone;
                  const curVeh = dr.vehicleId ?? d.vehicleId;
                  const curStatus = dr.status ?? d.status;

                  return (
                    <tr key={d.driverId} className={isDirty ? "bg-amber-50/60" : ""}>
                      <td>
                        <input
                          type="text"
                          className="rounded border border-stone-300 px-2 py-1 text-xs font-medium"
                          value={curName}
                          onChange={(e) => updateDraft(d, { name: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="w-32 rounded border border-stone-300 px-2 py-1 text-xs"
                          value={curPhone}
                          onChange={(e) => updateDraft(d, { phone: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          value={curVeh}
                          onChange={(e) => updateDraft(d, { vehicleId: e.target.value })}
                          className="rounded border border-stone-300 px-2 py-1 text-xs"
                        >
                          <option value="">Unassigned</option>
                          {vehicles.map((v) => (
                            <option key={v.vehicleId} value={v.vehicleId}>
                              {v.vehicleNumber}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <StatusBadge status={curStatus} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="text-xs font-semibold text-brand-600 underline"
                          onClick={() =>
                            updateDraft(d, {
                              status: curStatus === "Active" ? "Inactive" : "Active",
                            })
                          }
                        >
                          {curStatus === "Active" ? "Deactivate" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <SaveChangesBar
          dirtyCount={Object.keys(drafts).length}
          saving={saving}
          onSave={saveAllChanges}
          onDiscard={() => setDrafts({})}
        />
      </main>
    </div>
  );
}
