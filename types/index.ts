// ============================================================================
// CORE DOMAIN TYPES — SAITM College Bus Booking & Attendance Management System
// Preserves all existing domain types and adds Routes, Stops, Coordinators,
// Hostelers, Calendar Rules/Overrides, Exam Periods, Driver Permissions,
// Password Management, Notifications, and Audit Logs.
// ============================================================================

export type Role = "student" | "driver" | "incharge";
export type Status = "Active" | "Inactive";
export type BookingStatus = "Booked" | "Cancelled";
export type VehicleDailyStatusValue = "Sent" | "Not Sent";
export type AttendanceStatus =
  | "Present"
  | "Absent - Student"
  | "Absent - Vehicle Not Sent";

export type DriverPermissionType = "permanent" | "single_day" | "specified_days";
export type AttendanceNoteType =
  | "single_day_hosteler"
  | "special_pickup"
  | "temp_route_change"
  | "other";

export interface UserRecord {
  userId: string;
  name: string;
  role: Role;
  authId: string;
  passwordHash: string;
  route: string;
  vehicleId: string;
  studentId: string;
  status: Status;
  forcePasswordChange?: boolean;
}

export interface RouteRecord {
  routeId: string;
  routeCode: string; // matches legacy Route string e.g. 'Route 15'
  name: string;      // display name e.g. 'SAITM Route 15'
  description: string;
  status: Status;
}

export interface RouteStopRecord {
  stopId: string; // stable UUID/ID — never rely on sequence number as FK
  routeCode: string;
  stopName: string;
  sequenceNumber: number;
  expectedPickupTime: string; // e.g. '07:30 AM'
  status: Status;
}

export interface StudentRecord {
  studentId: string;
  name: string;
  classCourse: string;
  route: string;
  defaultVehicleId: string;
  pickupStopId?: string;
  contact: string;
  isRegularHosteler?: boolean;
  status: Status;
}

export interface VehicleRecord {
  vehicleId: string;
  vehicleNumber: string;
  route: string;
  capacity: number;
  driverId: string;
  status: Status;
  dateAdded: string;
}

export interface DriverRecord {
  driverId: string;
  name: string;
  phone: string;
  licenseInfo: string;
  vehicleId: string;
  route: string;
  status: Status;
}

export interface BookingRecord {
  bookingId: string;
  travelDate: string;
  studentId: string;
  route?: string;
  defaultVehicleId: string;
  bookingStatus: BookingStatus;
  examPeriodId?: string;
  timestamp: string;
}

export interface DailyOperationRecord {
  date: string;
  studentId: string;
  defaultVehicleId: string;
  operationalVehicleId: string;
  clubbed: boolean;
  changedBy: string;
  changedAt: string;
  reason: string;
}

export interface VehicleDailyStatusRecord {
  date: string;
  vehicleId: string;
  status: VehicleDailyStatusValue;
  reason: string;
  updatedBy: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  attendanceId: string;
  date: string;
  studentId: string;
  studentName: string;
  defaultVehicleId: string;
  operationalVehicleId: string;
  vehicleId: string;
  driverId: string;
  status: AttendanceStatus;
  absenceReason: string;
  timestamp: string;
  markedByName?: string;
  markedByRole?: string;
  manuallyAdded?: boolean;
}

export interface AttendanceNoteRecord {
  date: string;
  studentId: string;
  route: string;
  noteType: AttendanceNoteType;
  noteText: string;
  createdBy: string;
  updatedAt: string;
}

export interface ClubbingHistoryRecord {
  date: string;
  studentId: string;
  studentName: string;
  fromVehicleId: string;
  toVehicleId: string;
  changedBy: string;
  timestamp: string;
  reason: string;
}

export interface AuditLogRecord {
  timestamp: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string;
  oldValue: string;
  newValue: string;
}

export interface NonWorkingDayRecord {
  date: string;
  reason: string;
  markedBy: string;
  markedAt: string;
}

export interface CalendarRuleRecord {
  ruleId: string;
  ruleType: "weekly_recurring" | "specific_date";
  dayOfWeek?: number; // 0=Sunday .. 6=Saturday
  targetDate?: string;
  reason: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

export interface CalendarOverrideRecord {
  overrideId: string;
  targetDate: string;
  overrideType: "enable_booking" | "disable_booking";
  reason: string;
  weekStart?: string;
  expiresAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface ExamPeriodRecord {
  examPeriodId: string;
  name: string;
  startDate: string;
  endDate: string;
  active: boolean;
  description: string;
  createdBy: string;
  createdAt: string;
}

export interface CoordinatorAssignmentRecord {
  assignmentId: string;
  studentId: string;
  route: string;
  assignedBy: string;
  assignedAt: string;
  status: Status;
}

export interface DriverPermissionRecord {
  permissionId: string;
  driverId: string;
  route: string;
  permissionType: DriverPermissionType;
  singleDate?: string;
  allowedDates: string[];
  active: boolean;
  grantedBy: string;
  grantedAt: string;
  revokedBy?: string;
  revokedAt?: string;
  notes: string;
}

export interface NotificationSubscriptionRecord {
  subscriptionId: string;
  userId: string;
  studentId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled: boolean;
  userAgent: string;
  updatedAt: string;
}

export interface NotificationLogRecord {
  logId: string;
  targetDate: string;
  notificationType: string;
  status: "sent" | "skipped" | "failed" | "expired";
  detail: string;
  sentAt: string;
}

// ============================================================================
// DERIVED / COMPUTED VIEW-MODEL TYPES
// ============================================================================

export interface StudentDailyView {
  studentId: string;
  studentName: string;
  defaultVehicleId: string;
  operationalVehicleId: string | null;
  booked: boolean;
  attendance: AttendanceStatus | "Pending" | "Not Booked";
  pickupStopId?: string;
  pickupStopName?: string;
  stopSequence?: number;
  expectedPickupTime?: string;
  isRegularHosteler?: boolean;
  note?: AttendanceNoteRecord | null;
  manuallyAdded?: boolean;
}

export interface VehicleDailyView {
  vehicleId: string;
  vehicleNumber: string;
  capacity: number;
  booked: number;
  operationalStudents: number;
  present: number;
  absent: number;
  status: VehicleDailyStatusValue | "Unmarked";
}

export interface DailyDashboardSummary {
  date: string;
  totalVehicles: number;
  vehiclesSent: number;
  vehiclesNotSent: number;
  studentsBooked: number;
  studentsPresent: number;
  studentsAbsentStudent: number;
  studentsAbsentVehicleNotSent: number;
  clubbedStudents: number;
}

export interface DateAvailability {
  date: string;
  available: boolean;
  reason: string;
  source: "past" | "override_enable" | "override_disable" | "rule_weekly" | "rule_date" | "holiday" | "open";
}
