import "server-only";
import fs from "fs";
import path from "path";
import { v4 as uuid } from "uuid";
import type {
  AttendanceNoteRecord,
  AuditLogRecord,
  CalendarOverrideRecord,
  CalendarRuleRecord,
  CoordinatorAssignmentRecord,
  DriverPermissionRecord,
  ExamPeriodRecord,
  NotificationLogRecord,
  NotificationSubscriptionRecord,
  RouteRecord,
  RouteStopRecord,
} from "@/types";
import { todayKey } from "./dateUtils";

/**
 * Extended SAITM domain store.
 *
 * Keeps all 11 original Google Sheets / localMockDb tables intact while
 * providing fast, relational storage for the new SAITM modules:
 * - Routes & Stops (stable IDs + sequence ordering + expected timings)
 * - Student route/stop/hosteler profile extensions
 * - User password-hash overrides & forcePasswordChange flags
 * - Coordinator assignments (route-scoped)
 * - Driver attendance permissions (permanent / single-day / specified-days)
 * - Calendar rules (recurring weekly / specific date) & weekly overrides
 * - Exam periods & multi-day booking links
 * - Single-day attendance notes
 * - Push notification subscriptions & delivery logs
 * - Audit log viewer records
 */

export interface StudentMeta {
  pickupStopId?: string;
  isRegularHosteler?: boolean;
}

export interface PasswordOverride {
  passwordHash: string;
  forcePasswordChange: boolean;
  updatedAt: string;
}

export interface SaitmLocalState {
  routes: RouteRecord[];
  stops: RouteStopRecord[];
  studentMeta: Record<string, StudentMeta>;
  passwordOverrides: Record<string, PasswordOverride>; // keyed by lowercased authId
  coordinators: CoordinatorAssignmentRecord[];
  driverPermissions: DriverPermissionRecord[];
  calendarRules: CalendarRuleRecord[];
  calendarOverrides: CalendarOverrideRecord[];
  examPeriods: ExamPeriodRecord[];
  examPeriodBookings: { examPeriodId: string; studentId: string; travelDate: string; bookingId: string }[];
  attendanceNotes: AttendanceNoteRecord[];
  notificationSubscriptions: NotificationSubscriptionRecord[];
  notificationLogs: NotificationLogRecord[];
  auditLogs: AuditLogRecord[];
}

const STATE_FILE = path.join(process.cwd(), ".saitm-local-state.json");

function buildInitialState(): SaitmLocalState {
  return {
    routes: [
      {
        routeId: "RT-15",
        routeCode: "Route 15",
        name: "SAITM Route 15",
        description: "",
        status: "Active",
      },
    ],
    stops: [],
    studentMeta: {},
    passwordOverrides: {},
    coordinators: [],
    driverPermissions: [],
    calendarRules: [],
    calendarOverrides: [],
    examPeriods: [],
    examPeriodBookings: [],
    attendanceNotes: [],
    notificationSubscriptions: [],
    notificationLogs: [],
    auditLogs: [],
  };
}

const g = globalThis as typeof globalThis & { __saitmLocalState?: SaitmLocalState };

function loadState(): SaitmLocalState {
  if (g.__saitmLocalState) return g.__saitmLocalState;
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as SaitmLocalState;
      g.__saitmLocalState = parsed;
      return parsed;
    }
  } catch {
    // Fall back to fresh state
  }
  const fresh = buildInitialState();
  g.__saitmLocalState = fresh;
  saveState(fresh);
  return fresh;
}

function saveState(state: SaitmLocalState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Continue in-memory if filesystem write fails
  }
}

// ============================================================================
// AUDIT LOGS
// ============================================================================
export function addSaitmAudit(
  actor: string,
  action: string,
  entity: string,
  entityId: string,
  oldValue = "",
  newValue = ""
): void {
  const s = loadState();
  s.auditLogs.unshift({
    timestamp: new Date().toISOString(),
    actor,
    action,
    entity,
    entityId,
    oldValue,
    newValue,
  });
  if (s.auditLogs.length > 500) s.auditLogs.length = 500;
  saveState(s);
}

