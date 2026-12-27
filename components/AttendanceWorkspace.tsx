"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import DateNav from "@/components/DateNav";
import { useToast } from "@/components/ToastProvider";
import { todayKey } from "@/lib/dateUtils";

interface NoteEntry {
  noteType: "single_day_hosteler" | "special_pickup" | "temp_route_change" | "other";
  noteText: string;
}

interface RosterRow {
  studentId: string;
  studentName: string;
  defaultVehicleId: string;
  operationalVehicleId: string | null;
  attendance: string;
  pickupStopId?: string;
  pickupStopName?: string;
  stopSequence?: number;
  expectedPickupTime?: string;
  isRegularHosteler?: boolean;
  note?: NoteEntry | null;
}

interface UnbookedStudent {
  studentId: string;
  name: string;
  defaultVehicleId: string;
}

interface SharedPayload {
  date: string;
  routeCode: string;
  routeName: string;
  canEdit: boolean;
  roleLabel: string;
  permissionReason: string;
  roster: RosterRow[];
  summary: {
    totalBooked: number;
    present: number;
    absent: number;
    pending: number;
    hostelers: number;
    notesCount: number;
  };
  unbookedStudents: UnbookedStudent[];
}

export default function AttendanceWorkspace({
  title,
  routeCode,
}: {
  title: string;
  routeCode?: string;
}) {
  const { showToast } = useToast();
  const [date, setDate] = useState(todayKey());
  const [data, setData] = useState<SharedPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [marks, setMarks] = useState<Record<string, "Present" | "Absent - Student">>({});
  const [notes, setNotes] = useState<Record<string, NoteEntry>>({});
  const [openNoteFor, setOpenNoteFor] = useState<string | null>(null);
  const [manualStudentId, setManualStudentId] = useState("");
  const [whatsappPreview, setWhatsappPreview] = useState<{ text: string; url: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ date });
    if (routeCode) qs.set("routeCode", routeCode);
    const res = await fetch(`/api/attendance/shared?${qs.toString()}`);
    if (res.ok) {
      const json: SharedPayload = await res.json();
      setData(json);
      const nextMarks: Record<string, "Present" | "Absent - Student"> = {};
      const nextNotes: Record<string, NoteEntry> = {};
      json.roster.forEach((r) => {
        nextMarks[r.studentId] = r.attendance === "Absent - Student" ? "Absent - Student" : "Present";
        if (r.note) {
          nextNotes[r.studentId] = { noteType: r.note.noteType, noteText: r.note.noteText };
        }
      });
      setMarks(nextMarks);
      setNotes(nextNotes);
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || "Unable to load attendance.", "error");
      setData(null);
    }
    setLoading(false);
  }, [date, routeCode, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  // Group strictly in server-provided stop sequence order
  const groupedByStop = useMemo(() => {
    if (!data) return [];
    const groups: {
      key: string;
      stopSequence: number;
      stopName: string;
      time: string;
      students: RosterRow[];
    }[] = [];
    const indexMap = new Map<string, number>();

    for (const row of data.roster) {
      const seq = row.stopSequence ?? 9999;
      const stopName = row.pickupStopName || "Unassigned Stop";
      const key = `${seq}-${stopName}`;
      if (!indexMap.has(key)) {
        indexMap.set(key, groups.length);
        groups.push({
          key,
          stopSequence: seq,
          stopName,
          time: row.expectedPickupTime || "",
          students: [],
        });
      }
      groups[indexMap.get(key)!].students.push(row);
    }
    return groups;
  }, [data]);

  async function saveAttendance(openWhatsApp = false, addStudentId?: string) {
    if (!data) return;
    setSaving(true);
    const payload = {
      date: data.date,
      routeCode: data.routeCode,
      marks: data.roster.map((r) => ({
        studentId: r.studentId,
        status: marks[r.studentId] || "Present",
      })),
      notes: Object.entries(notes).map(([studentId, n]) => ({
        studentId,
        noteType: n.noteType,
        noteText: n.noteText,
      })),
      manualAddStudentIds: addStudentId ? [addStudentId] : [],
    };

    const res = await fetch("/api/attendance/shared", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(out.error || "Failed to save attendance.", "error");
      setSaving(false);
      return;
    }

    showToast("Attendance saved.", "success");
    await load();

    if (openWhatsApp) {
      const wRes = await fetch(
        `/api/attendance/whatsapp?date=${data.date}&routeCode=${encodeURIComponent(data.routeCode)}`
      );
      if (wRes.ok) {
        const w = await wRes.json();
        setWhatsappPreview({ text: w.text, url: w.whatsappUrl });
        if (typeof navigator !== "undefined" && navigator.share) {
          navigator.share({ text: w.text }).catch(() => {
            // User cancelled or unsupported — modal preview stays open
          });
        }
      }
    }
    setSaving(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="section-title">{title}</h1>
          {data && (
            <p className="text-xs text-slate-500">
              {data.routeName} · Ordered by pickup stop sequence
            </p>
          )}
        </div>
        <DateNav date={date} onChange={setDate} />
      </div>

      {data && !data.canEdit && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Read-only mode:</strong> {data.permissionReason}
        </div>
      )}

      {loading || !data ? (
        <div className="card animate-pulse py-10 text-center text-sm text-slate-400">
          Loading stop-wise attendance…
        </div>
      ) : (
        <>
          {/* Summary cards — clearly distinguishes total booked vs present */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="card py-3 text-center">
              <div className="text-[11px] font-medium uppercase text-slate-500">Booked</div>
              <div className="mt-0.5 text-xl font-bold text-slate-900">{data.summary.totalBooked}</div>
            </div>
            <div className="card py-3 text-center">
              <div className="text-[11px] font-medium uppercase text-emerald-700">Present</div>
              <div className="mt-0.5 text-xl font-bold text-emerald-700">{data.summary.present}</div>
            </div>
            <div className="card py-3 text-center">
              <div className="text-[11px] font-medium uppercase text-red-700">Absent</div>
              <div className="mt-0.5 text-xl font-bold text-red-700">{data.summary.absent}</div>
            </div>
            <div className="card py-3 text-center">
              <div className="text-[11px] font-medium uppercase text-amber-700">Pending</div>
              <div className="mt-0.5 text-xl font-bold text-amber-700">{data.summary.pending}</div>
            </div>
            <div className="card py-3 text-center">
              <div className="text-[11px] font-medium uppercase text-brand-700">Hostelers</div>
              <div className="mt-0.5 text-xl font-bold text-brand-700">{data.summary.hostelers}</div>
            </div>
            <div className="card py-3 text-center">
              <div className="text-[11px] font-medium uppercase text-slate-500">Day Notes</div>
              <div className="mt-0.5 text-xl font-bold text-slate-700">{data.summary.notesCount}</div>
            </div>
          </div>

          {/* Manual Add eligible student */}
          {data.canEdit && data.unbookedStudents.length > 0 && (
            <div className="card flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-xs font-medium text-slate-600">Add unbooked student manually:</span>
              <select
                className="input-field sm:max-w-xs"
                value={manualStudentId}
                onChange={(e) => setManualStudentId(e.target.value)}
              >
                <option value="">Select student…</option>
                {data.unbookedStudents.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.name} ({s.studentId})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary"
                disabled={!manualStudentId || saving}
                onClick={async () => {
                  const id = manualStudentId;
                  setManualStudentId("");
                  await saveAttendance(false, id);
                }}
              >
                + Add to Today
              </button>
            </div>
          )}

          {/* Stop-wise attendance groups */}
          {groupedByStop.length === 0 ? (
            <div className="card py-8 text-center text-sm text-slate-500">
              No students booked for {data.date}.
            </div>
          ) : (
            <div className="space-y-3">
              {groupedByStop.map((group) => (
                <div key={group.key} className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
                  <div className="flex items-center justify-between border-b border-brand-100 bg-brand-50 px-4 py-2.5">
                    <div className="text-xs font-bold uppercase tracking-wide text-brand-800">
                      {group.stopSequence < 9999 ? `Stop ${group.stopSequence} — ` : ""}
                      {group.stopName}
                    </div>
                    {group.time && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                        {group.time}
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-stone-100">
                    {group.students.map((row) => {
                      const isPresent = (marks[row.studentId] || "Present") === "Present";
                      const note = notes[row.studentId];
                      const showHosteler = row.isRegularHosteler || note?.noteType === "single_day_hosteler";
                      const notSent = row.attendance === "Absent - Vehicle Not Sent";

                      return (
                        <div key={row.studentId} className="p-3 sm:px-4">
                          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-slate-900">
                                  {row.studentName}
                                </span>
                                {showHosteler && (
                                  <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] font-semibold text-accent-700">
                                    Hosteler
                                  </span>
                                )}
                                {note?.noteText && (
                                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-medium text-brand-700">
                                    Note: {note.noteText}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.studentId} · Bus: {row.operationalVehicleId || row.defaultVehicleId}
                                {notSent && " · Vehicle Not Sent"}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {data.canEdit && !notSent ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMarks((m) => ({ ...m, [row.studentId]: "Present" }))
                                    }
                                    className={`min-h-[40px] flex-1 rounded-lg px-4 text-xs font-semibold transition sm:flex-none ${
                                      isPresent
                                        ? "bg-emerald-600 text-white"
                                        : "border border-stone-300 bg-white text-slate-600 hover:bg-emerald-50"
                                    }`}
                                  >
                                    Present
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMarks((m) => ({ ...m, [row.studentId]: "Absent - Student" }))
                                    }
                                    className={`min-h-[40px] flex-1 rounded-lg px-4 text-xs font-semibold transition sm:flex-none ${
                                      !isPresent
                                        ? "bg-red-600 text-white"
                                        : "border border-stone-300 bg-white text-slate-600 hover:bg-red-50"
                                    }`}
                                  >
                                    Absent
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenNoteFor((prev) =>
                                        prev === row.studentId ? null : row.studentId
                                      )
                                    }
                                    className="min-h-[40px] rounded-lg border border-stone-300 px-2.5 text-xs font-medium text-slate-600 hover:bg-brand-50"
                                  >
                                    Note
                                  </button>
                                </>
                              ) : (
                                <span
                                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                                    row.attendance === "Present"
                                      ? "bg-emerald-50 text-emerald-700"
                                      : row.attendance === "Pending"
                                      ? "bg-amber-50 text-amber-700"
                                      : "bg-red-50 text-red-700"
                                  }`}
                                >
                                  {row.attendance}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Single-day note editor (does not modify permanent profile) */}
                          {openNoteFor === row.studentId && data.canEdit && (
                            <div className="mt-2.5 flex flex-col gap-2 rounded-lg border border-brand-100 bg-brand-50/50 p-2.5 sm:flex-row">
                              <select
                                className="input-field sm:w-48"
                                value={note?.noteType || "single_day_hosteler"}
                                onChange={(e) =>
                                  setNotes((prev) => ({
                                    ...prev,
                                    [row.studentId]: {
                                      noteType: e.target.value as NoteEntry["noteType"],
                                      noteText: prev[row.studentId]?.noteText || "Hosteler today",
                                    },
                                  }))
                                }
                              >
                                <option value="single_day_hosteler">Single-day Hosteler</option>
                                <option value="special_pickup">Special Pickup</option>
                                <option value="temp_route_change">Temp Route Change</option>
                                <option value="other">Other</option>
                              </select>
                              <input
                                type="text"
                                className="input-field flex-1"
                                placeholder="e.g. Hosteler today"
                                value={note?.noteText || ""}
                                onChange={(e) =>
                                  setNotes((prev) => ({
                                    ...prev,
                                    [row.studentId]: {
                                      noteType: prev[row.studentId]?.noteType || "single_day_hosteler",
                                      noteText: e.target.value,
                                    },
                                  }))
                                }
                              />
                              <button
                                type="button"
                                className="btn-secondary text-xs"
                                onClick={() => setOpenNoteFor(null)}
                              >
                                Done
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Action bar */}
          {data.canEdit && data.roster.length > 0 && (
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                className="btn-secondary flex-1 sm:flex-none"
                disabled={saving}
                onClick={() => saveAttendance(false)}
              >
                {saving ? "Saving…" : "Save Attendance"}
              </button>
              <button
                type="button"
                className="btn-primary flex-1 sm:flex-none"
                disabled={saving}
                onClick={() => saveAttendance(true)}
              >
                {saving ? "Saving…" : "Save Attendance & Share on WhatsApp"}
              </button>
            </div>
          )}

          {/* WhatsApp persisted-data share modal */}
          {whatsappPreview && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
                <h2 className="text-base font-bold text-brand-800">
                  WhatsApp Attendance Message
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Generated from saved records. Copy or open WhatsApp to send manually to your group.
                </p>
                <pre className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-slate-800">
                  {whatsappPreview.text}
                </pre>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-secondary flex-1"
                    onClick={() => {
                      navigator.clipboard?.writeText(whatsappPreview.text);
                      showToast("Message copied to clipboard.", "success");
                    }}
                  >
                    Copy Text
                  </button>
                  <a
                    href={whatsappPreview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary flex-1"
                  >
                    Open WhatsApp
                  </a>
                  <button
                    type="button"
                    className="w-full rounded-lg py-2 text-xs font-medium text-slate-500 hover:bg-stone-100"
                    onClick={() => setWhatsappPreview(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
