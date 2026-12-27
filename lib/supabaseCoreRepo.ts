import "server-only";
import { getSupabaseAdmin } from "./supabaseServer";
import type {
  AttendanceRecord,
  BookingRecord,
  ClubbingHistoryRecord,
  DailyOperationRecord,
  DriverRecord,
  NonWorkingDayRecord,
  StudentRecord,
  UserRecord,
  VehicleDailyStatusRecord,
  VehicleRecord,
} from "@/types";

// Short-lived in-memory cache ONLY for safe, slowly-changing reference data
// (vehicles). Invalidated immediately on every write. Never caches bookings,
// availability, attendance, overrides, or permissions.
const REF_CACHE_TTL_MS = 60_000;
let vehiclesCache: { data: VehicleRecord[]; expiresAt: number } | null = null;

function invalidateVehiclesCache() {
  vehiclesCache = null;
}

async function routeUuidForCode(routeCode: string): Promise<string | null> {
  if (!routeCode) return null;
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("routes")
    .select("id")
    .eq("route_code", routeCode)
    .maybeSingle();
  return data?.id || null;
}

async function studentUuidForCode(
  studentCode: string
): Promise<{ id: string; route_id: string | null } | null> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("students")
    .select("id, route_id")
    .eq("student_code", studentCode)
    .maybeSingle();
  return data || null;
}

// ============================================================================
// USERS / PROFILES
// ============================================================================
const PROFILE_COLS =
  "user_code, name, role, auth_id, password_hash, route_code, vehicle_code, student_code, status, force_password_change";

export async function sbGetAllUsers(): Promise<UserRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("profiles").select(PROFILE_COLS);
  if (error) throw error;
  return (data || []).map((r) => ({
    userId: r.user_code,
    name: r.name,
    role: r.role,
    authId: r.auth_id,
    passwordHash: r.password_hash,
    route: r.route_code || "",
    vehicleId: r.vehicle_code || "",
    studentId: r.student_code || "",
    status: r.status,
    forcePasswordChange: Boolean(r.force_password_change),
  }));
}

export async function sbGetUserByAuthId(authId: string): Promise<UserRecord | null> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("profiles")
    .select(PROFILE_COLS)
    .ilike("auth_id", authId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    userId: data.user_code,
    name: data.name,
    role: data.role,
    authId: data.auth_id,
    passwordHash: data.password_hash,
    route: data.route_code || "",
    vehicleId: data.vehicle_code || "",
    studentId: data.student_code || "",
    status: data.status,
    forcePasswordChange: Boolean(data.force_password_change),
  };
}

export async function sbCreateUser(user: Omit<UserRecord, "forcePasswordChange">): Promise<void> {
  const sb = getSupabaseAdmin();
  const routeId = await routeUuidForCode(user.route);
  const { error } = await sb.from("profiles").insert({
    user_code: user.userId,
    name: user.name,
    role: user.role,
    auth_id: user.authId.toLowerCase(),
    password_hash: user.passwordHash,
    route_id: routeId,
    route_code: user.route,
    vehicle_code: user.vehicleId || "",
    student_code: user.studentId || "",
    force_password_change: false,
    status: user.status,
  });
  if (error) throw error;
}

export async function sbUpdateUserByStudentId(
  studentId: string,
  patch: {
    name?: string;
    authId?: string;
    passwordHash?: string;
    status?: "Active" | "Inactive";
    forcePasswordChange?: boolean;
  }
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) dbPatch.name = patch.name;
  if (patch.authId !== undefined) dbPatch.auth_id = patch.authId.toLowerCase();
  if (patch.passwordHash !== undefined) dbPatch.password_hash = patch.passwordHash;
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.forcePasswordChange !== undefined) {
    dbPatch.force_password_change = patch.forcePasswordChange;
  }

  const { error, count } = await sb
    .from("profiles")
    .update(dbPatch, { count: "exact" })
    .eq("student_code", studentId)
    .eq("role", "student");
  if (error) throw error;
  return (count || 0) > 0;
}

// ============================================================================
// STUDENTS
// ============================================================================
const STUDENT_COLS =
  "student_code, name, class_course, route_code, default_vehicle_code, pickup_stop_id, contact, is_regular_hosteler, status";