export function listSaitmAuditLogs(limit = 100): AuditLogRecord[] {
  return loadState().auditLogs.slice(0, limit);
}

// ============================================================================
// ROUTES & STOPS
// ============================================================================
export function listRoutes(): RouteRecord[] {
  return [...loadState().routes];
}

export function upsertRoute(input: {
  routeId?: string;
  routeCode: string;
  name: string;
  description?: string;
  status?: "Active" | "Inactive";
}): RouteRecord {
  const s = loadState();
  const existing = s.routes.find(
    (r) => (input.routeId && r.routeId === input.routeId) || r.routeCode === input.routeCode
  );
  if (existing) {
    const oldCode = existing.routeCode;
    const newCode = input.routeCode.trim();
    existing.routeCode = newCode;
    existing.name = input.name.trim();
    existing.description = input.description ?? existing.description;
    existing.status = input.status ?? existing.status;
    // Keep stops, coordinators, and driver permissions linked if routeCode changed
    if (oldCode !== newCode) {
      s.stops.forEach((st) => {
        if (st.routeCode === oldCode) st.routeCode = newCode;
      });
      s.coordinators.forEach((c) => {
        if (c.route === oldCode) c.route = newCode;
      });
      s.driverPermissions.forEach((p) => {
        if (p.route === oldCode) p.route = newCode;
      });
    }
    saveState(s);
    return { ...existing };
  }
  const created: RouteRecord = {
    routeId: input.routeId || `RT-${uuid().slice(0, 6).toUpperCase()}`,
    routeCode: input.routeCode.trim(),
    name: input.name.trim(),
    description: input.description || "",
    status: input.status || "Active",
  };
  s.routes.push(created);
  saveState(s);
  return { ...created };
}

export function deleteRoute(routeId: string): { ok: boolean; deletedCode?: string; removedStops?: number } {
  const s = loadState();
  const idx = s.routes.findIndex((r) => r.routeId === routeId);
  if (idx === -1) return { ok: false };
  const routeCode = s.routes[idx].routeCode;

  const stopIdsToRemove = new Set(
    s.stops.filter((st) => st.routeCode === routeCode).map((st) => st.stopId)
  );
  // Unassign any students pointing to stops on this deleted route
  for (const [stuId, meta] of Object.entries(s.studentMeta)) {
    if (meta.pickupStopId && stopIdsToRemove.has(meta.pickupStopId)) {
      s.studentMeta[stuId] = { ...meta, pickupStopId: undefined };
    }
  }
  s.stops = s.stops.filter((st) => st.routeCode !== routeCode);
  s.routes.splice(idx, 1);
  saveState(s);
  return { ok: true, deletedCode: routeCode, removedStops: stopIdsToRemove.size };
}

export function listStops(routeCode?: string): RouteStopRecord[] {
  const stops = loadState().stops;
  const filtered = routeCode ? stops.filter((st) => st.routeCode === routeCode) : stops;
  return [...filtered].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
}

export function createStop(input: {
  routeCode: string;
  stopName: string;
  expectedPickupTime: string;
  sequenceNumber?: number;
}): RouteStopRecord {
  const s = loadState();
  const routeStops = s.stops.filter((st) => st.routeCode === input.routeCode);
  const nextSeq =
    input.sequenceNumber && input.sequenceNumber > 0
      ? input.sequenceNumber
      : routeStops.reduce((max, st) => Math.max(max, st.sequenceNumber), 0) + 1;
  const created: RouteStopRecord = {
    stopId: `STOP-${uuid().slice(0, 8).toUpperCase()}`,
    routeCode: input.routeCode,
    stopName: input.stopName.trim(),
    sequenceNumber: nextSeq,
    expectedPickupTime: input.expectedPickupTime.trim(),
    status: "Active",
  };
  s.stops.push(created);
  saveState(s);
  return { ...created };
}

