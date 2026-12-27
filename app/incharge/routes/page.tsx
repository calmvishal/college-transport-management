"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import NavBar from "@/components/NavBar";
import SaveChangesBar from "@/components/SaveChangesBar";
import { useToast } from "@/components/ToastProvider";

interface StopItem {
  stopId: string;
  routeCode: string;
  stopName: string;
  sequenceNumber: number;
  expectedPickupTime: string;
  assignedStudentCount?: number;
}

interface RouteItem {
  routeId: string;
  routeCode: string;
  name: string;
  description: string;
  status: string;
  stops: StopItem[];
}

export default function RoutesAndStopsPage() {
  const { showToast } = useToast();
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>("");
  const [routeCodeDraft, setRouteCodeDraft] = useState("");
  const [routeNameDraft, setRouteNameDraft] = useState("");
  const [pendingDeleteRoute, setPendingDeleteRoute] = useState(false);

  const [originalStops, setOriginalStops] = useState<StopItem[]>([]);
  const [draftStops, setDraftStops] = useState<StopItem[]>([]);
  const [pendingDeleteStops, setPendingDeleteStops] = useState<Set<string>>(new Set());

  const [stopName, setStopName] = useState("");
  const [pickupTime, setPickupTime] = useState("07:30 AM");
  const [newRouteCode, setNewRouteCode] = useState("");
  const [newRouteName, setNewRouteName] = useState("");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (preferredRouteId?: string) => {
    const res = await fetch("/api/routes");
    if (res.ok) {
      const data = await res.json();
      const loadedRoutes: RouteItem[] = data.routes || [];
      setRoutes(loadedRoutes);
      const targetId = preferredRouteId || selectedRouteId;
      const active =
        loadedRoutes.find((r) => r.routeId === targetId) || loadedRoutes[0] || null;
      if (active) {
        setSelectedRouteId(active.routeId);
        setRouteCodeDraft(active.routeCode);
        setRouteNameDraft(active.name);
        setOriginalStops(active.stops || []);
        setDraftStops((active.stops || []).map((s) => ({ ...s })));
      } else {
        setSelectedRouteId("");
        setRouteCodeDraft("");
        setRouteNameDraft("");
        setOriginalStops([]);
        setDraftStops([]);
      }
      setPendingDeleteRoute(false);
      setPendingDeleteStops(new Set());
    }
  }, [selectedRouteId]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchRoute(routeId: string) {
    const active = routes.find((r) => r.routeId === routeId);
    if (!active) return;
    setSelectedRouteId(active.routeId);
    setRouteCodeDraft(active.routeCode);
    setRouteNameDraft(active.name);
    setOriginalStops(active.stops || []);
    setDraftStops((active.stops || []).map((s) => ({ ...s })));
    setPendingDeleteRoute(false);
    setPendingDeleteStops(new Set());
  }

  const currentRoute = routes.find((r) => r.routeId === selectedRouteId);

  const routeEdited = Boolean(
    currentRoute &&
      !pendingDeleteRoute &&
      (routeCodeDraft.trim() !== currentRoute.routeCode || routeNameDraft.trim() !== currentRoute.name)
  );

  const orderChanged = useMemo(() => {
    const origOrder = originalStops.map((s) => s.stopId).join(",");
    const draftOrder = draftStops.map((s) => s.stopId).join(",");
    return origOrder !== draftOrder;
  }, [originalStops, draftStops]);

  const editedStopsCount = useMemo(() => {
    const origMap = new Map(originalStops.map((s) => [s.stopId, s]));
    let count = 0;
    for (const s of draftStops) {
      if (pendingDeleteStops.has(s.stopId)) continue;
      const o = origMap.get(s.stopId);
      if (o && (o.stopName !== s.stopName || o.expectedPickupTime !== s.expectedPickupTime)) {
        count++;
      }
    }
    return count;
  }, [originalStops, draftStops, pendingDeleteStops]);

  const dirtyCount =
    (pendingDeleteRoute ? 1 : 0) +
    (routeEdited ? 1 : 0) +
    (orderChanged && !pendingDeleteRoute ? 1 : 0) +
    (pendingDeleteRoute ? 0 : editedStopsCount + pendingDeleteStops.size);

  function moveStop(from: number, to: number) {
    if (to < 0 || to >= draftStops.length || from === to) return;
    const copy = [...draftStops];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    setDraftStops(copy.map((s, idx) => ({ ...s, sequenceNumber: idx + 1 })));
  }

  function updateStopDraft(stopId: string, patch: Partial<Pick<StopItem, "stopName" | "expectedPickupTime">>) {
    setDraftStops((prev) =>
      prev.map((s) => (s.stopId === stopId ? { ...s, ...patch } : s))
    );
  }

  function togglePendingDeleteStop(stopId: string) {
    setPendingDeleteStops((prev) => {
      const next = new Set(prev);
      if (next.has(stopId)) next.delete(stopId);
      else next.add(stopId);
      return next;
    });
  }

  async function saveAllChanges() {
    if (!currentRoute) return;

    if (pendingDeleteRoute) {
      if (
        !window.confirm(
          `Delete route "${currentRoute.name} (${currentRoute.routeCode})" and all of its stops? Students assigned to those stops will be unassigned.`
        )
      ) {
        return;
      }
      setSaving(true);
      const res = await fetch("/api/routes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routeId: currentRoute.routeId }),
      });
      if (res.ok) {
        showToast("Route deleted.", "success");
        await load("");
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Failed to delete route.", "error");
      }
      setSaving(false);
      return;
    }

    if (pendingDeleteStops.size > 0) {
      const names = draftStops
        .filter((s) => pendingDeleteStops.has(s.stopId))
        .map((s) => s.stopName)
        .join(", ");
      if (
        !window.confirm(
          `Save changes and delete stop(s): ${names}? Any students assigned to deleted stops will be unassigned.`
        )
      ) {
        return;
      }
    }

    setSaving(true);
    let errMsg: string | null = null;
    let effectiveRouteCode = currentRoute.routeCode;

    // 1. Save Route name/number edit first
    if (routeEdited) {
      if (!routeCodeDraft.trim() || !routeNameDraft.trim()) {
        showToast("Route number and name cannot be empty.", "error");
        setSaving(false);
        return;
      }
      const res = await fetch("/api/routes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routeId: currentRoute.routeId,
          routeCode: routeCodeDraft.trim(),
          name: routeNameDraft.trim(),
        }),
      });
      if (res.ok) {
        effectiveRouteCode = routeCodeDraft.trim();
      } else {
        errMsg = (await res.json().catch(() => ({}))).error || "Failed to update route.";
      }
    }

    // 2. Stop field edits
    const origMap = new Map(originalStops.map((s) => [s.stopId, s]));
    for (const s of draftStops) {
      if (pendingDeleteStops.has(s.stopId)) continue;
      const o = origMap.get(s.stopId);
      if (!o || (o.stopName === s.stopName && o.expectedPickupTime === s.expectedPickupTime)) {
        continue;
      }
      const res = await fetch("/api/stops", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stopId: s.stopId,
          stopName: s.stopName,
          expectedPickupTime: s.expectedPickupTime,
        }),
      });
      if (!res.ok) errMsg = (await res.json().catch(() => ({}))).error || "Failed to update stop.";
    }

    // 3. Stop deletions
    for (const stopId of Array.from(pendingDeleteStops)) {
      const res = await fetch("/api/stops", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stopId, reassignToStopId: null }),
      });
      if (!res.ok) errMsg = (await res.json().catch(() => ({}))).error || "Failed to delete stop.";
    }

    // 4. Stop reorder
    const remainingIds = draftStops
      .filter((s) => !pendingDeleteStops.has(s.stopId))
      .map((s) => s.stopId);
    if (orderChanged && remainingIds.length > 0) {
      const res = await fetch("/api/stops/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routeCode: effectiveRouteCode, orderedStopIds: remainingIds }),
      });
      if (!res.ok) errMsg = "Failed to save stop order.";
    }

    if (errMsg) showToast(errMsg, "error");
    else showToast("Route & stop changes saved.", "success");
    await load(currentRoute.routeId);
    setSaving(false);
  }

  function discardAll() {
    if (currentRoute) {
      setRouteCodeDraft(currentRoute.routeCode);
      setRouteNameDraft(currentRoute.name);
    }
    setPendingDeleteRoute(false);
    setDraftStops(originalStops.map((s) => ({ ...s })));
    setPendingDeleteStops(new Set());
  }

  async function addRoute(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ routeCode: newRouteCode.trim(), name: newRouteName.trim() }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast("Route added.", "success");
      setNewRouteCode("");
      setNewRouteName("");
      await load(out.route?.routeId);
    } else {
      showToast(out.error || "Failed to save route.", "error");
    }
  }

  async function addStop(e: React.FormEvent) {
    e.preventDefault();
    if (!currentRoute) return;
    const res = await fetch("/api/stops", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routeCode: currentRoute.routeCode,
        stopName,
        expectedPickupTime: pickupTime,
      }),
    });
    if (res.ok) {
      showToast("Stop added.", "success");
      setStopName("");
      await load(currentRoute.routeId);
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || "Failed to add stop.", "error");
    }
  }

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="section-title">Routes & Stop Sequence</h1>
            <p className="text-xs text-slate-500">
              Edit route name/number, reorder stops, or delete routes/stops — then click <strong>Save Changes</strong> to apply.
            </p>
          </div>
          {dirtyCount > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={saveAllChanges}
              className="btn-primary text-xs"
            >
              {saving ? "Saving…" : `Save Changes (${dirtyCount})`}
            </button>
          )}
        </div>

        {/* Select & Add Route */}
        <div className="card grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              Select Route
            </label>
            <select
              className="input-field"
              value={selectedRouteId}
              onChange={(e) => switchRoute(e.target.value)}
            >
              {routes.map((r) => (
                <option key={r.routeId} value={r.routeId}>
                  {r.name} ({r.routeCode})
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={addRoute} className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                Add New Route
              </label>
              <div className="flex gap-2">
                <input
                  required
                  className="input-field"
                  placeholder="Route # (e.g. Route 16)"
                  value={newRouteCode}
                  onChange={(e) => setNewRouteCode(e.target.value)}
                />
                <input
                  required
                  className="input-field"
                  placeholder="Route Name"
                  value={newRouteName}
                  onChange={(e) => setNewRouteName(e.target.value)}
                />
              </div>
            </div>
            <button type="submit" className="btn-secondary whitespace-nowrap">
              + Add Route
            </button>
          </form>
        </div>

        {/* Edit / Delete Selected Route Name & Number */}
        {currentRoute && (
          <div
            className={`card flex flex-col gap-3 sm:flex-row sm:items-end ${
              pendingDeleteRoute
                ? "border-red-300 bg-red-50/60"
                : routeEdited
                ? "border-amber-300 bg-amber-50/50"
                : ""
            }`}
          >
            <div className="sm:w-52">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Route Number / Code
              </label>
              <input
                type="text"
                disabled={pendingDeleteRoute}
                className="input-field"
                value={routeCodeDraft}
                onChange={(e) => setRouteCodeDraft(e.target.value)}
              />
            </div>
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Route Display Name
              </label>
              <input
                type="text"
                disabled={pendingDeleteRoute}
                className="input-field"
                value={routeNameDraft}
                onChange={(e) => setRouteNameDraft(e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={() => setPendingDeleteRoute((v) => !v)}
              className={`min-h-[42px] whitespace-nowrap rounded-lg border px-4 text-xs font-semibold ${
                pendingDeleteRoute
                  ? "border-stone-300 bg-white text-slate-700 hover:bg-stone-50"
                  : "border-red-200 bg-white text-red-700 hover:bg-red-50"
              }`}
            >
              {pendingDeleteRoute ? "Undo Route Delete" : "Delete Route"}
            </button>
          </div>
        )}

        {/* Add Stop */}
        {currentRoute && !pendingDeleteRoute && (
          <form onSubmit={addStop} className="card flex flex-col gap-2.5 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Stop Name</label>
              <input
                required
                className="input-field"
                placeholder="e.g. Hero Chowk"
                value={stopName}
                onChange={(e) => setStopName(e.target.value)}
              />
            </div>
            <div className="sm:w-44">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Expected Pickup Time
              </label>
              <input
                required
                className="input-field"
                placeholder="07:35 AM"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary whitespace-nowrap">
              + Add Stop
            </button>
          </form>
        )}

        {/* Ordered Stop List */}
        {currentRoute && (
          <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
            <div className="flex items-center justify-between bg-brand-50 px-4 py-2.5">
              <span className="text-xs font-bold uppercase tracking-wide text-brand-800">
                {routeNameDraft || currentRoute.name} ({routeCodeDraft || currentRoute.routeCode}) —{" "}
                {draftStops.length} Stop(s)
              </span>
              {orderChanged && !pendingDeleteRoute && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  Order changed (unsaved)
                </span>
              )}
            </div>
            <div className="divide-y divide-stone-100">
              {draftStops.map((stop, idx) => {
                const isDel = pendingDeleteRoute || pendingDeleteStops.has(stop.stopId);
                const orig = originalStops.find((o) => o.stopId === stop.stopId);
                const isEdited =
                  !isDel &&
                  orig &&
                  (orig.stopName !== stop.stopName || orig.expectedPickupTime !== stop.expectedPickupTime);

                return (
                  <div
                    key={stop.stopId}
                    draggable={!isDel}
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null) moveStop(dragIdx, idx);
                      setDragIdx(null);
                    }}
                    className={`flex flex-wrap items-center justify-between gap-2 p-3 sm:px-4 ${
                      isDel ? "bg-red-50/70 opacity-75" : isEdited ? "bg-amber-50/50" : "hover:bg-brand-50/30"
                    }`}
                  >
                    <div className="flex flex-1 flex-wrap items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">
                        {stop.sequenceNumber}
                      </span>
                      <input
                        type="text"
                        disabled={isDel}
                        className={`rounded border border-stone-300 px-2 py-1 text-sm font-medium ${
                          isDel ? "line-through" : ""
                        }`}
                        value={stop.stopName}
                        onChange={(e) => updateStopDraft(stop.stopId, { stopName: e.target.value })}
                      />
                      <input
                        type="text"
                        disabled={isDel}
                        className="w-28 rounded border border-stone-300 px-2 py-1 text-xs font-semibold text-brand-700"
                        value={stop.expectedPickupTime}
                        onChange={(e) =>
                          updateStopDraft(stop.stopId, { expectedPickupTime: e.target.value })
                        }
                      />
                      {isDel && (
                        <span className="text-[10px] font-semibold text-red-700">Pending delete</span>
                      )}
                    </div>

                    {!pendingDeleteRoute && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={idx === 0 || isDel}
                          onClick={() => moveStop(idx, idx - 1)}
                          className="min-h-[36px] rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-brand-50 disabled:opacity-40"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftStops.length - 1 || isDel}
                          onClick={() => moveStop(idx, idx + 1)}
                          className="min-h-[36px] rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-brand-50 disabled:opacity-40"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePendingDeleteStop(stop.stopId)}
                          className="min-h-[36px] rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          {isDel ? "Undo" : "Delete"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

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