export async function sbGetAllStudents(): Promise<StudentRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("students").select(STUDENT_COLS);
  if (error) throw error;
  return (data || []).map((r) => ({
    studentId: r.student_code,
    name: r.name,
    classCourse: r.class_course || "",
    route: r.route_code || "",
    defaultVehicleId: r.default_vehicle_code || "",
    pickupStopId: r.pickup_stop_id || undefined,
    contact: r.contact || "",
    isRegularHosteler: Boolean(r.is_regular_hosteler),
    status: r.status,
  }));
}

export async function sbGetStudentById(studentId: string): Promise<StudentRecord | null> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("students")
    .select(STUDENT_COLS)
    .eq("student_code", studentId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    studentId: data.student_code,
    name: data.name,
    classCourse: data.class_course || "",
    route: data.route_code || "",
    defaultVehicleId: data.default_vehicle_code || "",
    pickupStopId: data.pickup_stop_id || undefined,
    contact: data.contact || "",
    isRegularHosteler: Boolean(data.is_regular_hosteler),
    status: data.status,
  };
}

export async function sbCreateStudent(student: StudentRecord): Promise<void> {
  const sb = getSupabaseAdmin();
  const routeId = await routeUuidForCode(student.route);
  const { error } = await sb.from("students").insert({
    student_code: student.studentId,
    name: student.name,
    class_course: student.classCourse,
    route_id: routeId,
    route_code: student.route,
    default_vehicle_code: student.defaultVehicleId,
    pickup_stop_id: student.pickupStopId || null,
    contact: student.contact || "",
    is_regular_hosteler: Boolean(student.isRegularHosteler),
    status: student.status,
  });
  if (error) throw error;
}

export async function sbUpdateStudent(
  studentId: string,
  patch: Partial<Omit<StudentRecord, "studentId">>
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) dbPatch.name = patch.name;
  if (patch.classCourse !== undefined) dbPatch.class_course = patch.classCourse;
  if (patch.route !== undefined) {
    dbPatch.route_code = patch.route;
    dbPatch.route_id = await routeUuidForCode(patch.route);
  }
  if (patch.defaultVehicleId !== undefined) dbPatch.default_vehicle_code = patch.defaultVehicleId;
  if (patch.pickupStopId !== undefined) dbPatch.pickup_stop_id = patch.pickupStopId || null;
  if (patch.contact !== undefined) dbPatch.contact = patch.contact;
  if (patch.isRegularHosteler !== undefined) dbPatch.is_regular_hosteler = patch.isRegularHosteler;
  if (patch.status !== undefined) dbPatch.status = patch.status;

  const { error, count } = await sb
    .from("students")
    .update(dbPatch, { count: "exact" })
    .eq("student_code", studentId);
  if (error) throw error;
  return (count || 0) > 0;
}

// ============================================================================
// VEHICLES (60s reference cache, invalidated on every write)
// ============================================================================
const VEHICLE_COLS = "vehicle_code, vehicle_number, route_code, capacity, driver_code, status, date_added";