export function updateStop(
  stopId: string,
  patch: Partial<Pick<RouteStopRecord, "stopName" | "expectedPickupTime" | "status" | "sequenceNumber">>
): RouteStopRecord | null {
  const s = loadState();
  const stop = s.stops.find((st) => st.stopId === stopId);
  if (!stop) return null;
  if (patch.stopName !== undefined) stop.stopName = patch.stopName.trim();
  if (patch.expectedPickupTime !== undefined) stop.expectedPickupTime = patch.expectedPickupTime.trim();
  if (patch.status !== undefined) stop.status = patch.status;
  if (patch.sequenceNumber !== undefined) stop.sequenceNumber = patch.sequenceNumber;
  saveState(s);
  return { ...stop };
}

export function reorderStops(routeCode: string, orderedStopIds: string[]): RouteStopRecord[] {
  const s = loadState();
  const routeStopSet = new Set(s.stops.filter((st) => st.routeCode === routeCode).map((st) => st.stopId));
  let seq = 1;
  for (const id of orderedStopIds) {
    if (!routeStopSet.has(id)) continue;
    const st = s.stops.find((x) => x.stopId === id);
    if (st) st.sequenceNumber = seq++;
  }
  // Ensure any remaining stops not passed in orderedStopIds keep trailing order
  s.stops
    .filter((st) => st.routeCode === routeCode && !orderedStopIds.includes(st.stopId))
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
    .forEach((st) => {
      st.sequenceNumber = seq++;
    });
  saveState(s);
  return listStops(routeCode);
}

export function countStudentsAssignedToStop(stopId: string): number {
  const meta = loadState().studentMeta;
  return Object.values(meta).filter((m) => m.pickupStopId === stopId).length;
}

export function deleteStop(stopId: string, reassignToStopId?: string | null): boolean {
  const s = loadState();
  const idx = s.stops.findIndex((st) => st.stopId === stopId);
  if (idx === -1) return false;
  const routeCode = s.stops[idx].routeCode;

  for (const [stuId, meta] of Object.entries(s.studentMeta)) {
    if (meta.pickupStopId === stopId) {
      s.studentMeta[stuId] = { ...meta, pickupStopId: reassignToStopId || undefined };
    }
  }
  s.stops.splice(idx, 1);

  // Re-compact sequence numbers cleanly
  s.stops
    .filter((st) => st.routeCode === routeCode)
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
    .forEach((st, i) => {
      st.sequenceNumber = i + 1;
    });

  saveState(s);
  return true;
}

// ============================================================================
// STUDENT META (Pickup Stop + Regular Hosteler)
// ============================================================================
export function getStudentMeta(studentId: string): StudentMeta {
  return loadState().studentMeta[studentId] || {};
}

export function getAllStudentMeta(): Record<string, StudentMeta> {
  return { ...loadState().studentMeta };
}

export function setStudentMeta(studentId: string, patch: Partial<StudentMeta>): StudentMeta {
  const s = loadState();
  const current = s.studentMeta[studentId] || {};
  const next: StudentMeta = {
    ...current,
    ...(patch.pickupStopId !== undefined ? { pickupStopId: patch.pickupStopId || undefined } : {}),
    ...(patch.isRegularHosteler !== undefined ? { isRegularHosteler: patch.isRegularHosteler } : {}),
  };
  s.studentMeta[studentId] = next;
  saveState(s);
  return { ...next };
}

// ============================================================================
// PASSWORD OVERRIDES (Never stores plain text — always bcrypt hashes)
// ============================================================================
export function getPasswordOverride(authId: string): PasswordOverride | null {
  return loadState().passwordOverrides[authId.toLowerCase()] || null;
}

export function setPasswordOverride(
  authId: string,
  passwordHash: string,
  forcePasswordChange: boolean
): void {
  const s = loadState();
  s.passwordOverrides[authId.toLowerCase()] = {
    passwordHash,
    forcePasswordChange,
    updatedAt: new Date().toISOString(),
  };
  saveState(s);
}

// ============================================================================
// COORDINATOR ASSIGNMENTS
// ============================================================================
export function listCoordinators(routeCode?: string): CoordinatorAssignmentRecord[] {
  const rows = loadState().coordinators;
  return routeCode ? rows.filter((c) => c.route === routeCode) : [...rows];
}

