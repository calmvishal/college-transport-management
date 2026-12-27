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
  const [vehicles, setVehicles] = useState<VehicleView[]>([]);
  const [students, setStudents] = useState<StudentView[]>([]);
  const [draftStatuses, setDraftStatuses] = useState<Record<string, StatusDraft>>({});
  const [loading, setLoading] = useState(true);
  const [showStudents, setShowStudents] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/daily-dashboard?date=${date}`);
    if (res.ok) {
      const data = await res.json();
      setSummary(data.summary);
      setVehicles(data.vehicles);
      setStudents(data.students);
      setDraftStatuses({});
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

        <div className="mt-4">
          <DateNav date={date} onChange={setDate} />
        </div>

        {isPastDate(date) && (
          <div className="mt-4 rounded-lg bg-stone-100 px-3 py-2 text-sm text-slate-600">
            You&apos;re viewing a past date. This view is read-only.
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

            <div className="card mt-6">
              <button
                className="flex w-full items-center justify-between text-left font-semibold text-brand-800"
                onClick={() => setShowStudents((s) => !s)}
              >
                Student-wise Daily View
                <span className="text-sm text-slate-400">{showStudents ? "Hide" : "Show"}</span>
              </button>

              {showStudents && (
                <div className="table-scroll mt-3">
                  <table>
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Default Vehicle</th>
                        <th>Operational Vehicle</th>
                        <th>Booking</th>
                        <th>Attendance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s) => (
                        <tr key={s.studentId}>
                          <td>{s.studentName}</td>
                          <td>{vehicleLabel(s.defaultVehicleId)}</td>
                          <td>{vehicleLabel(s.operationalVehicleId)}</td>
                          <td>
                            <StatusBadge status={s.booked ? "Booked" : "Not Booked"} />
                          </td>
                          <td>
                            <StatusBadge status={s.attendance} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
