"use client";

import { useEffect, useState, useCallback } from "react";
import NavBar from "@/components/NavBar";
import StatusBadge from "@/components/StatusBadge";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";

interface Student {
  studentId: string;
  name: string;
  email?: string;
  classCourse: string;
  route: string;
  defaultVehicleId: string;
  pickupStopId?: string;
  pickupStopName?: string;
  expectedPickupTime?: string;
  isRegularHosteler?: boolean;
  contact: string;
  status: "Active" | "Inactive";
}

interface StudentDraft {
  defaultVehicleId?: string;
  pickupStopId?: string;
  isRegularHosteler?: boolean;
  status?: "Active" | "Inactive";
}

interface Vehicle {
  vehicleId: string;
  vehicleNumber: string;
}

interface Stop {
  stopId: string;
  stopName: string;
  sequenceNumber: number;
  expectedPickupTime: string;
}

export default function StudentsPage() {
  const { showToast } = useToast();
  const [students, setStudents] = useState<Student[]>([]);
  const [drafts, setDrafts] = useState<Record<string, StudentDraft>>({});
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [stops, setStops] = useState<Stop[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    useDefaultPassword: true,
    password: "",
    classCourse: "",
    defaultVehicleId: "",
    pickupStopId: "",
    contact: "",
    isRegularHosteler: false,
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [sRes, vRes, stRes] = await Promise.all([
      fetch("/api/students"),
      fetch("/api/vehicles"),
      fetch("/api/stops"),
    ]);
    if (sRes.ok) setStudents((await sRes.json()).students);
    if (vRes.ok) setVehicles((await vRes.json()).vehicles);
    if (stRes.ok) setStops((await stRes.json()).stops || []);
    setDrafts({});
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function updateDraft(s: Student, patch: StudentDraft) {
    setDrafts((prev) => {
      const merged: StudentDraft = { ...(prev[s.studentId] || {}), ...patch };
      const cleaned: StudentDraft = {};
      if (merged.defaultVehicleId !== undefined && merged.defaultVehicleId !== s.defaultVehicleId) {
        cleaned.defaultVehicleId = merged.defaultVehicleId;
      }
      if (merged.pickupStopId !== undefined && merged.pickupStopId !== (s.pickupStopId || "")) {
        cleaned.pickupStopId = merged.pickupStopId;
      }
      if (
        merged.isRegularHosteler !== undefined &&
        merged.isRegularHosteler !== Boolean(s.isRegularHosteler)
      ) {
        cleaned.isRegularHosteler = merged.isRegularHosteler;
      }
      if (merged.status !== undefined && merged.status !== s.status) {
        cleaned.status = merged.status;
      }
      const next = { ...prev };
      if (Object.keys(cleaned).length === 0) delete next[s.studentId];
      else next[s.studentId] = cleaned;
      return next;
    });
  }

  const dirtyCount = Object.keys(drafts).length;

  async function saveAllChanges() {
    if (dirtyCount === 0) return;
    setSaving(true);
    let okCount = 0;
    let errMsg: string | null = null;
    for (const [studentId, patch] of Object.entries(drafts)) {
      const res = await fetch("/api/students", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, ...patch }),
      });
      if (res.ok) okCount++;
      else errMsg = (await res.json().catch(() => ({}))).error || "Failed to update student.";
    }
    if (errMsg) showToast(errMsg, "error");
    else showToast(`Saved ${okCount} student change(s).`, "success");
    await load();
    setSaving(false);
  }

  async function addStudent(e: React.FormEvent) {
    e.preventDefault();
    if (form.email && !form.useDefaultPassword && form.password.trim().length < 6) {
      showToast("Custom password must be at least 6 characters.", "error");
      return;
    }
    setSaving(true);
    const res = await fetch("/api/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(
        data.loginCreated
          ? `Student added with login (${data.loginEmail}).`
          : "Student added.",
        "success"
      );
      setShowAdd(false);
      setForm({
        name: "",
        email: "",
        useDefaultPassword: true,
        password: "",
        classCourse: "",
        defaultVehicleId: "",
        pickupStopId: "",
        contact: "",
        isRegularHosteler: false,
      });
      load();
    } else {
      showToast(data.error || "Failed to add student.", "error");
    }
    setSaving(false);
  }

  const filtered = students.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.studentId.toLowerCase().includes(search.toLowerCase()) ||
      (s.email || "").toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="section-title">Students & Pickup Assignments</h1>
            <p className="text-xs text-slate-500">
              Changes to vehicle, pickup stop, hosteler flag, or status are saved only when you click <strong>Save Changes</strong>.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowAdd((s) => !s)}>
            {showAdd ? "Cancel" : "+ Add Student"}
          </button>
        </div>

        {showAdd && (
          <form onSubmit={addStudent} className="card mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Full Name *</label>
              <input
                required
                placeholder="e.g. Riya Verma"
                className="input-field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Class / Course *</label>
              <input
                required
                placeholder="e.g. B.Tech CSE 2nd Yr"
                className="input-field"
                value={form.classCourse}
                onChange={(e) => setForm({ ...form, classCourse: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Email (for Student Login)
              </label>
              <input
                type="email"
                placeholder="student@saitm.ac.in"
                className="input-field"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.useDefaultPassword}
                  onChange={(e) =>
                    setForm({ ...form, useDefaultPassword: e.target.checked, password: "" })
                  }
                  className="h-4 w-4 accent-brand-500"
                />
                Use default password (<code className="rounded bg-brand-50 px-1 text-brand-700">student123</code>)
              </label>
              {!form.useDefaultPassword && (
                <input
                  type="password"
                  required={!!form.email}
                  minLength={6}
                  placeholder="Enter custom password (min 6 chars)"
                  className="input-field"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Default Vehicle *</label>
              <select
                required
                className="input-field"
                value={form.defaultVehicleId}
                onChange={(e) => setForm({ ...form, defaultVehicleId: e.target.value })}
              >
                <option value="">Select vehicle…</option>
                {vehicles.map((v) => (
                  <option key={v.vehicleId} value={v.vehicleId}>
                    {v.vehicleNumber}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Pickup Stop (optional)</label>
              <select
                className="input-field"
                value={form.pickupStopId}
                onChange={(e) => setForm({ ...form, pickupStopId: e.target.value })}
              >
                <option value="">Select pickup stop…</option>
                {stops.map((st) => (
                  <option key={st.stopId} value={st.stopId}>
                    {st.sequenceNumber}. {st.stopName} ({st.expectedPickupTime})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Contact Phone</label>
              <input
                placeholder="9998887777"
                className="input-field"
                value={form.contact}
                onChange={(e) => setForm({ ...form, contact: e.target.value })}
              />
            </div>
            <label className="flex items-center gap-2 pt-5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.isRegularHosteler}
                onChange={(e) => setForm({ ...form, isRegularHosteler: e.target.checked })}
                className="h-4 w-4 accent-brand-500"
              />
              Regular Hosteler
            </label>
            <button type="submit" disabled={saving} className="btn-primary sm:col-span-2">
              {saving ? "Saving…" : "Save New Student"}
            </button>
          </form>
        )}

        {/* Toolbar with search + always-visible Save Changes button */}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <input
            placeholder="Search by name, ID, or email…"
            className="input-field sm:max-w-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex items-center gap-2">
            {dirtyCount > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setDrafts({})}
                className="btn-secondary text-xs"
              >
                Discard
              </button>
            )}
            <button
              type="button"
              disabled={dirtyCount === 0 || saving}
              onClick={saveAllChanges}
              className="btn-primary text-xs"
            >
              {saving
                ? "Saving…"
                : dirtyCount > 0
                ? `Save Changes (${dirtyCount})`
                : "Save Changes"}
            </button>
          </div>
        </div>

        <div className="table-scroll mt-3">
          {loading ? (
            <div className="p-4 text-sm text-slate-400">Loading students…</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>Default Vehicle</th>
                  <th>Pickup Stop</th>
                  <th>Hosteler</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const d = drafts[s.studentId] || {};
                  const isDirty = Object.keys(d).length > 0;
                  const curVeh = d.defaultVehicleId ?? s.defaultVehicleId;
                  const curStop = d.pickupStopId ?? (s.pickupStopId || "");
                  const curHosteler = d.isRegularHosteler ?? Boolean(s.isRegularHosteler);
                  const curStatus = d.status ?? s.status;

                  return (
                    <tr key={s.studentId} className={isDirty ? "bg-amber-50/70" : ""}>
                      <td>
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          {s.name}
                          {isDirty && (
                            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-900">
                              Unsaved
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {s.studentId}
                          {s.email ? ` · ${s.email}` : ""}
                        </div>
                      </td>
                      <td>{s.classCourse}</td>
                      <td>
                        <select
                          value={curVeh}
                          onChange={(e) =>
                            updateDraft(s, { defaultVehicleId: e.target.value })
                          }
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
                        <select
                          value={curStop}
                          onChange={(e) =>
                            updateDraft(s, { pickupStopId: e.target.value })
                          }
                          className="rounded border border-stone-300 px-2 py-1 text-xs"
                        >
                          <option value="">Unassigned</option>
                          {stops.map((st) => (
                            <option key={st.stopId} value={st.stopId}>
                              {st.sequenceNumber}. {st.stopName} ({st.expectedPickupTime})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(s, { isRegularHosteler: !curHosteler })
                          }
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            curHosteler
                              ? "bg-accent-100 text-accent-700"
                              : "bg-stone-100 text-stone-500"
                          }`}
                        >
                          {curHosteler ? "Hosteler" : "Day Scholar"}
                        </button>
                      </td>
                      <td>
                        <StatusBadge status={curStatus} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="text-xs font-semibold text-brand-600 underline"
                          onClick={() =>
                            updateDraft(s, {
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
          dirtyCount={dirtyCount}
          saving={saving}
          onSave={saveAllChanges}
          onDiscard={() => setDrafts({})}
        />
      </main>
    </div>
  );
}
