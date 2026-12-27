"use client";

import { addDays, formatDisplayDate } from "@/lib/dateUtils";

export default function DateNav({
  date,
  onChange,
  minDate,
  maxDate,
}: {
  date: string;
  onChange: (newDate: string) => void;
  minDate?: string;
  maxDate?: string;
}) {
  const atMin = !!minDate && date <= minDate;
  const atMax = !!maxDate && date >= maxDate;

  return (
    <div className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-1.5 shadow-sm sm:w-auto">
      <button
        type="button"
        className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-slate-700 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:opacity-40"
        onClick={() => onChange(addDays(date, -1))}
        disabled={atMin}
        aria-label="Previous day"
      >
        ← Prev
      </button>

      <div className="flex min-w-0 flex-col items-center px-2 sm:flex-row sm:gap-2.5">
        <span className="whitespace-nowrap text-sm font-bold text-brand-800">
          {formatDisplayDate(date)}
        </span>
        <input
          type="date"
          value={date}
          min={minDate}
          max={maxDate}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="h-8 rounded-md border border-stone-300 bg-white px-2 text-xs font-medium text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
      </div>

      <button
        type="button"
        className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-slate-700 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:opacity-40"
        onClick={() => onChange(addDays(date, 1))}
        disabled={atMax}
        aria-label="Next day"
      >
        Next →
      </button>
    </div>
  );
}
