import "server-only";
import { getSupabaseAdmin, isSupabaseEnabled } from "./supabaseServer";
import type {
  AttendanceNoteRecord,
  AuditLogRecord,
  CalendarOverrideRecord,
  CalendarRuleRecord,
  CoordinatorAssignmentRecord,
  DriverPermissionRecord,
  ExamPeriodRecord,
  RouteRecord,
  RouteStopRecord,
} from "@/types";
import type { PasswordOverride, StudentMeta } from "./saitmStore";
import * as localStore from "./saitmStore";

/**
 * Unified async SAITM extended store.
 *
 * - On Vercel / when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set:
 *   Reads & writes directly to live Supabase PostgreSQL (persistent across
 *   all serverless instances and cold starts).
 * - When USE_LOCAL_MOCK=true locally: falls back cleanly to localStore.
 */

// Short-lived reference cache ONLY for safe, slowly-changing reference data
// (routes & stop sequences). Invalidated immediately on every write.
// NEVER caches bookings, availability, overrides, permissions, or attendance.
const REF_TTL_MS = 60_000;
let routesCache: { data: RouteRecord[]; expiresAt: number } | null = null;
const stopsCache = new Map<string, { data: RouteStopRecord[]; expiresAt: number }>();

function invalidateRoutesCache() {
  routesCache = null;
  stopsCache.clear();
}

function invalidateStopsCache(routeCode?: string) {
  if (routeCode) stopsCache.delete(routeCode);
  else stopsCache.clear();
}

async function routeIdByCode(routeCode: string): Promise<string | null> {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("routes").select("id").eq("route_code", routeCode).maybeSingle();
  return data?.id || null;
}

async function studentIdByCode(studentCode: string): Promise<string | null> {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("students").select("id").eq("student_code", studentCode).maybeSingle();
  return data?.id || null;
}

async function driverIdByCode(driverCode: string): Promise<string | null> {
  const sb = getSupabaseAdmin();
  const { data } = await sb.from("drivers").select("id").eq("driver_code", driverCode).maybeSingle();
  return data?.id || null;
}

// ============================================================================
// AUDIT LOGS
// ============================================================================
export async function dbAddSaitmAudit(
  actor: string,
  action: string,
  entity: string,
  entityId: string,
  oldValue = "",
  newValue = ""
): Promise<void> {
  if (!isSupabaseEnabled()) {
    localStore.addSaitmAudit(actor, action, entity, entityId, oldValue, newValue);
    return;
  }
  const sb = getSupabaseAdmin();
  await sb.from("audit_logs").insert({
    actor,
    action,
    entity,
    entity_id: entityId,
    old_value: oldValue,
    new_value: newValue,
  });
}

export async function dbListSaitmAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listSaitmAuditLogs(limit);
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []).map((r) => ({
    timestamp: r.created_at,
    actor: r.actor,
    action: r.action,
    entity: r.entity,
    entityId: r.entity_id || "",
    oldValue: r.old_value || "",
    newValue: r.new_value || "",
  }));
}

// ============================================================================
// ROUTES & STOPS
// ============================================================================
export async function dbListRoutes(): Promise<RouteRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listRoutes();
  if (routesCache && Date.now() < routesCache.expiresAt) return routesCache.data;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("routes")
    .select("id, route_code, name, description, status")
    .order("route_code", { ascending: true });
  if (error) throw error;
  const mapped = (data || []).map((r) => ({
    routeId: r.id,
    routeCode: r.route_code,
    name: r.name,
    description: r.description || "",
    status: r.status,
  }));
  routesCache = { data: mapped, expiresAt: Date.now() + REF_TTL_MS };
  return mapped;
}

