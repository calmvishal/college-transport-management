"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import NavBar from "@/components/NavBar";
import StatusBadge from "@/components/StatusBadge";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";

interface Vehicle {
  vehicleId: string;
  vehicleNumber: string;
  route: string;
  capacity: number;
  driverId: string;
  status: "Active" | "Inactive";
}

interface VehicleDraft {
  vehicleNumber: string;
  capacity: number;
  driverId: string;
  status: "Active" | "Inactive";
}

export default function VehiclesPage() {
  const { showToast } = useToast();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Partial<VehicleDraft>>>({});
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ vehicleNumber: "", capacity: 40, driverId: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/vehicles");
    if (res.ok) {
      setVehicles((await res.json()).vehicles);
      setDrafts({});
      setPendingDeletes(new Set());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function updateDraft(v: Vehicle, patch: Partial<VehicleDraft>) {
    setDrafts((prev) => {
      const merged = { ...(prev[v.vehicleId] || {}), ...patch };
      // Drop draft keys that match the original persisted values
      const cleaned: Partial<VehicleDraft> = {};
      if (merged.vehicleNumber !== undefined && merged.vehicleNumber !== v.vehicleNumber) {
        cleaned.vehicleNumber = merged.vehicleNumber;
      }
      if (merged.capacity !== undefined && merged.capacity !== v.capacity) {
        cleaned.capacity = merged.capacity;
      }
      if (merged.driverId !== undefined && merged.driverId !== v.driverId) {
        cleaned.driverId = merged.driverId;
      }
      if (merged.status !== undefined && merged.status !== v.status) {
        cleaned.status = merged.status;
      }
      const next = { ...prev };
      if (Object.keys(cleaned).length === 0) delete next[v.vehicleId];
      else next[v.vehicleId] = cleaned;
      return next;
    });
  }

  function togglePendingDelete(vehicleId: string) {
    setPendingDeletes((prev) => {
      const next = new Set(prev);
      if (next.has(vehicleId)) next.delete(vehicleId);
      else next.add(vehicleId);
      return next;
    });
  }

  const dirtyCount = useMemo(() => {
    const editedIds = Object.keys(drafts).filter((id) => !pendingDeletes.has(id));
    return editedIds.length + pendingDeletes.size;
  }, [drafts, pendingDeletes]);

  async function saveAllChanges() {
    if (pendingDeletes.size > 0) {
      const names = vehicles
        .filter((v) => pendingDeletes.has(v.vehicleId))
        .map((v) => v.vehicleNumber)
        .join(", ");
      if (
        !window.confirm(
          `Save changes and permanently delete: ${names}? Active students/drivers on deleted vehicles will be unassigned (past history stays intact).`
        )
      ) {
        return;
      }
    }

    setSaving(true);
    let okCount = 0;
    let errMsg: string | null = null;

    // 1. Apply edits for non-deleted vehicles
    for (const [vehicleId, patch] of Object.entries(drafts)) {
      if (pendingDeletes.has(vehicleId)) continue;
      if (patch.capacity !== undefined && (!Number.isInteger(patch.capacity) || patch.capacity < 1)) {
        errMsg = "Capacity must be a positive whole number.";
        continue;
      }
      const res = await fetch("/api/vehicles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vehicleId, ...patch }),
      });
      if (res.ok) okCount++;
      else errMsg = (await res.json().catch(() => ({}))).error || "Failed to update vehicle.";
    }

    // 2. Apply deletions
    for (const vehicleId of Array.from(pendingDeletes)) {
      const res = await fetch("/api/vehicles", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vehicleId }),
      });
      if (res.ok) okCount++;
      else errMsg = (await res.json().catch(() => ({}))).error || "Failed to delete vehicle.";
    }

    if (errMsg) showToast(errMsg, "error");
    else showToast(`Saved ${okCount} vehicle change(s).`, "success");
    await load();
    setSaving(false);
  }

  function discardAll() {
    setDrafts({});
    setPendingDeletes(new Set());
  }

  async function addVehicle(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/vehicles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (res.ok) {
      showToast("Vehicle added.", "success");
      setShowAdd(false);
      setForm({ vehicleNumber: "", capacity: 40, driverId: "" });
      load();
    } else {
      showToast(data.error || "Failed to add vehicle.", "error");
    }
    setSaving(false);
  }

  const filtered = vehicles.filter(
    (v) =>
      v.vehicleNumber.toLowerCase().includes(search.toLowerCase()) ||
      v.route.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="section-title">Vehicles</h1>
            <p className="text-xs text-slate-500">
              Edit details, toggle status, or mark vehicles for deletion — then click <strong>Save Changes</strong> to apply.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowAdd((s) => !s)}>
            {showAdd ? "Cancel" : "+ Add Vehicle"}
          </button>
        </div>

        {showAdd && (
          <form onSubmit={addVehicle} className="card mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Vehicle number (e.g. Bus 4)"
              className="input-field"
              value={form.vehicleNumber}
              onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })}
            />
            <input
              required
              type="number"
              min={1}
              placeholder="Capacity"
              className="input-field"
              value={form.capacity}
              onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
            />
            <input
              placeholder="Driver ID (optional)"
              className="input-field"
              value={form.driverId}
              onChange={(e) => setForm({ ...form, driverId: e.target.value })}
            />
            <button type="submit" disabled={saving} className="btn-primary sm:col-span-2">
              {saving ? "Saving…" : "Save New Vehicle"}
            </button>
          </form>
        )}

        <input
          placeholder="Search vehicles…"
          className="input-field mt-4 sm:max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="table-scroll mt-4">
          {loading ? (
            <div className="p-4 text-sm text-slate-400">Loading vehicles…</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Route</th>
                  <th>Capacity</th>
                  <th>Driver ID</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((v) => {
                  const d = drafts[v.vehicleId] || {};
                  const isDel = pendingDeletes.has(v.vehicleId);
                  const isDirty = !isDel && Object.keys(d).length > 0;
                  const curNum = d.vehicleNumber ?? v.vehicleNumber;
                  const curCap = d.capacity ?? v.capacity;
                  const curDriver = d.driverId ?? v.driverId;
                  const curStatus = d.status ?? v.status;

                  return (
                    <tr
                      key={v.vehicleId}
                      className={
                        isDel
                          ? "bg-red-50/70 opacity-75"
                          : isDirty
                          ? "bg-amber-50/60"
                          : ""
                      }
                    >
                      <td>
                        <input
                          type="text"
                          disabled={isDel}
                          className={`rounded border border-stone-300 px-2 py-1 text-xs font-medium ${
                            isDel ? "line-through" : ""
                          }`}
                          value={curNum}
                          onChange={(e) => updateDraft(v, { vehicleNumber: e.target.value })}
                        />
                        {isDel && (
                          <div className="mt-0.5 text-[10px] font-semibold text-red-700">
                            Pending delete (click Save Changes)
                          </div>
                        )}
                      </td>
                      <td className="text-xs text-slate-600">{v.route}</td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          disabled={isDel}
                          className="w-20 rounded border border-stone-300 px-2 py-1 text-xs"
                          value={curCap}
                          onChange={(e) => updateDraft(v, { capacity: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          disabled={isDel}
                          placeholder="-"
                          className="w-28 rounded border border-stone-300 px-2 py-1 text-xs"
                          value={curDriver}
                          onChange={(e) => updateDraft(v, { driverId: e.target.value })}
                        />
                      </td>
                      <td>
                        <StatusBadge status={isDel ? "Inactive" : curStatus} />
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isDel}
                            className="text-xs font-semibold text-brand-600 underline disabled:opacity-40"
                            onClick={() =>
                              updateDraft(v, {
                                status: curStatus === "Active" ? "Inactive" : "Active",
                              })
                            }
                          >
                            {curStatus === "Active" ? "Deactivate" : "Activate"}
                          </button>
                          <button
                            type="button"
                            className="text-xs font-semibold text-red-600 underline"
                            onClick={() => togglePendingDelete(v.vehicleId)}
                          >
                            {isDel ? "Undo Delete" : "Delete"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-xs text-slate-400">
                      No vehicles found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <SaveChangesBar
          dirtyCount={dirtyCount}
          saving={saving}
          onSave={saveAllChanges}
          onDiscard={discardAll}
        />
      </main>
    </div>
  );
}