export async function sbGetAllVehicles(): Promise<VehicleRecord[]> {
  if (vehiclesCache && Date.now() < vehiclesCache.expiresAt) {
    return vehiclesCache.data;
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("vehicles").select(VEHICLE_COLS);
  if (error) throw error;
  const mapped = (data || []).map((r) => ({
    vehicleId: r.vehicle_code,
    vehicleNumber: r.vehicle_number,
    route: r.route_code || "",
    capacity: Number(r.capacity || 0),
    driverId: r.driver_code || "",
    status: r.status,
    dateAdded: r.date_added || "",
  }));
  vehiclesCache = { data: mapped, expiresAt: Date.now() + REF_CACHE_TTL_MS };
  return mapped;
}

export async function sbCreateVehicle(vehicle: VehicleRecord): Promise<void> {
  const sb = getSupabaseAdmin();
  const routeId = await routeUuidForCode(vehicle.route);
  const { error } = await sb.from("vehicles").insert({
    vehicle_code: vehicle.vehicleId,
    vehicle_number: vehicle.vehicleNumber,
    route_id: routeId,
    route_code: vehicle.route,
    capacity: vehicle.capacity,
    driver_code: vehicle.driverId || "",
    status: vehicle.status,
    date_added: vehicle.dateAdded || new Date().toISOString().slice(0, 10),
  });
  if (error) throw error;
  invalidateVehiclesCache();
}

export async function sbUpdateVehicle(
  vehicleId: string,
  patch: Partial<Omit<VehicleRecord, "vehicleId">>
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.vehicleNumber !== undefined) dbPatch.vehicle_number = patch.vehicleNumber;
  if (patch.capacity !== undefined) dbPatch.capacity = patch.capacity;
  if (patch.driverId !== undefined) dbPatch.driver_code = patch.driverId;
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.route !== undefined) {
    dbPatch.route_code = patch.route;
    dbPatch.route_id = await routeUuidForCode(patch.route);
  }
  const { error, count } = await sb
    .from("vehicles")
    .update(dbPatch, { count: "exact" })
    .eq("vehicle_code", vehicleId);
  if (error) throw error;
  invalidateVehiclesCache();
  return (count || 0) > 0;
}

export async function sbDeleteVehicle(vehicleId: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  const { error, count } = await sb
    .from("vehicles")
    .delete({ count: "exact" })
    .eq("vehicle_code", vehicleId);
  if (error) throw error;
  invalidateVehiclesCache();
  return (count || 0) > 0;
}

// ============================================================================
// DRIVERS
// ============================================================================
const DRIVER_COLS = "driver_code, name, phone, license_info, vehicle_code, route_code, status";

export async function sbGetAllDrivers(): Promise<DriverRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("drivers").select(DRIVER_COLS);
  if (error) throw error;
  return (data || []).map((r) => ({
    driverId: r.driver_code,
    name: r.name,
    phone: r.phone || "",
    licenseInfo: r.license_info || "",
    vehicleId: r.vehicle_code || "",
    route: r.route_code || "",
    status: r.status,
  }));
}

export async function sbCreateDriver(driver: DriverRecord): Promise<void> {
  const sb = getSupabaseAdmin();
  const routeId = await routeUuidForCode(driver.route);
  const { error } = await sb.from("drivers").insert({
    driver_code: driver.driverId,
    name: driver.name,
    phone: driver.phone,
    license_info: driver.licenseInfo || "",
    vehicle_code: driver.vehicleId || "",
    route_id: routeId,
    route_code: driver.route,
    status: driver.status,
  });
  if (error) throw error;
}

export async function sbUpdateDriver(
  driverId: string,
  patch: Partial<Omit<DriverRecord, "driverId">>
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) dbPatch.name = patch.name;
  if (patch.phone !== undefined) dbPatch.phone = patch.phone;
  if (patch.licenseInfo !== undefined) dbPatch.license_info = patch.licenseInfo;
  if (patch.vehicleId !== undefined) dbPatch.vehicle_code = patch.vehicleId;
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.route !== undefined) {
    dbPatch.route_code = patch.route;
    dbPatch.route_id = await routeUuidForCode(patch.route);
  }
  const { error, count } = await sb
    .from("drivers")
    .update(dbPatch, { count: "exact" })
    .eq("driver_code", driverId);
  if (error) throw error;
  return (count || 0) > 0;
}

// ============================================================================
// BOOKINGS
// ============================================================================
export async function sbGetAllBookings(): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("bookings")
    .select("booking_code, travel_date, default_vehicle_code, booking_status, created_at, students(student_code)");
  if (error) throw error;
  return (data || []).map((r: any) => ({
    bookingId: r.booking_code,
    travelDate: r.travel_date,
    studentId: r.students?.student_code || "",
    defaultVehicleId: r.default_vehicle_code || "",
    bookingStatus: r.booking_status,
    timestamp: r.created_at,
  }));
}

export async function sbGetBookingsForDate(date: string): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("bookings")
    .select("booking_code, travel_date, default_vehicle_code, booking_status, created_at, students(student_code)")
    .eq("travel_date", date)
    .eq("booking_status", "Booked");
  if (error) throw error;
  return (data || []).map((r: any) => ({
    bookingId: r.booking_code,
    travelDate: r.travel_date,
    studentId: r.students?.student_code || "",
    defaultVehicleId: r.default_vehicle_code || "",
    bookingStatus: r.booking_status,
    timestamp: r.created_at,
  }));
}