export async function dbUpsertRoute(input: {
  routeId?: string;
  routeCode: string;
  name: string;
  description?: string;
  status?: "Active" | "Inactive";
}): Promise<RouteRecord> {
  if (!isSupabaseEnabled()) return localStore.upsertRoute(input);
  const sb = getSupabaseAdmin();
  const cleanCode = input.routeCode.trim();
  const cleanName = input.name.trim();

  if (input.routeId) {
    // Update existing route by UUID, keeping stops/students/profiles synced via FK + route_code
    const { data: oldRow } = await sb
      .from("routes")
      .select("route_code")
      .eq("id", input.routeId)
      .maybeSingle();

    const { data, error } = await sb
      .from("routes")
      .update({
        route_code: cleanCode,
        name: cleanName,
        description: input.description ?? "",
        status: input.status ?? "Active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.routeId)
      .select("*")
      .single();
    if (error) throw error;

    if (oldRow?.route_code && oldRow.route_code !== cleanCode) {
      await Promise.all([
        sb.from("profiles").update({ route_code: cleanCode }).eq("route_id", input.routeId),
        sb.from("students").update({ route_code: cleanCode }).eq("route_id", input.routeId),
        sb.from("drivers").update({ route_code: cleanCode }).eq("route_id", input.routeId),
        sb.from("vehicles").update({ route_code: cleanCode }).eq("route_id", input.routeId),
      ]);
    }
    invalidateRoutesCache();
    return {
      routeId: data.id,
      routeCode: data.route_code,
      name: data.name,
      description: data.description || "",
      status: data.status,
    };
  }

  const { data, error } = await sb
    .from("routes")
    .upsert(
      {
        route_code: cleanCode,
        name: cleanName,
        description: input.description || "",
        status: input.status || "Active",
      },
      { onConflict: "route_code" }
    )
    .select("id, route_code, name, description, status")
    .single();
  if (error) throw error;
  invalidateRoutesCache();
  return {
    routeId: data.id,
    routeCode: data.route_code,
    name: data.name,
    description: data.description || "",
    status: data.status,
  };
}

export async function dbDeleteRoute(
  routeId: string
): Promise<{ ok: boolean; deletedCode?: string; removedStops?: number }> {
  if (!isSupabaseEnabled()) return localStore.deleteRoute(routeId);
  const sb = getSupabaseAdmin();
  const { data: rt } = await sb.from("routes").select("id, route_code").eq("id", routeId).maybeSingle();
  if (!rt) return { ok: false };
  const { count: stopCount } = await sb
    .from("route_stops")
    .select("id", { count: "exact", head: true })
    .eq("route_id", routeId);
  const { error } = await sb.from("routes").delete().eq("id", routeId);
  if (error) throw error;
  invalidateRoutesCache();
  return { ok: true, deletedCode: rt.route_code, removedStops: stopCount || 0 };
}

export async function dbListStops(routeCode?: string): Promise<RouteStopRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listStops(routeCode);
  const cacheKey = routeCode || "__ALL__";
  const cached = stopsCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const sb = getSupabaseAdmin();
  let query = sb
    .from("route_stops")
    .select("id, stop_name, sequence_number, expected_pickup_time, status, routes(route_code)")
    .order("sequence_number", { ascending: true });
  if (routeCode) {
    const rtId = await routeIdByCode(routeCode);
    if (!rtId) return [];
    query = query.eq("route_id", rtId);
  }
  const { data, error } = await query;
  if (error) throw error;
  const mapped = (data || []).map((r: any) => ({
    stopId: r.id,
    routeCode: r.routes?.route_code || routeCode || "",
    stopName: r.stop_name,
    sequenceNumber: r.sequence_number,
    expectedPickupTime: r.expected_pickup_time,
    status: r.status,
  }));
  stopsCache.set(cacheKey, { data: mapped, expiresAt: Date.now() + REF_TTL_MS });
  return mapped;
}

export async function dbCreateStop(input: {
  routeCode: string;
  stopName: string;
  expectedPickupTime: string;
  sequenceNumber?: number;
}): Promise<RouteStopRecord> {
  if (!isSupabaseEnabled()) return localStore.createStop(input);
  const sb = getSupabaseAdmin();
  const rtId = await routeIdByCode(input.routeCode);
  if (!rtId) throw new Error(`Route "${input.routeCode}" not found.`);

  let nextSeq = input.sequenceNumber;
  if (!nextSeq || nextSeq <= 0) {
    const { data: existing } = await sb
      .from("route_stops")
      .select("sequence_number")
      .eq("route_id", rtId)
      .order("sequence_number", { ascending: false })
      .limit(1);
    nextSeq = (existing?.[0]?.sequence_number || 0) + 1;
  }

  const { data, error } = await sb
    .from("route_stops")
    .insert({
      route_id: rtId,
      stop_name: input.stopName.trim(),
      sequence_number: nextSeq,
      expected_pickup_time: input.expectedPickupTime.trim(),
      status: "Active",
    })
    .select("*")
    .single();
  if (error) throw error;
  invalidateStopsCache();
  return {
    stopId: data.id,
    routeCode: input.routeCode,
    stopName: data.stop_name,
    sequenceNumber: data.sequence_number,
    expectedPickupTime: data.expected_pickup_time,
    status: data.status,
  };
}

export async function dbUpdateStop(
  stopId: string,
  patch: Partial<Pick<RouteStopRecord, "stopName" | "expectedPickupTime" | "status" | "sequenceNumber">>
): Promise<RouteStopRecord | null> {
  if (!isSupabaseEnabled()) return localStore.updateStop(stopId, patch);
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.stopName !== undefined) dbPatch.stop_name = patch.stopName.trim();
  if (patch.expectedPickupTime !== undefined) dbPatch.expected_pickup_time = patch.expectedPickupTime.trim();
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.sequenceNumber !== undefined) dbPatch.sequence_number = patch.sequenceNumber;

  const { data, error } = await sb
    .from("route_stops")
    .update(dbPatch)
    .eq("id", stopId)
    .select("*, routes(route_code)")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  invalidateStopsCache();
  return {
    stopId: data.id,
    routeCode: (data as any).routes?.route_code || "",
    stopName: data.stop_name,
    sequenceNumber: data.sequence_number,
    expectedPickupTime: data.expected_pickup_time,
    status: data.status,
  };
}

