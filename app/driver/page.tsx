"use client";

import { useEffect, useState } from "react";
import NavBar from "@/components/NavBar";
import AttendanceWorkspace from "@/components/AttendanceWorkspace";
import { todayKey } from "@/lib/dateUtils";

interface StopInfo {
  stopId: string;
  stopName: string;
  sequenceNumber: number;
  expectedPickupTime: string;
}

export default function DriverPage() {
  const [stops, setStops] = useState<StopInfo[]>([]);
  const [routeName, setRouteName] = useState("");
  const [permission, setPermission] = useState<{ allowed: boolean; reason: string } | null>(null);

  useEffect(() => {
    fetch(`/api/attendance?date=${todayKey()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setStops(d.stops || []);
        setRouteName(d.routeName || "");
        setPermission(d.permission || null);
      })
      .catch(() => {});
  }, []);

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        {/* Route Stop Sequence & Timings */}
        <div className="card border-l-4 border-l-brand-500">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-brand-700">
                Assigned Route Stop Sequence
              </div>
              <h2 className="text-base font-bold text-slate-900">{routeName || "Your Route"}</h2>
            </div>
            {permission && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  permission.allowed
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-800"
                }`}
              >
                {permission.allowed ? "Marking Authorized" : "View Only"}
              </span>
            )}
          </div>
          {stops.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {stops.map((s) => (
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

        {/* Shared Stop-Ordered Attendance Workspace */}
        <AttendanceWorkspace title="Driver Attendance" />
      </main>
    </div>
  );
}