export async function sbGetExistingBookingDates(
  studentCode: string,
  dates: string[]
): Promise<Set<string>> {
  if (dates.length === 0) return new Set();
  const st = await studentUuidForCode(studentCode);
  if (!st) return new Set();
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("bookings")
    .select("travel_date")
    .eq("student_id", st.id)
    .eq("booking_status", "Booked")
    .in("travel_date", dates);
  return new Set((data || []).map((r) => r.travel_date));
}

export async function sbFindExistingBooking(studentId: string, date: string): Promise<BookingRecord | null> {
  const st = await studentUuidForCode(studentId);
  if (!st) return null;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("bookings")
    .select("booking_code, travel_date, default_vehicle_code, booking_status, created_at")
    .eq("student_id", st.id)
    .eq("travel_date", date)
    .eq("booking_status", "Booked")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    bookingId: data.booking_code,
    travelDate: data.travel_date,
    studentId,
    defaultVehicleId: data.default_vehicle_code || "",
    bookingStatus: data.booking_status,
    timestamp: data.created_at,
  };
}

export async function sbCreateBooking(booking: BookingRecord): Promise<void> {
  const st = await studentUuidForCode(booking.studentId);
  if (!st) throw new Error(`Student ${booking.studentId} not found in Supabase.`);
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("bookings").insert({
    booking_code: booking.bookingId,
    travel_date: booking.travelDate,
    student_id: st.id,
    route_id: st.route_id,
    default_vehicle_code: booking.defaultVehicleId,
    booking_status: booking.bookingStatus,
  });
  if (error) throw error;
}

export async function sbBulkCreateBookingsAndOps(
  studentCode: string,
  items: { bookingId: string; travelDate: string; defaultVehicleId: string; reason: string; timestamp: string }[]
): Promise<{ bookingId: string; travelDate: string; id: string }[]> {
  if (items.length === 0) return [];
  const st = await studentUuidForCode(studentCode);
  if (!st) throw new Error(`Student ${studentCode} not found.`);
  const sb = getSupabaseAdmin();

  const { data: insertedBookings, error: bkErr } = await sb
    .from("bookings")
    .insert(
      items.map((it) => ({
        booking_code: it.bookingId,
        travel_date: it.travelDate,
        student_id: st.id,
        route_id: st.route_id,
        default_vehicle_code: it.defaultVehicleId,
        booking_status: "Booked",
      }))
    )
    .select("id, booking_code, travel_date");
  if (bkErr) throw bkErr;

  await sb.from("daily_operations").upsert(
    items.map((it) => ({
      op_date: it.travelDate,
      student_id: st.id,
      default_vehicle_code: it.defaultVehicleId,
      operational_vehicle_code: it.defaultVehicleId,
      clubbed: false,
      changed_by: "",
      changed_at: it.timestamp,
      reason: it.reason,
    })),
    { onConflict: "op_date,student_id" }
  );

  return (insertedBookings || []).map((r) => ({
    id: r.id,
    bookingId: r.booking_code,
    travelDate: r.travel_date,
  }));
}

/** Batch-creates bookings + daily_operations for multiple students on one date
 * in 3 queries total (student UUID lookup + bookings insert + ops upsert). */
