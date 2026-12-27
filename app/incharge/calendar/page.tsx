"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";
import { todayKey } from "@/lib/dateUtils";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface CalendarRule {
  ruleId: string;
  ruleType: "weekly_recurring" | "specific_date";
  dayOfWeek?: number;
  targetDate?: string;
  reason: string;
  active: boolean;
}

interface CalendarOverride {
  overrideId: string;
  targetDate: string;
  overrideType: "enable_booking" | "disable_booking";
  reason: string;
  expiresAt?: string;
}

export default function CalendarManagementPage() {
  const { showToast } = useToast();
  const [rules, setRules] = useState<CalendarRule[]>([]);
  const [overrides, setOverrides] = useState<CalendarOverride[]>([]);
  const [draftWeekly, setDraftWeekly] = useState<Set<number>>(new Set());
  const [pendingDeleteRules, setPendingDeleteRules] = useState<Set<string>>(new Set());
  const [pendingDeleteOverrides, setPendingDeleteOverrides] = useState<Set<string>>(new Set());
  const [ruleDate, setRuleDate] = useState(todayKey());
  const [ruleReason, setRuleReason] = useState("");
  const [overrideDate, setOverrideDate] = useState(todayKey());
  const [overrideReason, setOverrideReason] = useState("Special working day");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/calendar");
    if (res.ok) {
      const json = await res.json();
      const loadedRules: CalendarRule[] = json.rules || [];
      setRules(loadedRules);
      setOverrides(json.overrides || []);
      setDraftWeekly(
        new Set(
          loadedRules
            .filter((r) => r.ruleType === "weekly_recurring" && r.active && r.dayOfWeek !== undefined)
            .map((r) => r.dayOfWeek as number)
        )
      );
      setPendingDeleteRules(new Set());
      setPendingDeleteOverrides(new Set());
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const origWeekly = useMemo(
    () =>
      new Set(
        rules
          .filter((r) => r.ruleType === "weekly_recurring" && r.active && r.dayOfWeek !== undefined)
          .map((r) => r.dayOfWeek as number)
      ),
    [rules]
  );

  const weeklyDiffCount = useMemo(() => {
    let diff = 0;
    for (let i = 0; i < 7; i++) {
      if (draftWeekly.has(i) !== origWeekly.has(i)) diff++;
    }
    return diff;
  }, [draftWeekly, origWeekly]);

  const dirtyCount = weeklyDiffCount + pendingDeleteRules.size + pendingDeleteOverrides.size;

  function toggleWeekdayDraft(idx: number) {
    setDraftWeekly((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  function toggleDeleteRule(id: string) {
    setPendingDeleteRules((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleDeleteOverride(targetDate: string) {
    setPendingDeleteOverrides((prev) => {
      const next = new Set(prev);
      if (next.has(targetDate)) next.delete(targetDate);
      else next.add(targetDate);
      return next;
    });
  }

  async function saveAllChanges() {
    setSaving(true);
    // 1. Apply weekly recurring diffs
    for (let i = 0; i < 7; i++) {
      const want = draftWeekly.has(i);
      const had = origWeekly.has(i);
      if (want === had) continue;
      if (want) {
        await fetch("/api/calendar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "rule",
            ruleType: "weekly_recurring",
            dayOfWeek: i,
            reason: `${DAYS[i]} (Weekly Off)`,
          }),
        });
      } else {
        const existing = rules.find((r) => r.ruleType === "weekly_recurring" && r.dayOfWeek === i);
        if (existing) {
          await fetch("/api/calendar", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "rule", id: existing.ruleId }),
          });
        }
      }
    }

    // 2. Delete staged specific rules
    for (const id of Array.from(pendingDeleteRules)) {
      await fetch("/api/calendar", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "rule", id }),
      });
    }

    // 3. Delete staged overrides
    for (const targetDate of Array.from(pendingDeleteOverrides)) {
      await fetch("/api/calendar", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "override", id: targetDate }),
      });
    }

    showToast("Calendar changes saved.", "success");
    await load();
    setSaving(false);
  }

  function discardAll() {
    setDraftWeekly(new Set(origWeekly));
    setPendingDeleteRules(new Set());
    setPendingDeleteOverrides(new Set());
  }

  async function addSpecificHoliday(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "rule",
        ruleType: "specific_date",
        targetDate: ruleDate,
        reason: ruleReason,
      }),
    });
    if (res.ok) {
      showToast("Single-day holiday saved.", "success");
      setRuleReason("");
      load();
    } else {
      showToast("Failed to add holiday.", "error");
    }
  }

  async function addOverride(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "override",
        dates: [overrideDate],
        overrideType: "enable_booking",
        reason: overrideReason,
      }),
    });
    if (res.ok) {
      showToast("Temporary activation override saved.", "success");
      load();
    } else {
      showToast("Failed to add override.", "error");
    }
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
        <div>
          <h1 className="section-title">Calendar Rules & Weekly Overrides</h1>
          <p className="text-xs text-slate-500">
            Toggle recurring off days or mark items for removal — then click <strong>Save Changes</strong> to apply.
          </p>
        </div>

        <div className="card space-y-3">
          <h2 className="text-sm font-bold text-brand-800">Permanent Weekly Recurring Off Days</h2>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((name, idx) => {
              const isOff = draftWeekly.has(idx);
              const changed = isOff !== origWeekly.has(idx);
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleWeekdayDraft(idx)}
                  className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition ${
                    isOff
                      ? "border-brand-500 bg-brand-500 text-white"
                      : "border-stone-300 bg-white text-slate-700 hover:bg-brand-50"
                  } ${changed ? "ring-2 ring-amber-400" : ""}`}
                >
                  {name} {isOff ? "(Off)" : ""}
                </button>
              );
            })}
          </div>
        </div>

        <div className="card space-y-3">
          <div>
            <h2 className="text-sm font-bold text-brand-800">Single-Day Holidays</h2>
            <p className="text-xs text-slate-500">
              Mark a single specific date as a holiday without changing your weekly recurring off days.
            </p>
          </div>
          <form onSubmit={addSpecificHoliday} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="date"
              required
              className="input-field sm:w-48"
              value={ruleDate}
              onChange={(e) => setRuleDate(e.target.value)}
            />
            <input
              type="text"
              required
              className="input-field flex-1"
              placeholder="Holiday reason (e.g. Republic Day)"
              value={ruleReason}
              onChange={(e) => setRuleReason(e.target.value)}
            />
            <button type="submit" className="btn-primary whitespace-nowrap">
              Save Holiday
            </button>
          </form>
          <div className="space-y-1.5">
            {rules
              .filter((r) => r.ruleType === "specific_date")
              .map((r) => {
                const isDel = pendingDeleteRules.has(r.ruleId);
                return (
                  <div
                    key={r.ruleId}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                      isDel ? "border-red-200 bg-red-50 line-through opacity-75" : "border-stone-200 bg-stone-50"
                    }`}
                  >
                    <span>
                      <strong>{r.targetDate}</strong> — {r.reason}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleDeleteRule(r.ruleId)}
                      className="font-semibold text-red-700 hover:underline"
                    >
                      {isDel ? "Undo" : "Remove"}
                    </button>
                  </div>
                );
              })}
          </div>
        </div>

        <div className="card space-y-3 border-accent-200 bg-accent-50/40">
          <h2 className="text-sm font-bold text-brand-800">
            Temporary Activation Override (Auto-Expiring)
          </h2>
          <form onSubmit={addOverride} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="date"
              required
              className="input-field sm:w-48"
              value={overrideDate}
              onChange={(e) => setOverrideDate(e.target.value)}
            />
            <input
              type="text"
              required
              className="input-field flex-1"
              placeholder="Reason (e.g. Special exam bus service)"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
            />
            <button type="submit" className="btn-accent whitespace-nowrap">
              Save Override
            </button>
          </form>
          <div className="space-y-1.5">
            {overrides.map((o) => {
              const isDel = pendingDeleteOverrides.has(o.targetDate);
              return (
                <div
                  key={o.overrideId}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                    isDel ? "border-red-200 bg-red-50 line-through opacity-75" : "border-accent-200 bg-white"
                  }`}
                >
                  <span>
                    <strong>{o.targetDate}</strong> ({o.overrideType}) — {o.reason}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleDeleteOverride(o.targetDate)}
                    className="font-semibold text-red-700 hover:underline"
                  >
                    {isDel ? "Undo" : "Remove"}
                  </button>
                </div>
              );
            })}
          </div>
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