export function getCoordinatorRoutesForStudent(studentId: string): string[] {
  if (!studentId) return [];
  return loadState()
    .coordinators.filter((c) => c.studentId === studentId && c.status === "Active")
    .map((c) => c.route);
}

export function assignCoordinator(studentId: string, route: string, assignedBy: string): CoordinatorAssignmentRecord {
  const s = loadState();
  const existing = s.coordinators.find((c) => c.studentId === studentId && c.route === route);
  if (existing) {
    existing.status = "Active";
    existing.assignedBy = assignedBy;
    existing.assignedAt = new Date().toISOString();
    saveState(s);
    return { ...existing };
  }
  const created: CoordinatorAssignmentRecord = {
    assignmentId: `COORD-${uuid().slice(0, 8).toUpperCase()}`,
    studentId,
    route,
    assignedBy,
    assignedAt: new Date().toISOString(),
    status: "Active",
  };
  s.coordinators.push(created);
  saveState(s);
  return { ...created };
}

export function revokeCoordinator(assignmentId: string): boolean {
  const s = loadState();
  const existing = s.coordinators.find((c) => c.assignmentId === assignmentId);
  if (!existing) return false;
  existing.status = "Inactive";
  saveState(s);
  return true;
}

// ============================================================================
// DRIVER ATTENDANCE PERMISSIONS
// ============================================================================
export function listDriverPermissions(routeCode?: string): DriverPermissionRecord[] {
  const rows = loadState().driverPermissions;
  return routeCode ? rows.filter((p) => p.route === routeCode) : [...rows];
}

export function grantDriverPermission(input: {
  driverId: string;
  route: string;
  permissionType: DriverPermissionRecord["permissionType"];
  singleDate?: string;
  allowedDates?: string[];
  grantedBy: string;
  notes?: string;
}): DriverPermissionRecord {
  const s = loadState();
  const created: DriverPermissionRecord = {
    permissionId: `DPERM-${uuid().slice(0, 8).toUpperCase()}`,
    driverId: input.driverId,
    route: input.route,
    permissionType: input.permissionType,
    singleDate: input.singleDate,
    allowedDates: input.allowedDates || (input.singleDate ? [input.singleDate] : []),
    active: true,
    grantedBy: input.grantedBy,
    grantedAt: new Date().toISOString(),
    notes: input.notes || "",
  };
  s.driverPermissions.unshift(created);
  saveState(s);
  return { ...created };
}

export function revokeDriverPermission(permissionId: string, revokedBy: string): boolean {
  const s = loadState();
  const perm = s.driverPermissions.find((p) => p.permissionId === permissionId);
  if (!perm) return false;
  perm.active = false;
  perm.revokedBy = revokedBy;
  perm.revokedAt = new Date().toISOString();
  saveState(s);
  return true;
}

// ============================================================================
// CALENDAR RULES & TEMPORARY WEEKLY OVERRIDES
// ============================================================================
export function listCalendarRules(): CalendarRuleRecord[] {
  return [...loadState().calendarRules];
}

export function addCalendarRule(input: {
  ruleType: "weekly_recurring" | "specific_date";
  dayOfWeek?: number;
  targetDate?: string;
  reason: string;
  createdBy: string;
}): CalendarRuleRecord {
  const s = loadState();
  const existing = s.calendarRules.find(
    (r) =>
      r.active &&
      r.ruleType === input.ruleType &&
      ((input.ruleType === "weekly_recurring" && r.dayOfWeek === input.dayOfWeek) ||
        (input.ruleType === "specific_date" && r.targetDate === input.targetDate))
  );
  if (existing) {
    existing.reason = input.reason;
    saveState(s);
    return { ...existing };
  }
  const created: CalendarRuleRecord = {
    ruleId: `RULE-${uuid().slice(0, 8).toUpperCase()}`,
    ruleType: input.ruleType,
    dayOfWeek: input.dayOfWeek,
    targetDate: input.targetDate,
    reason: input.reason,
    active: true,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };
  s.calendarRules.push(created);
  saveState(s);
  return { ...created };
}

