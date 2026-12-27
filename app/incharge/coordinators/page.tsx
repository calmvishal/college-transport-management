"use client";

import { useCallback, useEffect, useState } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";

interface CoordinatorRow {
  assignmentId: string;
  studentId: string;
  studentName: string;
  classCourse: string;
  route: string;
  assignedBy: string;
  status: string;
}

interface StudentOpt {
  studentId: string;
  name: string;
  classCourse: string;
}

export default function CoordinatorsPage() {
  const { showToast } = useToast();
  const [coordinators, setCoordinators] = useState<CoordinatorRow[]>([]);
  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [pendingRevokes, setPendingRevokes] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/coordinators");
    if (res.ok) {
      const json = await res.json();
      setCoordinators(json.coordinators || []);
      setStudents(json.students || []);
      setPendingRevokes(new Set());
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggleRevoke(assignmentId: string) {
    setPendingRevokes((prev) => {
      const next = new Set(prev);
      if (next.has(assignmentId)) next.delete(assignmentId);
      else next.add(assignmentId);
      return next;
    });
  }

  async function saveChanges() {
    setSaving(true);
    for (const assignmentId of Array.from(pendingRevokes)) {
      await fetch("/api/coordinators", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId }),
      });
    }
    showToast("Coordinator changes saved.", "success");
    await load();
    setSaving(false);
  }

  async function assign() {
    if (!selectedId) return;
    const res = await fetch("/api/coordinators", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId: selectedId }),
    });
    if (res.ok) {
      showToast("Coordinator assigned.", "success");
      setSelectedId("");
      load();
    } else {
      showToast("Failed to assign coordinator.", "error");
    }
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        <div>
          <h1 className="section-title">Student Coordinators</h1>
          <p className="text-xs text-slate-500">
            Coordinators retain student booking access and gain route-scoped attendance + WhatsApp permissions. Any revocation requires clicking <strong>Save Changes</strong>.
          </p>
        </div>

        <div className="card flex flex-col gap-2.5 sm:flex-row">
          <select
            className="input-field flex-1"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">Select a student to assign as coordinator…</option>
            {students.map((s) => (
              <option key={s.studentId} value={s.studentId}>
                {s.name} — {s.classCourse} ({s.studentId})
              </option>
            ))}
          </select>
          <button type="button" onClick={assign} disabled={!selectedId} className="btn-primary">
            Save Coordinator
          </button>
        </div>

        <div className="space-y-2">
          {coordinators.map((c) => {
            const isRevoking = pendingRevokes.has(c.assignmentId);
            return (
              <div
                key={c.assignmentId}
                className={`card flex items-center justify-between gap-3 ${
                  isRevoking ? "border-red-200 bg-red-50 opacity-80" : ""
                }`}
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {c.studentName}{" "}
                    <span
                      className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        c.status === "Active" && !isRevoking
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {isRevoking ? "Pending Revoke" : c.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {c.classCourse} · {c.route} · Assigned by {c.assignedBy}
                  </div>
                </div>
                {c.status === "Active" && (
                  <button
                    type="button"
                    onClick={() => toggleRevoke(c.assignmentId)}
                    className="btn-secondary border-red-200 text-xs text-red-700 hover:bg-red-50"
                  >
                    {isRevoking ? "Undo" : "Revoke"}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <SaveChangesBar
          dirtyCount={pendingRevokes.size}
          saving={saving}
          onSave={saveChanges}
          onDiscard={() => setPendingRevokes(new Set())}
        />
      </main>
    </div>
  );
}
