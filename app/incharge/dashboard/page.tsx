"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import NavBar from "@/components/NavBar";
import DateNav from "@/components/DateNav";
import StatusBadge from "@/components/StatusBadge";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";
import { todayKey, isPastDate } from "@/lib/dateUtils";

interface VehicleView {
  vehicleId: string;
  vehicleNumber: string;
  capacity: number;
  booked: number;
  operationalStudents: number;
  present: number;
  absent: number;
  status: "Sent" | "Not Sent" | "Unmarked";
}

interface StudentView {
  studentId: string;
  studentName: string;
  defaultVehicleId: string;
  operationalVehicleId: string | null;
  booked: boolean;
  attendance: string;
}

interface Summary {
  date: string;
  totalVehicles: number;
  vehiclesSent: number;
  vehiclesNotSent: number;
  studentsBooked: number;
  studentsPresent: number;
  studentsAbsentStudent: number;
  studentsAbsentVehicleNotSent: number;
  clubbedStudents: number;
}

interface StatusDraft {
  status: "Sent" | "Not Sent";
  reason: string;
}

function SummaryCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-brand-800">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export default function InchargeDailyDashboard() {
  const { showToast } = useToast();
  const [date, setDate] = useState(todayKey());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [holiday, setHoliday] = useState<{ isHoliday: boolean; reason: string }>({
    isHoliday: false,
    reason: "",
  });
  const [vehicles, setVehicles] = useState<VehicleView[]>([]);
  const [students, setStudents] = useState<StudentView[]>([]);
  const [draftStatuses, setDraftStatuses] = useState<Record<string, StatusDraft>>({});
  const [loading, setLoading] = useState(true);
  const [showStudents, setShowStudents] = useState(false);
  const [studentFilter, setStudentFilter] = useState<"all" | "unbooked" | "booked">("all");
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedToBook, setSelectedToBook] = useState<Set<string>>(new Set());
  const [bookingBusy, setBookingBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/daily-dashboard?date=${date}`);
    if (res.ok) {
      const data = await res.json();
      setSummary(data.summary);
      setHoliday(data.holiday || { isHoliday: false, reason: "" });
      setVehicles(data.vehicles);
      setStudents(data.students);
      setDraftStatuses({});
      setSelectedToBook(new Set());
    }
    setLoading(false);
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  const totalAbsent = summary
    ? summary.studentsAbsentStudent + summary.studentsAbsentVehicleNotSent
    : 0;

  const vehicleNameById = useMemo(
    () => new Map(vehicles.map((v) => [v.vehicleId, v.vehicleNumber])),
    [vehicles]
  );
  const vehicleLabel = (id: string | null) =>
    id ? vehicleNameById.get(id) || id : "-";

  const unbookedCount = useMemo(
    () => students.filter((s) => !s.booked).length,
    [students]
  );
  const bookedCount = students.length - unbookedCount;

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students
      .filter((s) => {
        if (studentFilter === "unbooked" && s.booked) return false;
        if (studentFilter === "booked" && !s.booked) return false;
        if (!q) return true;
        return (
          s.studentName.toLowerCase().includes(q) ||
          s.studentId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.studentName.localeCompare(b.studentName));
  }, [students, studentFilter, studentSearch]);

  const visibleUnbookedIds = useMemo(
    () => filteredStudents.filter((s) => !s.booked).map((s) => s.studentId),
    [filteredStudents]
  );
  const allVisibleUnbookedSelected =
    visibleUnbookedIds.length > 0 &&
    visibleUnbookedIds.every((id) => selectedToBook.has(id));

  function toggleStudentToBook(studentId: string) {
    setSelectedToBook((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  }

  function toggleSelectAllUnbooked() {
    setSelectedToBook((prev) => {
      const next = new Set(prev);
      if (allVisibleUnbookedSelected) {
        for (const id of visibleUnbookedIds) next.delete(id);
      } else {
        for (const id of visibleUnbookedIds) next.add(id);
      }
      return next;
    });
  }

  async function bookStudents(studentIds: string[]) {
    if (studentIds.length === 0) return;
    setBookingBusy(true);
    try {
      const res = await fetch("/api/incharge/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, studentIds }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        showToast(
          `Booked ${json.bookedCount} student(s) for ${date}${
            json.skippedCount ? ` (${json.skippedCount} already booked)` : ""
          }.`,
          "success"
        );
        await load();
      } else {
        showToast(json.error || "Failed to book students.", "error");
      }
    } catch {
      showToast("Network error while booking students.", "error");
    } finally {
      setBookingBusy(false);
    }
  }

  function setStatusDraft(v: VehicleView, status: "Sent" | "Not Sent") {
    setDraftStatuses((prev) => {
      const existing = prev[v.vehicleId];
      if (status === v.status && !existing?.reason) {
        const next = { ...prev };
        delete next[v.vehicleId];
        return next;
      }
      return {
        ...prev,
        [v.vehicleId]: {
          status,
          reason: status === "Not Sent" ? existing?.reason || "" : "",
        },
      };
    });
  }

  async function saveStatusChanges() {
    for (const [vehicleId, dr] of Object.entries(draftStatuses)) {
      if (dr.status === "Not Sent" && !dr.reason.trim()) {
        const vName = vehicles.find((v) => v.vehicleId === vehicleId)?.vehicleNumber || vehicleId;
        showToast(`Please enter a reason for marking ${vName} Not Sent.`, "error");
        return;
      }
    }

    setSaving(true);
    let errMsg: string | null = null;
    for (const [vehicleId, dr] of Object.entries(draftStatuses)) {
      const res = await fetch("/api/vehicle-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          vehicleId,
          status: dr.status,
          reason: dr.reason.trim(),
        }),
      });
      if (!res.ok) {
        errMsg = (await res.json().catch(() => ({}))).error || "Failed to save vehicle status.";
      }
    }
    if (errMsg) showToast(errMsg, "error");
    else showToast("Vehicle status changes saved.", "success");
    await load();
    setSaving(false);
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="section-title">Daily Dashboard</h1>
        <p className="text-xs text-slate-500">
          Select Sent / Not Sent statuses below and click <strong>Save Changes</strong> to apply.
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <DateNav date={date} onChange={setDate} />
          {!isPastDate(date) && !loading && unbookedCount > 0 && (
            <button
              type="button"
              className="btn-primary text-xs"
              onClick={() => {
                setShowStudents(true);
                setStudentFilter("unbooked");
                setTimeout(() => {
                  document
                    .getElementById("student-daily-view")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 50);
              }}
            >
              Book Students ({unbookedCount} Unbooked)
            </button>
          )}
        </div>

        {isPastDate(date) && (
          <div className="mt-4 rounded-lg bg-stone-100 px-3 py-2 text-sm text-slate-600">
            You&apos;re viewing a past date. This view is read-only.
          </div>
        )}

        {holiday.isHoliday && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
            Holiday — {holiday.reason || "Non-working day"}
          </div>
        )}

        {loading || !summary ? (
          <div className="card mt-6 animate-pulse text-slate-400">Loading…</div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <SummaryCard label="Vehicles" value={`${summary.vehiclesSent} / ${summary.totalVehicles}`} sub="Sent" />
              <SummaryCard label="Students Booked" value={summary.studentsBooked} />
              <SummaryCard label="Students Present" value={summary.studentsPresent} />
              <SummaryCard label="Students Absent" value={totalAbsent} />
              <SummaryCard label="Clubbed" value={summary.clubbedStudents} />
              <SummaryCard label="Vehicles Not Sent" value={summary.vehiclesNotSent} />
            </div>

            <div className="card mt-6">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold text-brand-800">
                  Vehicles Present: {summary.vehiclesSent} / {summary.totalVehicles}
                </h2>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Capacity</th>
                      <th>Booked</th>
                      <th>Operational</th>
                      <th>Present</th>
                      <th>Absent</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((v) => {
                      const dr = draftStatuses[v.vehicleId];
                      const displayStatus = dr?.status ?? v.status;
                      return (
                        <tr key={v.vehicleId} className={dr ? "bg-amber-50/60" : ""}>
                          <td className="font-medium">{v.vehicleNumber}</td>
                          <td>{v.capacity}</td>
                          <td>{v.booked}</td>
                          <td>{v.operationalStudents}</td>
                          <td>{v.present}</td>
                          <td>{v.absent}</td>
                          <td>
                            <StatusBadge status={displayStatus} />
                            {dr && (
                              <span className="ml-1 text-[10px] font-semibold text-amber-800">
                                (unsaved)
                              </span>
                            )}
                          </td>
                          <td>
                            <div className="flex flex-col gap-1.5">
                              <div className="flex gap-1">
                                <button
                                  type="button"
                                  className={`rounded border px-2 py-1 text-xs font-medium ${
                                    displayStatus === "Sent"
                                      ? "border-emerald-600 bg-emerald-600 text-white"
                                      : "border-stone-300 bg-white text-slate-700 hover:bg-emerald-50"
                                  }`}
                                  disabled={isPastDate(date)}
                                  onClick={() => setStatusDraft(v, "Sent")}
                                >
                                  Sent
                                </button>
                                <button
                                  type="button"
                                  className={`rounded border px-2 py-1 text-xs font-medium ${
                                    displayStatus === "Not Sent"
                                      ? "border-red-600 bg-red-600 text-white"
                                      : "border-stone-300 bg-white text-slate-700 hover:bg-red-50"
                                  }`}
                                  disabled={isPastDate(date)}
                                  onClick={() => setStatusDraft(v, "Not Sent")}
                                >
                                  Not Sent
                                </button>
                              </div>
                              {dr?.status === "Not Sent" && (
                                <input
                                  type="text"
                                  placeholder="Reason (required)"
                                  className="w-40 rounded border border-red-300 bg-white px-2 py-1 text-xs"
                                  value={dr.reason}
                                  onChange={(e) =>
                                    setDraftStatuses((prev) => ({
                                      ...prev,
                                      [v.vehicleId]: { status: "Not Sent", reason: e.target.value },
                                    }))
                                  }
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <SaveChangesBar
              dirtyCount={Object.keys(draftStatuses).length}
              saving={saving}
              onSave={saveStatusChanges}
              onDiscard={() => setDraftStatuses({})}
            />

            <div id="student-daily-view" className="card mt-6">
              <button
                type="button"
                className="flex w-full items-center justify-between text-left font-semibold text-brand-800"
                onClick={() => setShowStudents((s) => !s)}
              >
                <span>
                  Student-wise Daily View{" "}
                  <span className="ml-1 text-xs font-normal text-slate-500">
                    ({bookedCount} booked · {unbookedCount} unbooked)
                  </span>
                </span>
                <span className="text-sm text-slate-400">{showStudents ? "Hide" : "Show"}</span>
              </button>

              {showStudents && (
                <div className="mt-4 space-y-3">
                  {/* Filters & Search */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ["all", `All (${students.length})`],
                          ["unbooked", `Unbooked (${unbookedCount})`],
                          ["booked", `Booked (${bookedCount})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStudentFilter(key)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                            studentFilter === key
                              ? "border-brand-600 bg-brand-600 text-white"
                              : "border-stone-300 bg-white text-slate-700 hover:bg-brand-50"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      placeholder="Search name or ID…"
                      className="input-field sm:w-56"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                    />
                  </div>

                  {/* Multi-select bulk booking bar */}
                  {!isPastDate(date) && selectedToBook.size > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2">
                      <span className="text-xs font-semibold text-brand-900">
                        {selectedToBook.size} unbooked student(s) selected for {date}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="btn-secondary text-xs"
                          disabled={bookingBusy}
                          onClick={() => setSelectedToBook(new Set())}
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          className="btn-primary text-xs"
                          disabled={bookingBusy}
                          onClick={() => bookStudents(Array.from(selectedToBook))}
                        >
                          {bookingBusy
                            ? "Booking…"
                            : `Book Selected (${selectedToBook.size})`}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          {!isPastDate(date) && (
                            <th className="w-8">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-stone-300 text-brand-600"
                                aria-label="Select all visible unbooked students"
                                checked={allVisibleUnbookedSelected}
                                disabled={visibleUnbookedIds.length === 0}
                                onChange={toggleSelectAllUnbooked}
                              />
                            </th>
                          )}
                          <th>Student</th>
                          <th>Default Vehicle</th>
                          <th>Operational Vehicle</th>
                          <th>Booking</th>
                          <th>Attendance</th>
                          {!isPastDate(date) && <th>Action</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredStudents.map((s) => (
                          <tr
                            key={s.studentId}
                            className={selectedToBook.has(s.studentId) ? "bg-brand-50/60" : ""}
                          >
                            {!isPastDate(date) && (
                              <td>
                                {!s.booked ? (
                                  <input
                                    type="checkbox"
                                    className="h-4 w-4 rounded border-stone-300 text-brand-600"
                                    aria-label={`Select ${s.studentName}`}
                                    checked={selectedToBook.has(s.studentId)}
                                    onChange={() => toggleStudentToBook(s.studentId)}
                                  />
                                ) : null}
                              </td>
                            )}
                            <td>
                              <div className="font-medium text-slate-900">{s.studentName}</div>
                              <div className="text-[11px] text-slate-400">{s.studentId}</div>
                            </td>
                            <td>{vehicleLabel(s.defaultVehicleId)}</td>
                            <td>{vehicleLabel(s.operationalVehicleId)}</td>
                            <td>
                              <StatusBadge
                                status={
                                  s.booked
                                    ? "Booked"
                                    : holiday.isHoliday
                                    ? "Holiday"
                                    : "Not Booked"
                                }
                              />
                            </td>
                            <td>
                              <StatusBadge status={s.attendance} />
                            </td>
                            {!isPastDate(date) && (
                              <td>
                                {!s.booked ? (
                                  <button
                                    type="button"
                                    className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                                    disabled={bookingBusy}
                                    onClick={() => bookStudents([s.studentId])}
                                  >
                                    Book
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                        {filteredStudents.length === 0 && (
                          <tr>
                            <td
                              colSpan={isPastDate(date) ? 5 : 7}
                              className="py-6 text-center text-xs text-slate-400"
                            >
                              No students match the current filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