export async function dbReorderStops(
  routeCode: string,
  orderedStopIds: string[]
): Promise<RouteStopRecord[]> {
  if (!isSupabaseEnabled()) return localStore.reorderStops(routeCode, orderedStopIds);
  const sb = getSupabaseAdmin();
  const rtId = await routeIdByCode(routeCode);
  if (!rtId) return [];
  const { error } = await sb.rpc("reorder_route_stops", {
    p_route_id: rtId,
    p_ordered_stop_ids: orderedStopIds,
  });
  if (error) {
    // Fallback sequential update if RPC isn't available
    for (let i = 0; i < orderedStopIds.length; i++) {
      await sb
        .from("route_stops")
        .update({ sequence_number: i + 1, updated_at: new Date().toISOString() })
        .eq("id", orderedStopIds[i])
        .eq("route_id", rtId);
    }
  }
  invalidateStopsCache();
  return dbListStops(routeCode);
}

export async function dbCountStudentsAssignedToStop(stopId: string): Promise<number> {
  if (!isSupabaseEnabled()) return localStore.countStudentsAssignedToStop(stopId);
  const sb = getSupabaseAdmin();
  const { count } = await sb
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("pickup_stop_id", stopId);
  return count || 0;
}

export async function dbDeleteStop(
  stopId: string,
  reassignToStopId?: string | null
): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.deleteStop(stopId, reassignToStopId);
  const sb = getSupabaseAdmin();
  const { data: stop } = await sb
    .from("route_stops")
    .select("id, route_id")
    .eq("id", stopId)
    .maybeSingle();
  if (!stop) return false;

  await sb
    .from("students")
    .update({ pickup_stop_id: reassignToStopId || null })
    .eq("pickup_stop_id", stopId);

  const { error } = await sb.from("route_stops").delete().eq("id", stopId);
  if (error) throw error;

  // Compact remaining sequence numbers
  const { data: remaining } = await sb
    .from("route_stops")
    .select("id")
    .eq("route_id", stop.route_id)
    .order("sequence_number", { ascending: true });
  for (let i = 0; i < (remaining || []).length; i++) {
    await sb.from("route_stops").update({ sequence_number: i + 1 }).eq("id", remaining![i].id);
  }
  invalidateStopsCache();
  return true;
}

// ============================================================================
// STUDENT META (pickup_stop_id + is_regular_hosteler)
// ============================================================================
export async function dbGetStudentMeta(studentCode: string): Promise<StudentMeta> {
  if (!isSupabaseEnabled()) return localStore.getStudentMeta(studentCode);
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("students")
    .select("pickup_stop_id, is_regular_hosteler")
    .eq("student_code", studentCode)
    .maybeSingle();
  return {
    pickupStopId: data?.pickup_stop_id || undefined,
    isRegularHosteler: Boolean(data?.is_regular_hosteler),
  };
}

