"use client";

import { useCallback, useEffect, useState } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";

interface HostelerRow {
  studentId: string;
  name: string;
  classCourse: string;
  pickupStopName: string;
  isRegularHosteler: boolean;
  status: string;
}

export default function HostelersPage() {
  const { showToast } = useToast();
  const [students, setStudents] = useState<HostelerRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/hostelers");
    if (res.ok) {
      const json = await res.json();
      setStudents(json.students || []);
      setDrafts({});
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggleDraft(row: HostelerRow) {
    const current = drafts[row.studentId] ?? row.isRegularHosteler;
    const nextVal = !current;
    setDrafts((prev) => {
      const next = { ...prev };
      if (nextVal === row.isRegularHosteler) delete next[row.studentId];
      else next[row.studentId] = nextVal;
      return next;
    });
  }

  async function saveChanges() {
    setSaving(true);
    let okCount = 0;
    for (const [studentId, isRegularHosteler] of Object.entries(drafts)) {
      const res = await fetch("/api/hostelers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, isRegularHosteler }),
      });
      if (res.ok) okCount++;
    }
    showToast(`Saved ${okCount} hosteler change(s).`, "success");
    await load();
    setSaving(false);
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
        <div>
          <h1 className="section-title">Regular Hosteler Management</h1>
          <p className="text-xs text-slate-500">
            Toggle hosteler flags below and click <strong>Save Changes</strong> to apply. Regular hosteler status shows an indicator in attendance and WhatsApp summaries.
          </p>
        </div>

        <div className="space-y-2">
          {students.map((s) => {
            const curVal = drafts[s.studentId] ?? s.isRegularHosteler;
            const isDirty = drafts[s.studentId] !== undefined;
            return (
              <div
                key={s.studentId}
                className={`card flex items-center justify-between gap-3 ${
                  isDirty ? "border-amber-300 bg-amber-50/50" : ""
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{s.name}</span>
                    {curVal && (
                      <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] font-semibold text-accent-700">
                        Regular Hosteler
                      </span>
                    )}
                    {isDirty && (
                      <span className="text-[10px] font-semibold text-amber-800">Unsaved</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    {s.studentId} · {s.classCourse} · Stop: {s.pickupStopName}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleDraft(s)}
                  className={curVal ? "btn-secondary text-xs" : "btn-accent text-xs"}
                >
                  {curVal ? "Remove Flag" : "Mark Hosteler"}
                </button>
              </div>
            );
          })}
        </div>

        <SaveChangesBar
          dirtyCount={Object.keys(drafts).length}
          saving={saving}
          onSave={saveChanges}
          onDiscard={() => setDrafts({})}
        />
      </main>
    </div>
  );
}
