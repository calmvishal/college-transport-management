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

interface CourseItem {
  id: string;
  name: string;
}

export default function StudentsPage() {
  const { showToast } = useToast();
  const [students, setStudents] = useState<Student[]>([]);
  const [drafts, setDrafts] = useState<Record<string, StudentDraft>>({});
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [stops, setStops] = useState<Stop[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [coursesNeedMigration, setCoursesNeedMigration] = useState(false);
  const [showCourses, setShowCourses] = useState(false);
  const [newCourseName, setNewCourseName] = useState("");
  const [courseBusy, setCourseBusy] = useState(false);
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

  // Full Edit Student modal state
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    classCourse: "",
    contact: "",
    defaultVehicleId: "",
    pickupStopId: "",
    isRegularHosteler: false,
    status: "Active" as "Active" | "Inactive",
    email: "",
    passwordMode: "keep" as "keep" | "default" | "custom",
    newPassword: "",
    showPassword: false,
    forcePasswordChange: false,
  });
  const [editSaving, setEditSaving] = useState(false);

  function openEditModal(s: Student) {
    setEditingStudent(s);
    setEditForm({
      name: s.name,
      classCourse: s.classCourse || "",
      contact: s.contact || "",
      defaultVehicleId: s.defaultVehicleId || "",
      pickupStopId: s.pickupStopId || "",
      isRegularHosteler: Boolean(s.isRegularHosteler),
      status: s.status,
      email: s.email || "",
      passwordMode: "keep",
      newPassword: "",
      showPassword: false,
      forcePasswordChange: false,
    });
  }

  async function saveEditedStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStudent) return;
    if (editForm.passwordMode === "custom" && editForm.newPassword.trim().length < 6) {
      showToast("New password must be at least 6 characters.", "error");
      return;
    }
    if (
      editForm.passwordMode !== "keep" &&
      !editForm.email.trim() &&
      !editingStudent.email
    ) {
      showToast("Please enter a login email before setting a password.", "error");
      return;
    }

    setEditSaving(true);
    try {
      const res = await fetch("/api/students", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: editingStudent.studentId,
          name: editForm.name.trim(),
          classCourse: editForm.classCourse,
          contact: editForm.contact.trim(),
          defaultVehicleId: editForm.defaultVehicleId,
          pickupStopId: editForm.pickupStopId,
          isRegularHosteler: editForm.isRegularHosteler,
          status: editForm.status,
          email: editForm.email.trim(),
          useDefaultPassword: editForm.passwordMode === "default",
          newPassword: editForm.passwordMode === "custom" ? editForm.newPassword.trim() : "",
          forcePasswordChange:
            editForm.passwordMode !== "keep" ? editForm.forcePasswordChange : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(
          json.loginCreated
            ? `Updated ${editForm.name.trim()} & created login account.`
            : json.passwordUpdated
            ? `Updated ${editForm.name.trim()} & password.`
            : `Updated ${editForm.name.trim()}.`,
          "success"
        );
        setEditingStudent(null);
        await load();
      } else {
        showToast(json.error || "Failed to update student.", "error");
      }
    } catch {
      showToast("Network error while saving student details.", "error");
    } finally {
      setEditSaving(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    const [sRes, vRes, stRes, cRes] = await Promise.all([
      fetch("/api/students"),
      fetch("/api/vehicles"),
      fetch("/api/stops"),
      fetch("/api/courses"),
    ]);
    if (sRes.ok) setStudents((await sRes.json()).students);
    if (vRes.ok) setVehicles((await vRes.json()).vehicles);
    if (stRes.ok) setStops((await stRes.json()).stops || []);
    if (cRes.ok) {
      const cJson = await cRes.json();
      setCourses(cJson.courses || []);
      setCoursesNeedMigration(Boolean(cJson.needsMigration));
    }
    setDrafts({});
    setLoading(false);
  }, []);

  async function handleAddCourse(e: React.FormEvent) {
    e.preventDefault();
    const clean = newCourseName.trim();
    if (!clean) return;
    setCourseBusy(true);
    try {
      const res = await fetch("/api/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.course) {
        setCourses((prev) =>
          [...prev, json.course].sort((a, b) => a.name.localeCompare(b.name))
        );
        setNewCourseName("");
        showToast(`Added course "${json.course.name}".`, "success");
      } else {
        showToast(json.error || "Failed to add course.", "error");
      }
    } catch {
      showToast("Network error while adding course.", "error");
    } finally {
      setCourseBusy(false);
    }
  }

  async function handleDeleteCourse(course: CourseItem) {
    setCourseBusy(true);
    try {
      const res = await fetch("/api/courses", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: course.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setCourses((prev) => prev.filter((c) => c.id !== course.id));
        if (form.classCourse === course.name) {
          setForm((f) => ({ ...f, classCourse: "" }));
        }
        showToast(`Removed course "${course.name}".`, "success");
      } else {
        showToast(json.error || "Failed to delete course.", "error");
      }
    } catch {
      showToast("Network error while deleting course.", "error");
    } finally {
      setCourseBusy(false);
    }
  }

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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowCourses((v) => !v)}
            >
              {showCourses ? "Hide Courses" : "Manage Courses"}
            </button>
            <button className="btn-primary" onClick={() => setShowAdd((s) => !s)}>
              {showAdd ? "Cancel" : "+ Add Student"}
            </button>
          </div>
        </div>

        {showCourses && (
          <div className="card mt-4 space-y-3 border-l-4 border-l-accent-500">
            <div>
              <h2 className="text-sm font-bold text-brand-800">
                Configure Course Dropdown Options
              </h2>
              <p className="text-xs text-slate-500">
                These courses appear in the dropdown when adding a new student.
              </p>
            </div>
            {coursesNeedMigration && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Database table <code>courses</code> is not created yet. Run{" "}
                <code>supabase/migrations/006_courses.sql</code> in the Supabase SQL Editor to
                save custom courses on live Supabase.
              </div>
            )}
            <form onSubmit={handleAddCourse} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                required
                maxLength={80}
                placeholder="e.g. B.Tech CSE 2nd Yr or Diploma Mechanical"
                className="input-field flex-1"
                value={newCourseName}
                onChange={(e) => setNewCourseName(e.target.value)}
              />
              <button
                type="submit"
                disabled={courseBusy}
                className="btn-primary whitespace-nowrap text-xs"
              >
                {courseBusy ? "Saving…" : "+ Add Course"}
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {courses.map((c) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-slate-800"
                >
                  {c.name}
                  <button
                    type="button"
                    aria-label={`Remove ${c.name}`}
                    disabled={courseBusy}
                    onClick={() => handleDeleteCourse(c)}
                    className="ml-0.5 text-red-600 hover:text-red-800 disabled:opacity-40"
                  >
                    ×
                  </button>
                </span>
              ))}
              {courses.length === 0 && (
                <span className="text-xs text-slate-400">
                  No courses configured yet. Add one above.
                </span>
              )}
            </div>
          </div>
        )}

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
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-600">Course *</label>
                <button
                  type="button"
                  onClick={() => setShowCourses(true)}
                  className="text-[11px] font-semibold text-brand-600 hover:underline"
                >
                  + Configure courses
                </button>
              </div>
              <select
                required
                className="input-field"
                value={form.classCourse}
                onChange={(e) => setForm({ ...form, classCourse: e.target.value })}
              >
                <option value="">Select course…</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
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
                        <div className="flex items-center gap-2.5 whitespace-nowrap">
                          <button
                            type="button"
                            className="text-xs font-semibold text-brand-700 underline"
                            onClick={() => openEditModal(s)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="text-xs font-semibold text-slate-600 underline"
                            onClick={() =>
                              updateDraft(s, {
                                status: curStatus === "Active" ? "Inactive" : "Active",
                              })
                            }
                          >
                            {curStatus === "Active" ? "Deactivate" : "Activate"}
                          </button>
                        </div>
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

        {/* Full Edit Student Modal */}
        {editingStudent && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form
              onSubmit={saveEditedStudent}
              className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
            >
              <div className="flex items-start justify-between gap-2 border-b border-stone-200 pb-3">
                <div>
                  <h2 className="text-base font-bold text-brand-800">
                    Edit Student — {editingStudent.name}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {editingStudent.studentId} · Changes apply only when you click Save Changes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-stone-100"
                >
                  ×
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Full Name *
                  </label>
                  <input
                    required
                    className="input-field"
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Course *
                  </label>
                  <select
                    required
                    className="input-field"
                    value={editForm.classCourse}
                    onChange={(e) => setEditForm({ ...editForm, classCourse: e.target.value })}
                  >
                    <option value="">Select course…</option>
                    {editForm.classCourse &&
                      !courses.some((c) => c.name === editForm.classCourse) && (
                        <option value={editForm.classCourse}>
                          {editForm.classCourse} (current)
                        </option>
                      )}
                    {courses.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Contact Phone
                  </label>
                  <input
                    className="input-field"
                    placeholder="9998887777"
                    value={editForm.contact}
                    onChange={(e) => setEditForm({ ...editForm, contact: e.target.value })}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Status
                  </label>
                  <select
                    className="input-field"
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        status: e.target.value as "Active" | "Inactive",
                      })
                    }
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Default Vehicle
                  </label>
                  <select
                    className="input-field"
                    value={editForm.defaultVehicleId}
                    onChange={(e) =>
                      setEditForm({ ...editForm, defaultVehicleId: e.target.value })
                    }
                  >
                    <option value="">Unassigned</option>
                    {vehicles.map((v) => (
                      <option key={v.vehicleId} value={v.vehicleId}>
                        {v.vehicleNumber}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Pickup Stop
                  </label>
                  <select
                    className="input-field"
                    value={editForm.pickupStopId}
                    onChange={(e) =>
                      setEditForm({ ...editForm, pickupStopId: e.target.value })
                    }
                  >
                    <option value="">Unassigned</option>
                    {stops.map((st) => (
                      <option key={st.stopId} value={st.stopId}>
                        {st.sequenceNumber}. {st.stopName} ({st.expectedPickupTime})
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-500"
                    checked={editForm.isRegularHosteler}
                    onChange={(e) =>
                      setEditForm({ ...editForm, isRegularHosteler: e.target.checked })
                    }
                  />
                  Regular Hosteler
                </label>
              </div>

              {/* Login Account Section */}
              <div className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-brand-800">
                  Login Account & Password
                </h3>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Login Email{" "}
                    {!editingStudent.email && (
                      <span className="text-[11px] font-normal text-amber-700">
                        (no login account yet — enter email to create one)
                      </span>
                    )}
                  </label>
                  <input
                    type="email"
                    className="input-field bg-white"
                    placeholder="student@saitm.ac.in"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5 text-xs text-slate-700">
                  <div className="font-medium text-slate-600">Password</div>
                  <div className="flex flex-wrap gap-3">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="passwordMode"
                        className="accent-brand-600"
                        checked={editForm.passwordMode === "keep"}
                        onChange={() =>
                          setEditForm({ ...editForm, passwordMode: "keep", newPassword: "" })
                        }
                      />
                      Keep unchanged
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="passwordMode"
                        className="accent-brand-600"
                        checked={editForm.passwordMode === "default"}
                        onChange={() =>
                          setEditForm({ ...editForm, passwordMode: "default", newPassword: "" })
                        }
                      />
                      Reset to <code className="rounded bg-brand-50 px-1 text-brand-700">student123</code>
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="passwordMode"
                        className="accent-brand-600"
                        checked={editForm.passwordMode === "custom"}
                        onChange={() =>
                          setEditForm({ ...editForm, passwordMode: "custom" })
                        }
                      />
                      Set new password
                    </label>
                  </div>
                </div>

                {editForm.passwordMode === "custom" && (
                  <div className="relative">
                    <input
                      type={editForm.showPassword ? "text" : "password"}
                      minLength={6}
                      required
                      placeholder="Enter new password (min 6 chars)"
                      className="input-field bg-white pr-10"
                      value={editForm.newPassword}
                      onChange={(e) =>
                        setEditForm({ ...editForm, newPassword: e.target.value })
                      }
                    />
                    <button
                      type="button"
                      aria-label={editForm.showPassword ? "Hide password" : "Show password"}
                      onClick={() =>
                        setEditForm({ ...editForm, showPassword: !editForm.showPassword })
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-brand-700"
                    >
                      {editForm.showPassword ? (
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.88 4.24A9.77 9.77 0 0112 4c5 0 9.27 3.11 11 8a11.7 11.7 0 01-2.16 3.19M6.61 6.61A11.76 11.76 0 001 12c1.73 4.89 6 8 11 8a9.8 9.8 0 005.39-1.61" />
                        </svg>
                      ) : (
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                )}

                {editForm.passwordMode !== "keep" && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-brand-500"
                      checked={editForm.forcePasswordChange}
                      onChange={(e) =>
                        setEditForm({ ...editForm, forcePasswordChange: e.target.checked })
                      }
                    />
                    Force password change on next login
                  </label>
                )}
              </div>

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  disabled={editSaving}
                  onClick={() => setEditingStudent(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary text-xs"
                  disabled={editSaving}
                >
                  {editSaving ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
