"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ToastProvider";

interface ExamDay {
  date: string;
  available: boolean;
  reason: string;
  alreadyBooked: boolean;
}

interface ExamPeriod {
  examPeriodId: string;
  name: string;
  startDate: string;
  endDate: string;
  description: string;
  calendar: ExamDay[];
}

export default function ExamBookingCalendar({ onBooked }: { onBooked: () => void }) {
  const { showToast } = useToast();
  const [periods, setPeriods] = useState<ExamPeriod[]>([]);
  const [selected, setSelected] = useState<Record<string, Set<string>>>({});
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ date: string; success: boolean; message: string }[] | null>(null);

  async function load() {
    const res = await fetch("/api/exam-periods");
    if (res.ok) {
      const data = await res.json();
      setPeriods(data.examPeriods || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (periods.length === 0) return null;

  function toggleDate(periodId: string, date: string) {
    setSelected((prev) => {
      const next = new Set(prev[periodId] || []);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return { ...prev, [periodId]: next };
    });
  }

  function selectAllEligible(period: ExamPeriod) {
    const eligible = period.calendar.filter((d) => d.available && !d.alreadyBooked).map((d) => d.date);
    setSelected((prev) => ({ ...prev, [period.examPeriodId]: new Set(eligible) }));
  }

  function clearSelection(periodId: string) {
    setSelected((prev) => ({ ...prev, [periodId]: new Set() }));
  }

  async function confirmBatch(periodId: string) {
    const dates = Array.from(selected[periodId] || []);
    if (dates.length === 0) return;
    setSubmitting(periodId);
    setFeedback(null);

    const res = await fetch("/api/booking/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ examPeriodId: periodId, dates }),
    });
    const out = await res.json().catch(() => ({}));
    if (out.results) setFeedback(out.results);
    if (res.ok && out.bookedCount > 0) {
      showToast(`Booked ${out.bookedCount} exam date(s).`, "success");
      clearSelection(periodId);
      await load();
      onBooked();
    } else {
      showToast(out.error || "Could not book selected dates.", "error");
    }
    setSubmitting(null);
  }

  return (
    <div className="space-y-4">
      {periods.map((period) => {
        const picked = selected[period.examPeriodId] || new Set<string>();
        return (
          <div key={period.examPeriodId} className="card border-brand-200 bg-brand-50/40">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="inline-block rounded-full bg-brand-500 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  Exam Period Active
                </div>
                <h2 className="mt-1.5 text-base font-bold text-brand-800">{period.name}</h2>
                <p className="text-xs text-slate-600">
                  {period.startDate} to {period.endDate}
                  {period.description ? ` · ${period.description}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary px-3 py-1 text-xs"
                  onClick={() => selectAllEligible(period)}
                >
                  Select All Eligible
                </button>
                <button
                  type="button"
                  className="btn-secondary px-3 py-1 text-xs"
                  onClick={() => clearSelection(period.examPeriodId)}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {period.calendar.map((d) => {
                const disabled = !d.available || d.alreadyBooked;
                const isPicked = picked.has(d.date);
                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleDate(period.examPeriodId, d.date)}
                    title={d.alreadyBooked ? "Already booked" : d.reason || "Available"}
                    className={`min-h-[48px] rounded-lg border p-2 text-center text-xs transition ${
                      d.alreadyBooked
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : !d.available
                        ? "border-stone-200 bg-stone-100 text-stone-400 line-through"
                        : isPicked
                        ? "border-brand-600 bg-brand-500 font-semibold text-white"
                        : "border-stone-300 bg-white text-slate-700 hover:border-brand-400 hover:bg-brand-50"
                    }`}
                  >
                    <div>{d.date.slice(5)}</div>
                    <div className="text-[10px] opacity-80">
                      {d.alreadyBooked ? "Booked" : !d.available ? "Off" : isPicked ? "Selected" : "Tap"}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={picked.size === 0 || submitting === period.examPeriodId}
              onClick={() => confirmBatch(period.examPeriodId)}
              className="btn-primary mt-4 w-full"
            >
              {submitting === period.examPeriodId
                ? "Confirming…"
                : `Confirm ${picked.size} Selected Exam Date(s)`}
            </button>

            {feedback && (
              <div className="mt-3 space-y-1 rounded-lg border border-stone-200 bg-white p-2.5 text-xs">
                {feedback.map((f) => (
                  <div
                    key={f.date}
                    className={f.success ? "text-emerald-700" : "text-red-600"}
                  >
                    <strong>{f.date}:</strong> {f.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