export function toggleCalendarRule(ruleId: string, active: boolean): boolean {
  const s = loadState();
  const rule = s.calendarRules.find((r) => r.ruleId === ruleId);
  if (!rule) return false;
  rule.active = active;
  saveState(s);
  return true;
}

export function deleteCalendarRule(ruleId: string): boolean {
  const s = loadState();
  const idx = s.calendarRules.findIndex((r) => r.ruleId === ruleId);
  if (idx === -1) return false;
  s.calendarRules.splice(idx, 1);
  saveState(s);
  return true;
}

export function listCalendarOverrides(): CalendarOverrideRecord[] {
  return [...loadState().calendarOverrides].sort((a, b) => a.targetDate.localeCompare(b.targetDate));
}

export function upsertCalendarOverride(input: {
  targetDate: string;
  overrideType: "enable_booking" | "disable_booking";
  reason: string;
  weekStart?: string;
  expiresAt?: string;
  createdBy: string;
}): CalendarOverrideRecord {
  const s = loadState();
  const existing = s.calendarOverrides.find((o) => o.targetDate === input.targetDate);
  if (existing) {
    existing.overrideType = input.overrideType;
    existing.reason = input.reason;
    existing.weekStart = input.weekStart;
    existing.expiresAt = input.expiresAt;
    existing.createdBy = input.createdBy;
    existing.createdAt = new Date().toISOString();
    saveState(s);
    return { ...existing };
  }
  const created: CalendarOverrideRecord = {
    overrideId: `OVR-${uuid().slice(0, 8).toUpperCase()}`,
    targetDate: input.targetDate,
    overrideType: input.overrideType,
    reason: input.reason,
    weekStart: input.weekStart,
    expiresAt: input.expiresAt,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };
  s.calendarOverrides.push(created);
  saveState(s);
  return { ...created };
}

export function deleteCalendarOverride(targetDate: string): boolean {
  const s = loadState();
  const idx = s.calendarOverrides.findIndex((o) => o.targetDate === targetDate);
  if (idx === -1) return false;
  s.calendarOverrides.splice(idx, 1);
  saveState(s);
  return true;
}