export async function dbGetAllStudentMeta(): Promise<Record<string, StudentMeta>> {
  if (!isSupabaseEnabled()) return localStore.getAllStudentMeta();
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("students")
    .select("student_code, pickup_stop_id, is_regular_hosteler");
  const out: Record<string, StudentMeta> = {};
  for (const r of data || []) {
    out[r.student_code] = {
      pickupStopId: r.pickup_stop_id || undefined,
      isRegularHosteler: Boolean(r.is_regular_hosteler),
    };
  }
  return out;
}

export async function dbSetStudentMeta(
  studentCode: string,
  patch: Partial<StudentMeta>
): Promise<void> {
  if (!isSupabaseEnabled()) {
    localStore.setStudentMeta(studentCode, patch);
    return;
  }
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.pickupStopId !== undefined) dbPatch.pickup_stop_id = patch.pickupStopId || null;
  if (patch.isRegularHosteler !== undefined) dbPatch.is_regular_hosteler = patch.isRegularHosteler;
  await sb.from("students").update(dbPatch).eq("student_code", studentCode);
}

// ============================================================================
// PASSWORD OVERRIDES (stored directly on profiles in Supabase)
// ============================================================================
export async function dbGetPasswordOverride(authId: string): Promise<PasswordOverride | null> {
  if (!isSupabaseEnabled()) return localStore.getPasswordOverride(authId);
  // In Supabase, profiles.password_hash & profiles.force_password_change are authoritative
  return null;
}

export async function dbSetPasswordOverride(
  authId: string,
  passwordHash: string,
  forcePasswordChange: boolean
): Promise<void> {
  if (!isSupabaseEnabled()) {
    localStore.setPasswordOverride(authId, passwordHash, forcePasswordChange);
    return;
  }
  const sb = getSupabaseAdmin();
  const { error } = await sb
    .from("profiles")
    .update({
      password_hash: passwordHash,
      force_password_change: forcePasswordChange,
      updated_at: new Date().toISOString(),
    })
    .ilike("auth_id", authId);
  if (error) throw error;
}

// ============================================================================
// COORDINATORS
// ============================================================================
export async function dbListCoordinators(routeCode?: string): Promise<CoordinatorAssignmentRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listCoordinators(routeCode);
  const sb = getSupabaseAdmin();
  let q = sb
    .from("coordinator_assignments")
    .select("*, students(student_code), routes(route_code)");
  if (routeCode) {
    const rtId = await routeIdByCode(routeCode);
    if (!rtId) return [];
    q = q.eq("route_id", rtId);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map((r: any) => ({
    assignmentId: r.id,
    studentId: r.students?.student_code || "",
    route: r.routes?.route_code || "",
    assignedBy: r.assigned_by || "",
    assignedAt: r.assigned_at,
    status: r.status,
  }));
}

export async function dbGetCoordinatorRoutesForStudent(studentCode: string): Promise<string[]> {
  if (!isSupabaseEnabled()) return localStore.getCoordinatorRoutesForStudent(studentCode);
  if (!studentCode) return [];
  const stuId = await studentIdByCode(studentCode);
  if (!stuId) return [];
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("coordinator_assignments")
    .select("routes(route_code)")
    .eq("student_id", stuId)
    .eq("status", "Active");
  return (data || [])
    .map((r: any) => r.routes?.route_code)
    .filter((r): r is NonNullable<typeof r> => r !== null);
}

export async function dbAssignCoordinator(
  studentCode: string,
  routeCode: string,
  assignedBy: string
): Promise<CoordinatorAssignmentRecord> {
  if (!isSupabaseEnabled()) return localStore.assignCoordinator(studentCode, routeCode, assignedBy);
  const [stuId, rtId] = await Promise.all([studentIdByCode(studentCode), routeIdByCode(routeCode)]);
  if (!stuId || !rtId) throw new Error("Student or route not found.");
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("coordinator_assignments")
    .upsert(
      {
        student_id: stuId,
        route_id: rtId,
        assigned_by: assignedBy,
        assigned_at: new Date().toISOString(),
        status: "Active",
      },
      { onConflict: "student_id,route_id" }
    )
    .select("*")
    .single();
  if (error) throw error;
  return {
    assignmentId: data.id,
    studentId: studentCode,
    route: routeCode,
    assignedBy: data.assigned_by,
    assignedAt: data.assigned_at,
    status: data.status,
  };
}