export async function sbBulkCreateBookingsForDate(
  date: string,
  items: {
    bookingId: string;
    studentId: string;
    defaultVehicleId: string;
    reason: string;
    changedBy: string;
    timestamp: string;
  }[]
): Promise<string[]> {
  if (items.length === 0) return [];
  const sb = getSupabaseAdmin();
  const codes = items.map((it) => it.studentId);
  const { data: studentRows, error: stErr } = await sb
    .from("students")
    .select("id, student_code, route_id")
    .in("student_code", codes);
  if (stErr) throw stErr;

  const byCode = new Map((studentRows || []).map((r) => [r.student_code, r]));
  const resolved = items
    .map((it) => {
      const st = byCode.get(it.studentId);
      return st ? { it, st } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (resolved.length === 0) return [];

  const { error: bkErr } = await sb.from("bookings").insert(
    resolved.map(({ it, st }) => ({
      booking_code: it.bookingId,
      travel_date: date,
      student_id: st.id,
      route_id: st.route_id,
      default_vehicle_code: it.defaultVehicleId,
      booking_status: "Booked",
    }))
  );
  if (bkErr) throw bkErr;

  const { error: opErr } = await sb.from("daily_operations").upsert(
    resolved.map(({ it, st }) => ({
      op_date: date,
      student_id: st.id,
      default_vehicle_code: it.defaultVehicleId,
      operational_vehicle_code: it.defaultVehicleId,
      clubbed: false,
      changed_by: it.changedBy,
      changed_at: it.timestamp,
      reason: it.reason,
    })),
    { onConflict: "op_date,student_id" }
  );
  if (opErr) throw opErr;

  return resolved.map(({ it }) => it.studentId);
}

// ============================================================================
// DAILY OPERATIONS (CLUBBING)
// ============================================================================
export async function sbGetDailyOperationsForDate(date: string): Promise<DailyOperationRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("daily_operations")
    .select("op_date, default_vehicle_code, operational_vehicle_code, clubbed, changed_by, changed_at, reason, students(student_code)")
    .eq("op_date", date);
  if (error) throw error;
  return (data || []).map((r: any) => ({
    date: r.op_date,
    studentId: r.students?.student_code || "",
    defaultVehicleId: r.default_vehicle_code || "",
    operationalVehicleId: r.operational_vehicle_code || "",
    clubbed: Boolean(r.clubbed),
    changedBy: r.changed_by || "",
    changedAt: r.changed_at,
    reason: r.reason || "",
  }));
}

export async function sbInitDailyOperation(op: DailyOperationRecord): Promise<void> {
  const st = await studentUuidForCode(op.studentId);
  if (!st) return;
  const sb = getSupabaseAdmin();
  await sb.from("daily_operations").upsert(
    {
      op_date: op.date,
      student_id: st.id,
      default_vehicle_code: op.defaultVehicleId,
      operational_vehicle_code: op.operationalVehicleId,
      clubbed: op.clubbed,
      changed_by: op.changedBy,
      changed_at: op.changedAt || new Date().toISOString(),
      reason: op.reason || "",
    },
    { onConflict: "op_date,student_id" }
  );
}

export async function sbSetOperationalVehicle(
  date: string,
  studentId: string,
  newVehicleId: string,
  changedBy: string,
  reason: string
): Promise<boolean> {
  const st = await studentUuidForCode(studentId);
  if (!st) return false;
  const sb = getSupabaseAdmin();
  const { data: existing } = await sb
    .from("daily_operations")
    .select("default_vehicle_code")
    .eq("op_date", date)
    .eq("student_id", st.id)
    .maybeSingle();
  if (!existing) return false;
  const { error } = await sb
    .from("daily_operations")
    .update({
      operational_vehicle_code: newVehicleId,
      clubbed: newVehicleId !== existing.default_vehicle_code,
      changed_by: changedBy,
      changed_at: new Date().toISOString(),
      reason,
    })
    .eq("op_date", date)
    .eq("student_id", st.id);
  if (error) throw error;
  return true;
}

export async function sbFindDailyOperation(date: string, studentId: string): Promise<DailyOperationRecord | null> {
  const st = await studentUuidForCode(studentId);
  if (!st) return null;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("daily_operations")
    .select("op_date, default_vehicle_code, operational_vehicle_code, clubbed, changed_by, changed_at, reason")
    .eq("op_date", date)
    .eq("student_id", st.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    date: data.op_date,
    studentId,
    defaultVehicleId: data.default_vehicle_code || "",
    operationalVehicleId: data.operational_vehicle_code || "",
    clubbed: Boolean(data.clubbed),
    changedBy: data.changed_by || "",
    changedAt: data.changed_at,
    reason: data.reason || "",
  };
}

// ============================================================================
// VEHICLE DAILY STATUS
// ============================================================================
export async function sbGetVehicleStatusForDate(date: string): Promise<VehicleDailyStatusRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("vehicle_daily_status")
    .select("status_date, vehicle_code, status, reason, updated_by, updated_at")
    .eq("status_date", date);
  if (error) throw error;
  return (data || []).map((r) => ({
    date: r.status_date,
    vehicleId: r.vehicle_code,
    status: r.status,
    reason: r.reason || "",
    updatedBy: r.updated_by || "",
    updatedAt: r.updated_at,
  }));
}

