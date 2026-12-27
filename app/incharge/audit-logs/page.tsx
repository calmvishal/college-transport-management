"use client";

import { useCallback, useEffect, useState } from "react";
import NavBar from "@/components/NavBar";
import { useToast } from "@/components/ToastProvider";

interface AuditRow {
  timestamp: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string;
  oldValue: string;
  newValue: string;
}

interface AccountRow {
  userId: string;
  name: string;
  role: string;
  authId: string;
  studentId: string;
  vehicleId: string;
  forcePasswordChange: boolean;
}

export default function AuditLogsAndPasswordsPage() {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [query, setQuery] = useState("");
  const [lastReset, setLastReset] = useState<{ authId: string; tempPassword: string } | null>(null);

  const loadLogs = useCallback(async () => {
    const res = await fetch("/api/audit-logs?limit=100");
    if (res.ok) {
      const json = await res.json();
      setLogs(json.logs || []);
    }
  }, []);

  const loadAccounts = useCallback(async () => {
    const res = await fetch(`/api/passwords?q=${encodeURIComponent(query)}`);
    if (res.ok) {
      const json = await res.json();
      setAccounts(json.accounts || []);
    }
  }, [query]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  async function resetPassword(acct: AccountRow) {
    if (!window.confirm(`Reset password for ${acct.name} (${acct.authId})? A temporary password will be generated.`)) {
      return;
    }
    const res = await fetch("/api/passwords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "admin_reset",
        authId: acct.authId,
        generateTemporary: true,
        forcePasswordChange: true,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) {
      setLastReset({ authId: out.authId, tempPassword: out.temporaryPassword });
      showToast("Temporary password generated.", "success");
      loadLogs();
      loadAccounts();
    } else {
      showToast(out.error || "Reset failed.", "error");
    }
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        {/* Password Reset Panel */}
        <section className="card space-y-3">
          <div>
            <h1 className="section-title">Student & Driver Password Reset</h1>
            <p className="text-xs text-slate-500">
              Search by name, email, student ID, or vehicle ID. Password hashes are never displayed.
            </p>
          </div>
          <input
            type="text"
            className="input-field sm:max-w-sm"
            placeholder="Search name, ID, or email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {lastReset && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              Temporary password for <strong>{lastReset.authId}</strong>:{" "}
              <code className="rounded bg-white px-2 py-0.5 font-bold">{lastReset.tempPassword}</code>{" "}
              (user will be asked to change it on next login).
            </div>
          )}
          <div className="space-y-2">
            {accounts.map((a) => (
              <div
                key={a.userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs"
              >
                <div>
                  <strong className="text-slate-900">{a.name}</strong>{" "}
                  <span className="capitalize text-brand-700">({a.role})</span> · {a.authId}
                  {a.studentId ? ` · ${a.studentId}` : ""}
                  {a.vehicleId ? ` · ${a.vehicleId}` : ""}
                </div>
                <button
                  type="button"
                  onClick={() => resetPassword(a)}
                  className="btn-secondary min-h-[34px] px-3 py-1 text-xs"
                >
                  Reset Password
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Audit Logs */}
        <section className="space-y-3">
          <h2 className="section-title">System Audit Logs</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l, i) => (
                  <tr key={`${l.timestamp}-${i}`}>
                    <td className="whitespace-nowrap text-xs text-slate-500">
                      {new Date(l.timestamp).toLocaleString("en-IN")}
                    </td>
                    <td className="font-medium">{l.actor}</td>
                    <td>
                      <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">
                        {l.action}
                      </span>
                    </td>
                    <td className="text-xs">
                      {l.entity} <span className="text-slate-400">{l.entityId}</span>
                    </td>
                    <td className="text-xs text-slate-600">{l.newValue || l.oldValue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