export async function dbRevokeCoordinator(assignmentId: string): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.revokeCoordinator(assignmentId);
  const sb = getSupabaseAdmin();
  const { error, count } = await sb
    .from("coordinator_assignments")
    .update({ status: "Inactive" }, { count: "exact" })
    .eq("id", assignmentId);
  if (error) throw error;
  return (count || 0) > 0;
}

// ============================================================================
// DRIVER ATTENDANCE PERMISSIONS
// ============================================================================
export async function dbListDriverPermissions(routeCode?: string): Promise<DriverPermissionRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listDriverPermissions(routeCode);
  const sb = getSupabaseAdmin();
  let q = sb
    .from("driver_attendance_permissions")
    .select("*, drivers(driver_code), routes(route_code)")
    .order("granted_at", { ascending: false });
  if (routeCode) {
    const rtId = await routeIdByCode(routeCode);
    if (!rtId) return [];
    q = q.eq("route_id", rtId);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map((r: any) => ({
    permissionId: r.id,
    driverId: r.drivers?.driver_code || "",
    route: r.routes?.route_code || "",
    permissionType: r.permission_type,
    singleDate: r.single_date || undefined,
    allowedDates: r.allowed_dates || [],
    active: Boolean(r.active),
    grantedBy: r.granted_by || "",
    grantedAt: r.granted_at,
    revokedBy: r.revoked_by || undefined,
    revokedAt: r.revoked_at || undefined,
    notes: r.notes || "",
  }));
}

export async function dbGrantDriverPermission(input: {
  driverId: string;
  route: string;
  permissionType: DriverPermissionRecord["permissionType"];
  singleDate?: string;
  allowedDates?: string[];
  grantedBy: string;
  notes?: string;
}): Promise<DriverPermissionRecord> {
  if (!isSupabaseEnabled()) return localStore.grantDriverPermission(input);
  const [drvId, rtId] = await Promise.all([driverIdByCode(input.driverId), routeIdByCode(input.route)]);
  if (!drvId || !rtId) throw new Error("Driver or route not found.");
  const sb = getSupabaseAdmin();
  const allowed = input.allowedDates || (input.singleDate ? [input.singleDate] : []);
  const { data, error } = await sb
    .from("driver_attendance_permissions")
    .insert({
      driver_id: drvId,
      route_id: rtId,
      permission_type: input.permissionType,
      single_date: input.singleDate || null,
      allowed_dates: allowed,
      active: true,
      granted_by: input.grantedBy,
      notes: input.notes || "",
    })
    .select("*")
    .single();
  if (error) throw error;
  return {
    permissionId: data.id,
    driverId: input.driverId,
    route: input.route,
    permissionType: data.permission_type,
    singleDate: data.single_date || undefined,
    allowedDates: data.allowed_dates || [],
    active: Boolean(data.active),
    grantedBy: data.granted_by,
    grantedAt: data.granted_at,
    notes: data.notes || "",
  };
}

export async function dbRevokeDriverPermission(
  permissionId: string,
  revokedBy: string
): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.revokeDriverPermission(permissionId, revokedBy);
  const sb = getSupabaseAdmin();
  const { error, count } = await sb
    .from("driver_attendance_permissions")
    .update({ active: false, revoked_by: revokedBy, revoked_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", permissionId);
  if (error) throw error;
  return (count || 0) > 0;
}

// ============================================================================
// CALENDAR RULES & OVERRIDES
// ============================================================================
export async function dbListCalendarRules(): Promise<CalendarRuleRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listCalendarRules();
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("calendar_rules").select("*");
  if (error) throw error;
  return (data || []).map((r) => ({
    ruleId: r.id,
    ruleType: r.rule_type,
    dayOfWeek: r.day_of_week ?? undefined,
    targetDate: r.target_date ?? undefined,
    reason: r.reason,
    active: Boolean(r.active),
    createdBy: r.created_by || "",
    createdAt: r.created_at,
  }));
}