export async function sbSetVehicleDailyStatus(record: VehicleDailyStatusRecord): Promise<void> {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("vehicle_daily_status").upsert(
    {
      status_date: record.date,
      vehicle_code: record.vehicleId,
      status: record.status,
      reason: record.reason || "",
      updated_by: record.updatedBy,
      updated_at: record.updatedAt || new Date().toISOString(),
    },
    { onConflict: "status_date,vehicle_code" }
  );
  if (error) throw error;
}

// ============================================================================
// ATTENDANCE (with single-round-trip bulk upsert!)
// ============================================================================
export async function sbGetAttendanceForDate(date: string): Promise<AttendanceRecord[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("attendance")
    .select("attendance_code, attendance_date, student_name, default_vehicle_code, operational_vehicle_code, vehicle_code, marked_by_user_id, status, absence_reason, updated_at, students(student_code)")
    .eq("attendance_date", date);
  if (error) throw error;
  return (data || []).map((r: any) => ({
    attendanceId: r.attendance_code,
    date: r.attendance_date,
    studentId: r.students?.student_code || "",
    studentName: r.student_name,
    defaultVehicleId: r.default_vehicle_code || "",
    operationalVehicleId: r.operational_vehicle_code || "",
    vehicleId: r.vehicle_code || "",
    driverId: r.marked_by_user_id || "",
    status: r.status,
    absenceReason: r.absence_reason || "",
    timestamp: r.updated_at,
  }));
}

export async function sbUpsertAttendance(record: AttendanceRecord): Promise<void> {
  await sbBulkUpsertAttendance([record]);
}

