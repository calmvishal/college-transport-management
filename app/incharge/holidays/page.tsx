"use client";

import { useEffect, useState, useCallback } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";
import { formatDisplayDate, todayKey } from "@/lib/dateUtils";

interface Holiday {
  date: string;
  reason: string;
  markedBy: string;
  markedAt: string;
}

export default function HolidaysPage() {
  const { showToast } = useToast();
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/non-working-days");
    if (res.ok) {
      const data = await res.json();
      setHolidays(
        (data.nonWorkingDays as Holiday[]).slice().sort((a, b) => a.date.localeCompare(b.date))
      );
      setPendingDeletes(new Set());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggleDelete(d: string) {
    setPendingDeletes((prev) => {
      const next = new Set(prev);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  }

  async function saveChanges() {
    setSaving(true);
    for (const d of Array.from(pendingDeletes)) {
      await fetch("/api/non-working-days", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: d }),
      });
    }
    showToast("Holiday changes saved.", "success");
    await load();
    setSaving(false);
  }

  async function addHoliday(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/non-working-days", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, reason }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast("Marked as a non-working day.", "success");
      setDate("");
      setReason("");
      load();
    } else {
      showToast(data.error || "Failed to mark this date.", "error");
    }
    setSaving(false);
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-2xl px-4 py-6">
        <h1 className="section-title">Non-Working Days</h1>
        <p className="text-xs text-slate-500">
          Mark college holidays below, or mark existing dates for removal and click <strong>Save Changes</strong> to apply.
        </p>

        <form onSubmit={addHoliday} className="card mt-5 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <input
            type="date"
            required
            min={todayKey()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="input-field"
          />
          <input
            required
            placeholder="Reason (e.g. Diwali, College Anniversary)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="input-field"
          />
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? "Saving…" : "Save"}
          </button>
        </form>

        <div className="table-scroll mt-4">
          {loading ? (
            <div className="p-4 text-slate-400">Loading…</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reason</th>
                  <th>Marked By</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {holidays.map((h) => {
                  const isDel = pendingDeletes.has(h.date);
                  return (
                    <tr key={h.date} className={isDel ? "bg-red-50 line-through opacity-75" : ""}>
                      <td className="font-medium">{formatDisplayDate(h.date)}</td>
                      <td>{h.reason}</td>
                      <td>{h.markedBy}</td>
                      <td>
                        <button
                          type="button"
                          className="text-xs font-semibold text-red-600 underline"
                          onClick={() => toggleDelete(h.date)}
                        >
                          {isDel ? "Undo" : "Remove"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {holidays.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center text-slate-400">
                      No non-working days marked yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <SaveChangesBar
          dirtyCount={pendingDeletes.size}
          saving={saving}
          onSave={saveChanges}
          onDiscard={() => setPendingDeletes(new Set())}
        />
      </main>
    </div>
  );
}