export async function dbAddCalendarRule(input: {
  ruleType: "weekly_recurring" | "specific_date";
  dayOfWeek?: number;
  targetDate?: string;
  reason: string;
  createdBy: string;
}): Promise<CalendarRuleRecord> {
  if (!isSupabaseEnabled()) return localStore.addCalendarRule(input);
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("calendar_rules")
    .insert({
      rule_type: input.ruleType,
      day_of_week: input.dayOfWeek ?? null,
      target_date: input.targetDate ?? null,
      reason: input.reason,
      active: true,
      created_by: input.createdBy,
    })
    .select("*")
    .single();
  if (error) throw error;
  return {
    ruleId: data.id,
    ruleType: data.rule_type,
    dayOfWeek: data.day_of_week ?? undefined,
    targetDate: data.target_date ?? undefined,
    reason: data.reason,
    active: Boolean(data.active),
    createdBy: data.created_by || "",
    createdAt: data.created_at,
  };
}

export async function dbToggleCalendarRule(ruleId: string, active: boolean): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.toggleCalendarRule(ruleId, active);
  const sb = getSupabaseAdmin();
  const { count } = await sb
    .from("calendar_rules")
    .update({ active }, { count: "exact" })
    .eq("id", ruleId);
  return (count || 0) > 0;
}

export async function dbDeleteCalendarRule(ruleId: string): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.deleteCalendarRule(ruleId);
  const sb = getSupabaseAdmin();
  const { count } = await sb.from("calendar_rules").delete({ count: "exact" }).eq("id", ruleId);
  return (count || 0) > 0;
}

export async function dbListCalendarOverrides(): Promise<CalendarOverrideRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listCalendarOverrides();
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("calendar_overrides")
    .select("*")
    .order("target_date", { ascending: true });
  if (error) throw error;
  return (data || []).map((r) => ({
    overrideId: r.id,
    targetDate: r.target_date,
    overrideType: r.override_type,
    reason: r.reason || "",
    weekStart: r.week_start || undefined,
    expiresAt: r.expires_at || undefined,
    createdBy: r.created_by || "",
    createdAt: r.created_at,
  }));
}

export async function dbUpsertCalendarOverride(input: {
  targetDate: string;
  overrideType: "enable_booking" | "disable_booking";
  reason: string;
  weekStart?: string;
  expiresAt?: string;
  createdBy: string;
}): Promise<CalendarOverrideRecord> {
  if (!isSupabaseEnabled()) return localStore.upsertCalendarOverride(input);
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("calendar_overrides")
    .upsert(
      {
        target_date: input.targetDate,
        override_type: input.overrideType,
        reason: input.reason,
        week_start: input.weekStart || null,
        expires_at: input.expiresAt || null,
        created_by: input.createdBy,
      },
      { onConflict: "target_date" }
    )
    .select("*")
    .single();
  if (error) throw error;
  return {
    overrideId: data.id,
    targetDate: data.target_date,
    overrideType: data.override_type,
    reason: data.reason || "",
    weekStart: data.week_start || undefined,
    expiresAt: data.expires_at || undefined,
    createdBy: data.created_by || "",
    createdAt: data.created_at,
  };
}

export async function dbDeleteCalendarOverride(targetDate: string): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.deleteCalendarOverride(targetDate);
  const sb = getSupabaseAdmin();
  const { count } = await sb
    .from("calendar_overrides")
    .delete({ count: "exact" })
    .eq("target_date", targetDate);
  return (count || 0) > 0;
}

// ============================================================================
// EXAM PERIODS & BOOKINGS
// ============================================================================
export async function dbListExamPeriods(): Promise<ExamPeriodRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listExamPeriods();
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("exam_periods")
    .select("*")
    .order("start_date", { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({
    examPeriodId: r.id,
    name: r.name,
    startDate: r.start_date,
    endDate: r.end_date,
    active: Boolean(r.active),
    description: r.description || "",
    createdBy: r.created_by || "",
    createdAt: r.created_at,
  }));
}