export async function sbBulkUpsertAttendance(records: AttendanceRecord[]): Promise<void> {
  if (records.length === 0) return;
  const sb = getSupabaseAdmin();
  const codes = Array.from(new Set(records.map((r) => r.studentId)));
  const { data: stuRows } = await sb
    .from("students")
    .select("id, student_code, route_id")
    .in("student_code", codes);
  const stuMap = new Map((stuRows || []).map((s) => [s.student_code, s]));

  const payload = records
    .map((record) => {
      const st = stuMap.get(record.studentId);
      if (!st) return null;
      return {
        attendance_code: record.attendanceId,
        attendance_date: record.date,
        student_id: st.id,
        student_name: record.studentName,
        route_id: st.route_id,
        default_vehicle_code: record.defaultVehicleId,
        operational_vehicle_code: record.operationalVehicleId,
        vehicle_code: record.vehicleId,
        marked_by_user_id: record.driverId,
        status: record.status,
        absence_reason: record.absenceReason || "",
        updated_at: record.timestamp || new Date().toISOString(),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (payload.length === 0) return;
  const { error } = await sb
    .from("attendance")
    .upsert(payload, { onConflict: "student_id,attendance_date" });
  if (error) throw error;
}

export async function sbRecordClubbingHistory(record: ClubbingHistoryRecord): Promise<void> {
  const st = await studentUuidForCode(record.studentId);
  if (!st) return;
  const sb = getSupabaseAdmin();
  await sb.from("clubbing_history").insert({
    club_date: record.date,
    student_id: st.id,
    student_name: record.studentName,
    from_vehicle_code: record.fromVehicleId,
    to_vehicle_code: record.toVehicleId,
    changed_by: record.changedBy,
    reason: record.reason || "",
  });
}

export async function sbRecordAudit(
  actor: string,
  action: string,
  entity: string,
  entityId: string,
  oldValue: string,
  newValue: string
): Promise<void> {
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

export async function sbGetAllNonWorkingDays(): Promise<NonWorkingDayRecord[]> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("calendar_rules")
    .select("target_date, reason, created_by, created_at")
    .eq("rule_type", "specific_date")
    .eq("active", true);
  return (data || []).map((r) => ({
    date: r.target_date,
    reason: r.reason,
    markedBy: r.created_by || "",
    markedAt: r.created_at,
  }));
}

export async function sbAddNonWorkingDay(record: NonWorkingDayRecord): Promise<void> {
  const sb = getSupabaseAdmin();
  await sb.from("calendar_rules").insert({
    rule_type: "specific_date",
    target_date: record.date,
    reason: record.reason,
    active: true,
    created_by: record.markedBy,
  });
}

export async function sbRemoveNonWorkingDay(date: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  const { count } = await sb
    .from("calendar_rules")
    .delete({ count: "exact" })
    .eq("rule_type", "specific_date")
    .eq("target_date", date);
  return (count || 0) > 0;
}

/** Date-scoped daily dashboard bundle â€” avoids scanning historical months! */
export async function sbGetDailyDashboardBundle(date?: string) {
  const [vehicles, students, bookings, dailyOps, vehicleStatuses, attendance] = await Promise.all([
    sbGetAllVehicles(),
    sbGetAllStudents(),
    date ? sbGetBookingsForDate(date) : sbGetAllBookings().then((b) => b.filter((x) => x.bookingStatus === "Booked")),
    date
      ? sbGetDailyOperationsForDate(date)
      : getSupabaseAdmin()
          .from("daily_operations")
          .select("op_date, default_vehicle_code, operational_vehicle_code, clubbed, changed_by, changed_at, reason, students(student_code)")
          .then((res) =>
            (res.data || []).map((r: any) => ({
              date: r.op_date,
              studentId: r.students?.student_code || "",
              defaultVehicleId: r.default_vehicle_code || "",
              operationalVehicleId: r.operational_vehicle_code || "",
              clubbed: Boolean(r.clubbed),
              changedBy: r.changed_by || "",
              changedAt: r.changed_at,
              reason: r.reason || "",
            }))
          ),
    date
      ? sbGetVehicleStatusForDate(date)
      : getSupabaseAdmin()
          .from("vehicle_daily_status")
          .select("status_date, vehicle_code, status, reason, updated_by, updated_at")
          .then((res) =>
            (res.data || []).map((r: any) => ({
              date: r.status_date,
              vehicleId: r.vehicle_code,
              status: r.status,
              reason: r.reason || "",
              updatedBy: r.updated_by || "",
              updatedAt: r.updated_at,
            }))
          ),
    date ? sbGetAttendanceForDate(date) : Promise.resolve([] as AttendanceRecord[]),
  ]);

  return { vehicles, students, bookings, dailyOps, vehicleStatuses, attendance };
}

export async function sbGetMonthlyReportBundle() {
  const sb = getSupabaseAdmin();
  const [base, attRes, clubbing] = await Promise.all([
    sbGetDailyDashboardBundle(),
    sb
      .from("attendance")
      .select("attendance_code, attendance_date, student_name, default_vehicle_code, operational_vehicle_code, vehicle_code, marked_by_user_id, status, absence_reason, updated_at, students(student_code)"),
    sb
      .from("clubbing_history")
      .select("club_date, student_name, from_vehicle_code, to_vehicle_code, changed_by, created_at, reason, students(student_code)"),
  ]);
  return {
    ...base,
    attendance: (attRes.data || []).map((r: any) => ({
      attendanceId: r.attendance_code,
      date: r.attendance_date,
      studentId: r.students?.student_code || "",
      studentName: r.student_name,
      defaultVehicleId: r.default_vehicle_code || "",
      operationalVehicleId: r.operational_vehicle_code || "",
      vehicleId: r.vehicle_code || "",
      driverId: r.marked_by_user_id || "",
      status: r.status,
      absenceReason: r.absence_reason || "",
      timestamp: r.updated_at,
    })),
    clubbingHistory: (clubbing.data || []).map((r: any) => ({
      date: r.club_date,
      studentId: r.students?.student_code || "",
      studentName: r.student_name,
      fromVehicleId: r.from_vehicle_code,
      toVehicleId: r.to_vehicle_code,
      changedBy: r.changed_by || "",
      timestamp: r.created_at,
      reason: r.reason || "",
    })),
  };
}