// ============================================================================
// EXAM PERIODS & MULTI-DAY BOOKINGS
// ============================================================================
export function listExamPeriods(): ExamPeriodRecord[] {
  return [...loadState().examPeriods].sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export function createExamPeriod(input: {
  name: string;
  startDate: string;
  endDate: string;
  description?: string;
  active?: boolean;
  createdBy: string;
}): ExamPeriodRecord {
  const s = loadState();
  const created: ExamPeriodRecord = {
    examPeriodId: `EXAM-${uuid().slice(0, 8).toUpperCase()}`,
    name: input.name.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    description: input.description || "",
    active: input.active ?? true,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  };
  s.examPeriods.push(created);
  saveState(s);
  return { ...created };
}

export function updateExamPeriod(
  examPeriodId: string,
  patch: Partial<Pick<ExamPeriodRecord, "name" | "startDate" | "endDate" | "description" | "active">>
): ExamPeriodRecord | null {
  const s = loadState();
  const p = s.examPeriods.find((x) => x.examPeriodId === examPeriodId);
  if (!p) return null;
  Object.assign(p, patch);
  saveState(s);
  return { ...p };
}

export function deleteExamPeriod(examPeriodId: string): boolean {
  const s = loadState();
  const prevLen = s.examPeriods.length;
  s.examPeriods = s.examPeriods.filter((x) => x.examPeriodId !== examPeriodId);
  s.examPeriodBookings = s.examPeriodBookings.filter((b) => b.examPeriodId !== examPeriodId);
  if (s.examPeriods.length === prevLen) return false;
  saveState(s);
  return true;
}

export function recordExamPeriodBooking(
  examPeriodId: string,
  studentId: string,
  travelDate: string,
  bookingId: string
): void {
  const s = loadState();
  const exists = s.examPeriodBookings.some(
    (b) => b.examPeriodId === examPeriodId && b.studentId === studentId && b.travelDate === travelDate
  );
  if (!exists) {
    s.examPeriodBookings.push({ examPeriodId, studentId, travelDate, bookingId });
    saveState(s);
  }
}

export function listExamPeriodBookings(examPeriodId?: string) {
  const rows = loadState().examPeriodBookings;
  return examPeriodId ? rows.filter((b) => b.examPeriodId === examPeriodId) : [...rows];
}

// ============================================================================
// ATTENDANCE NOTES (Single-day hosteler / special notes)
// ============================================================================
export function listAttendanceNotesForDate(date: string, route?: string): AttendanceNoteRecord[] {
  return loadState().attendanceNotes.filter(
    (n) => n.date === date && (!route || n.route === route)
  );
}

export function upsertAttendanceNote(note: AttendanceNoteRecord): AttendanceNoteRecord {
  const s = loadState();
  const existing = s.attendanceNotes.find((n) => n.date === note.date && n.studentId === note.studentId);
  if (existing) {
    existing.noteType = note.noteType;
    existing.noteText = note.noteText;
    existing.createdBy = note.createdBy;
    existing.updatedAt = new Date().toISOString();
    saveState(s);
    return { ...existing };
  }
  const created = { ...note, updatedAt: new Date().toISOString() };
  s.attendanceNotes.push(created);
  saveState(s);
  return { ...created };
}

export function deleteAttendanceNote(date: string, studentId: string): boolean {
  const s = loadState();
  const idx = s.attendanceNotes.findIndex((n) => n.date === date && n.studentId === studentId);
  if (idx === -1) return false;
  s.attendanceNotes.splice(idx, 1);
  saveState(s);
  return true;
}

// ============================================================================
// PUSH NOTIFICATIONS
// ============================================================================
export function listNotificationSubscriptions(): NotificationSubscriptionRecord[] {
  return [...loadState().notificationSubscriptions];
}

export function upsertNotificationSubscription(input: {
  userId: string;
  studentId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled: boolean;
  userAgent?: string;
}): NotificationSubscriptionRecord {
  const s = loadState();
  const existing = s.notificationSubscriptions.find((x) => x.endpoint === input.endpoint);
  if (existing) {
    existing.p256dh = input.p256dh;
    existing.auth = input.auth;
    existing.enabled = input.enabled;
    existing.userAgent = input.userAgent || existing.userAgent;
    existing.updatedAt = new Date().toISOString();
    saveState(s);
    return { ...existing };
  }
  const created: NotificationSubscriptionRecord = {
    subscriptionId: `SUB-${uuid().slice(0, 8).toUpperCase()}`,
    userId: input.userId,
    studentId: input.studentId,
    endpoint: input.endpoint,
    p256dh: input.p256dh,
    auth: input.auth,
    enabled: input.enabled,
    userAgent: input.userAgent || "",
    updatedAt: new Date().toISOString(),
  };
  s.notificationSubscriptions.push(created);
  saveState(s);
  return { ...created };
}

export function disableNotificationSubscription(endpoint: string): void {
  const s = loadState();
  const sub = s.notificationSubscriptions.find((x) => x.endpoint === endpoint);
  if (sub) {
    sub.enabled = false;
    sub.updatedAt = new Date().toISOString();
    saveState(s);
  }
}

export function logNotificationAttempt(input: Omit<NotificationLogRecord, "logId" | "sentAt">): void {
  const s = loadState();
  s.notificationLogs.unshift({
    logId: `NLOG-${uuid().slice(0, 8).toUpperCase()}`,
    ...input,
    sentAt: new Date().toISOString(),
  });
  if (s.notificationLogs.length > 200) s.notificationLogs.length = 200;
  saveState(s);
}

export function listNotificationLogs(limit = 50): NotificationLogRecord[] {
  return loadState().notificationLogs.slice(0, limit);
}

export function hasSentReminderForDate(targetDate: string): boolean {
  return loadState().notificationLogs.some(
    (l) => l.targetDate === targetDate && l.notificationType === "daily_7pm_reminder" && l.status === "sent"
  );
}