export async function dbCreateExamPeriod(input: {
  name: string;
  startDate: string;
  endDate: string;
  description?: string;
  active?: boolean;
  createdBy: string;
}): Promise<ExamPeriodRecord> {
  if (!isSupabaseEnabled()) return localStore.createExamPeriod(input);
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("exam_periods")
    .insert({
      name: input.name.trim(),
      start_date: input.startDate,
      end_date: input.endDate,
      description: input.description || "",
      active: input.active ?? true,
      created_by: input.createdBy,
    })
    .select("*")
    .single();
  if (error) throw error;
  return {
    examPeriodId: data.id,
    name: data.name,
    startDate: data.start_date,
    endDate: data.end_date,
    active: Boolean(data.active),
    description: data.description || "",
    createdBy: data.created_by || "",
    createdAt: data.created_at,
  };
}

export async function dbUpdateExamPeriod(
  examPeriodId: string,
  patch: Partial<Pick<ExamPeriodRecord, "name" | "startDate" | "endDate" | "description" | "active">>
): Promise<ExamPeriodRecord | null> {
  if (!isSupabaseEnabled()) return localStore.updateExamPeriod(examPeriodId, patch);
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) dbPatch.name = patch.name;
  if (patch.startDate !== undefined) dbPatch.start_date = patch.startDate;
  if (patch.endDate !== undefined) dbPatch.end_date = patch.endDate;
  if (patch.description !== undefined) dbPatch.description = patch.description;
  if (patch.active !== undefined) dbPatch.active = patch.active;

  const { data, error } = await sb
    .from("exam_periods")
    .update(dbPatch)
    .eq("id", examPeriodId)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    examPeriodId: data.id,
    name: data.name,
    startDate: data.start_date,
    endDate: data.end_date,
    active: Boolean(data.active),
    description: data.description || "",
    createdBy: data.created_by || "",
    createdAt: data.created_at,
  };
}

export async function dbDeleteExamPeriod(examPeriodId: string): Promise<boolean> {
  if (!isSupabaseEnabled()) return localStore.deleteExamPeriod(examPeriodId);
  const sb = getSupabaseAdmin();
  const { error, count } = await sb
    .from("exam_periods")
    .delete({ count: "exact" })
    .eq("id", examPeriodId);
  if (error) throw error;
  return (count || 0) > 0;
}

export async function dbRecordExamPeriodBooking(
  examPeriodId: string,
  studentCode: string,
  travelDate: string,
  bookingCode: string
): Promise<void> {
  if (!isSupabaseEnabled()) {
    localStore.recordExamPeriodBooking(examPeriodId, studentCode, travelDate, bookingCode);
    return;
  }
  const sb = getSupabaseAdmin();
  const stuId = await studentIdByCode(studentCode);
  const { data: bk } = await sb.from("bookings").select("id").eq("booking_code", bookingCode).maybeSingle();
  if (!stuId || !bk?.id) return;
  await sb.from("exam_period_bookings").upsert(
    {
      exam_period_id: examPeriodId,
      booking_id: bk.id,
      student_id: stuId,
      travel_date: travelDate,
    },
    { onConflict: "exam_period_id,student_id,travel_date" }
  );
}

export async function dbListExamPeriodBookings(examPeriodId?: string) {
  if (!isSupabaseEnabled()) return localStore.listExamPeriodBookings(examPeriodId);
  const sb = getSupabaseAdmin();
  let q = sb.from("exam_period_bookings").select("exam_period_id, travel_date, students(student_code)");
  if (examPeriodId) q = q.eq("exam_period_id", examPeriodId);
  const { data } = await q;
  return (data || []).map((r: any) => ({
    examPeriodId: r.exam_period_id,
    studentId: r.students?.student_code || "",
    travelDate: r.travel_date,
    bookingId: "",
  }));
}

// ============================================================================
// ATTENDANCE NOTES (Single-day hosteler / special notes)
// ============================================================================
export async function dbListAttendanceNotesForDate(
  date: string,
  routeCode?: string
): Promise<AttendanceNoteRecord[]> {
  if (!isSupabaseEnabled()) return localStore.listAttendanceNotesForDate(date, routeCode);
  const sb = getSupabaseAdmin();
  let q = sb
    .from("attendance_notes")
    .select("*, students(student_code), routes(route_code)")
    .eq("note_date", date);
  if (routeCode) {
    const rtId = await routeIdByCode(routeCode);
    if (!rtId) return [];
    q = q.eq("route_id", rtId);
  }
  const { data } = await q;
  return (data || []).map((r: any) => ({
    date: r.note_date,
    studentId: r.students?.student_code || "",
    route: r.routes?.route_code || routeCode || "",
    noteType: r.note_type,
    noteText: r.note_text,
    createdBy: r.created_by || "",
    updatedAt: r.updated_at,
  }));
}

