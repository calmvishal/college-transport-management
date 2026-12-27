"use client";

import { useCallback, useEffect, useState } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";
import { todayKey, addDays } from "@/lib/dateUtils";

interface ExamPeriod {
  examPeriodId: string;
  name: string;
  startDate: string;
  endDate: string;
  description: string;
  active: boolean;
  bookingCount?: number;
}

export default function ExamPeriodsPage() {
  const { showToast } = useToast();
  const [periods, setPeriods] = useState<ExamPeriod[]>([]);
  const [draftActive, setDraftActive] = useState<Record<string, boolean>>({});
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(todayKey());
  const [endDate, setEndDate] = useState(addDays(todayKey(), 10));
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/exam-periods");
    if (res.ok) {
      const json = await res.json();
      setPeriods(json.examPeriods || []);
      setDraftActive({});
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggleActiveDraft(p: ExamPeriod) {
    const cur = draftActive[p.examPeriodId] ?? p.active;
    const nextVal = !cur;
    setDraftActive((prev) => {
      const next = { ...prev };
      if (nextVal === p.active) delete next[p.examPeriodId];
      else next[p.examPeriodId] = nextVal;
      return next;
    });
  }

  async function saveChanges() {
    setSaving(true);
    for (const [examPeriodId, active] of Object.entries(draftActive)) {
      await fetch("/api/exam-periods", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examPeriodId, active }),
      });
    }
    showToast("Exam period changes saved.", "success");
    await load();
    setSaving(false);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/exam-periods", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, startDate, endDate, description, active: true }),
    });
    if (res.ok) {
      showToast("Exam period created.", "success");
      setName("");
      setDescription("");
      load();
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || "Failed to create exam period.", "error");
    }
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        <div>
          <h1 className="section-title">Examination Period Multi-Day Booking</h1>
          <p className="text-xs text-slate-500">
            Outside an active exam period, normal student booking stays strictly next-day-only. Toggle status below and click <strong>Save Changes</strong> to apply.
          </p>
        </div>

        <form onSubmit={create} className="card space-y-3">
          <h2 className="text-sm font-bold text-brand-800">Create Exam Period</h2>
          <input
            required
            className="input-field"
            placeholder="e.g. January 2027 Examinations"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-600">Start Date</label>
              <input
                type="date"
                required
                className="input-field"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600">End Date</label>
              <input
                type="date"
                required
                className="input-field"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
          <input
            className="input-field"
            placeholder="Optional description / instructions"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <button type="submit" className="btn-primary">
            Save New Exam Period
          </button>
        </form>

        <div className="space-y-2.5">
          {periods.length === 0 ? (
            <div className="card text-center text-sm text-slate-500">
              No exam periods configured yet.
            </div>
          ) : (
            periods.map((p) => {
              const curActive = draftActive[p.examPeriodId] ?? p.active;
              const isDirty = draftActive[p.examPeriodId] !== undefined;
              return (
                <div
                  key={p.examPeriodId}
                  className={`card flex flex-wrap items-center justify-between gap-3 ${
                    isDirty ? "border-amber-300 bg-amber-50/50" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{p.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          curActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-600"
                        }`}
                      >
                        {curActive ? "Active" : "Inactive"}
                      </span>
                      {isDirty && (
                        <span className="text-[10px] font-semibold text-amber-800">Unsaved</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600">
                      {p.startDate} to {p.endDate} · Exam Bookings: {p.bookingCount || 0}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleActiveDraft(p)}
                    className="btn-secondary text-xs"
                  >
                    {curActive ? "Deactivate" : "Activate"}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <SaveChangesBar
          dirtyCount={Object.keys(draftActive).length}
          saving={saving}
          onSave={saveChanges}
          onDiscard={() => setDraftActive({})}
        />
      </main>
    </div>
  );
}
