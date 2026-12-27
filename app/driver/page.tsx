"use client";

import { useCallback, useState } from "react";
import NavBar from "@/components/NavBar";
import AttendanceWorkspace, { type AttendanceMeta } from "@/components/AttendanceWorkspace";

/** Driver page — loads stops, route info, permission status, and roster in
 * ONE single API request via AttendanceWorkspace onMeta (eliminated the
 * previous duplicate /api/attendance fetch on mount). */
export default function DriverPage() {
  const [meta, setMeta] = useState<AttendanceMeta | null>(null);

  const handleMeta = useCallback((m: AttendanceMeta) => {
    setMeta(m);
  }, []);

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        <div className="card border-l-4 border-l-brand-500">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-brand-700">
                Assigned Route Stop Sequence
              </div>
              <h2 className="text-base font-bold text-slate-900">
                {meta?.routeName || "Your Route"}
              </h2>
            </div>
            {meta && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  meta.canEdit ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
                }`}
              >
                {meta.canEdit ? "Marking Authorized" : "View Only"}
              </span>
            )}
          </div>
          {meta && meta.stops.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {meta.stops.map((s) => (
                <div
                  key={s.stopId}
                  className="rounded-lg border border-brand-100 bg-brand-50 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-bold text-brand-700">{s.sequenceNumber}.</span>{" "}
                  <span className="font-medium text-slate-800">{s.stopName}</span>{" "}
                  <span className="text-slate-500">({s.expectedPickupTime})</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <AttendanceWorkspace title="Driver Attendance" onMeta={handleMeta} />
      </main>
    </div>
  );
}