export async function dbUpsertAttendanceNote(note: AttendanceNoteRecord): Promise<void> {
  if (!isSupabaseEnabled()) {
    localStore.upsertAttendanceNote(note);
    return;
  }
  const [stuId, rtId] = await Promise.all([studentIdByCode(note.studentId), routeIdByCode(note.route)]);
  if (!stuId) return;
  const sb = getSupabaseAdmin();
  await sb.from("attendance_notes").upsert(
    {
      note_date: note.date,
      student_id: stuId,
      route_id: rtId,
      note_type: note.noteType,
      note_text: note.noteText,
      created_by: note.createdBy,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "note_date,student_id" }
  );
}

export async function dbBulkRecordExamPeriodBookings(
  examPeriodId: string,
  studentCode: string,
  bookings: { id: string; travelDate: string; bookingId: string }[]
): Promise<void> {
  if (bookings.length === 0) return;
  if (!isSupabaseEnabled()) {
    for (const b of bookings) {
      localStore.recordExamPeriodBooking(examPeriodId, studentCode, b.travelDate, b.bookingId);
    }
    return;
  }
  const stuId = await studentIdByCode(studentCode);
  if (!stuId) return;
  const sb = getSupabaseAdmin();
  await sb.from("exam_period_bookings").upsert(
    bookings.map((b) => ({
      exam_period_id: examPeriodId,
      booking_id: b.id,
      student_id: stuId,
      travel_date: b.travelDate,
    })),
    { onConflict: "exam_period_id,student_id,travel_date" }
  );
}

export async function dbBulkUpsertAttendanceNotes(
  date: string,
  routeCode: string,
  notes: AttendanceNoteRecord[]
): Promise<void> {
  if (notes.length === 0) return;
  if (!isSupabaseEnabled()) {
    for (const n of notes) localStore.upsertAttendanceNote(n);
    return;
  }
  const sb = getSupabaseAdmin();
  const rtId = await routeIdByCode(routeCode);
  const codes = Array.from(new Set(notes.map((n) => n.studentId)));
  const { data: stuRows } = await sb.from("students").select("id, student_code").in("student_code", codes);
  const stuMap = new Map((stuRows || []).map((s) => [s.student_code, s.id]));
  const rows = notes
    .map((n) => {
      const stuId = stuMap.get(n.studentId);
      if (!stuId) return null;
      return {
        note_date: date,
        student_id: stuId,
        route_id: rtId,
        note_type: n.noteType,
        note_text: n.noteText,
        created_by: n.createdBy,
        updated_at: new Date().toISOString(),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (rows.length > 0) {
    await sb.from("attendance_notes").upsert(rows, { onConflict: "note_date,student_id" });
  }
}

export async function dbBulkDeleteAttendanceNotes(date: string, studentCodes: string[]): Promise<void> {
  if (studentCodes.length === 0) return;
  if (!isSupabaseEnabled()) {
    for (const code of studentCodes) localStore.deleteAttendanceNote(date, code);
    return;
  }
  const sb = getSupabaseAdmin();
  const { data: stuRows } = await sb.from("students").select("id").in("student_code", studentCodes);
  const ids = (stuRows || []).map((s) => s.id);
  if (ids.length > 0) {
    await sb.from("attendance_notes").delete().eq("note_date", date).in("student_id", ids);
  }
}

export async function dbDeleteAttendanceNote(date: string, studentCode: string): Promise<void> {
  if (!isSupabaseEnabled()) {
    localStore.deleteAttendanceNote(date, studentCode);
    return;
  }
  const stuId = await studentIdByCode(studentCode);
  if (!stuId) return;
  const sb = getSupabaseAdmin();
  await sb.from("attendance_notes").delete().eq("note_date", date).eq("student_id", stuId);
}
