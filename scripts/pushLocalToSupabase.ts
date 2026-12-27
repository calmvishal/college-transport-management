/**
 * SAITM College Bus Booking & Attendance Management System
 * One-command Local -> Supabase PostgreSQL Sync Script
 *
 * Reads all data added locally in:
 *   - .local-mock-db.json
 *   - .saitm-local-state.json
 * and upserts it cleanly (idempotently) into your Supabase PostgreSQL database.
 *
 * Usage:
 *   1. Run supabase/migrations/001_saitm_schema.sql and 002_rls_policies.sql in Supabase SQL Editor.
 *   2. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local.
 *   3. Run: npm run sync:supabase
 */
import { createClient } from "@supabase/supabase-js";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

function readTable(db: any, name: string): Record<string, string>[] {
  const tbl = db?.[name];
  if (!tbl || !Array.isArray(tbl.headers) || !Array.isArray(tbl.rows)) return [];
  return tbl.rows
    .filter((r: any[]) => r.some((c) => c !== undefined && c !== ""))
    .map((r: any[]) => {
      const obj: Record<string, string> = {};
      tbl.headers.forEach((h: string, i: number) => {
        obj[h] = r[i] !== undefined ? String(r[i]) : "";
      });
      return obj;
    });
}

async function main() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local."
    );
  }

  const mockPath = path.resolve(process.cwd(), ".local-mock-db.json");
  const statePath = path.resolve(process.cwd(), ".saitm-local-state.json");
  const mockDb = fs.existsSync(mockPath) ? JSON.parse(fs.readFileSync(mockPath, "utf8")) : {};
  const saitmState = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {};

  const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const routes = saitmState.routes || [];
  const stops = saitmState.stops || [];
  const studentMeta = saitmState.studentMeta || {};
  const passwordOverrides = saitmState.passwordOverrides || {};

  // 1. Routes
  for (const r of routes) {
    const { error } = await sb.from("routes").upsert(
      {
        route_code: r.routeCode,
        name: r.name,
        description: r.description || "",
        status: r.status || "Active",
      },
      { onConflict: "route_code" }
    );
    if (error) console.warn("Route upsert warn:", r.routeCode, error.message);
  }

  const { data: dbRoutes } = await sb.from("routes").select("id, route_code");
  const routeIdByCode = new Map((dbRoutes || []).map((r) => [r.route_code, r.id]));

  // 2. Stops (keep map localStopId -> supabase uuid)
  const stopUuidByLocalId = new Map<string, string>();
  for (const st of stops) {
    const routeId = routeIdByCode.get(st.routeCode);
    if (!routeId) continue;
    const { data: existing } = await sb
      .from("route_stops")
      .select("id")
      .eq("route_id", routeId)
      .eq("stop_name", st.stopName)
      .maybeSingle();

    if (existing?.id) {
      await sb
        .from("route_stops")
        .update({
          sequence_number: st.sequenceNumber,
          expected_pickup_time: st.expectedPickupTime,
          status: st.status || "Active",
        })
        .eq("id", existing.id);
      stopUuidByLocalId.set(st.stopId, existing.id);
    } else {
      const { data: inserted, error } = await sb
        .from("route_stops")
        .insert({
          route_id: routeId,
          stop_name: st.stopName,
          sequence_number: st.sequenceNumber,
          expected_pickup_time: st.expectedPickupTime,
          status: st.status || "Active",
        })
        .select("id")
        .single();
      if (error) console.warn("Stop insert warn:", st.stopName, error.message);
      if (inserted?.id) stopUuidByLocalId.set(st.stopId, inserted.id);
    }
  }

  // 3. Profiles (Users + password overrides)
  const users = readTable(mockDb, "Users");
  for (const u of users) {
    const authId = (u["Auth ID"] || "").toLowerCase();
    const ov = passwordOverrides[authId];
    const { error } = await sb.from("profiles").upsert(
      {
        user_code: u["User ID"],
        name: u["Name"],
        role: u["Role"],
        auth_id: authId,
        password_hash: ov?.passwordHash || u["Password Hash"],
        force_password_change: Boolean(ov?.forcePasswordChange),
        route_id: routeIdByCode.get(u["Route"]) || null,
        route_code: u["Route"] || "",
        vehicle_code: u["Vehicle ID"] || "",
        student_code: u["Student ID"] || "",
        status: u["Status"] || "Active",
      },
      { onConflict: "user_code" }
    );
    if (error) console.warn("Profile upsert warn:", authId, error.message);
  }

  // 4. Vehicles
  const vehicles = readTable(mockDb, "Vehicles");
  for (const v of vehicles) {
    const { error } = await sb.from("vehicles").upsert(
      {
        vehicle_code: v["Vehicle ID"],
        vehicle_number: v["Vehicle Number"],
        route_id: routeIdByCode.get(v["Route"]) || null,
        route_code: v["Route"] || "",
        capacity: Number(v["Capacity"] || 40),
        driver_code: v["Driver ID"] || "",
        status: v["Status"] || "Active",
        date_added: v["Date Added"] || new Date().toISOString().slice(0, 10),
      },
      { onConflict: "vehicle_code" }
    );
    if (error) console.warn("Vehicle upsert warn:", v["Vehicle ID"], error.message);
  }

  // 5. Drivers
  const drivers = readTable(mockDb, "Drivers");
  for (const d of drivers) {
    const { error } = await sb.from("drivers").upsert(
      {
        driver_code: d["Driver ID"],
        name: d["Name"],
        phone: d["Phone"],
        license_info: d["License Info"] || "",
        vehicle_code: d["Vehicle ID"] || "",
        route_id: routeIdByCode.get(d["Route"]) || null,
        route_code: d["Route"] || "",
        status: d["Status"] || "Active",
      },
      { onConflict: "driver_code" }
    );
    if (error) console.warn("Driver upsert warn:", d["Driver ID"], error.message);
  }

  // 6. Students + pickup stop & hosteler meta
  const students = readTable(mockDb, "Students");
  for (const s of students) {
    const meta = studentMeta[s["Student ID"]] || {};
    const { error } = await sb.from("students").upsert(
      {
        student_code: s["Student ID"],
        name: s["Name"],
        class_course: s["Class/Course"] || "",
        route_id: routeIdByCode.get(s["Route"]) || null,
        route_code: s["Route"] || "",
        default_vehicle_code: s["Default Vehicle"] || "",
        pickup_stop_id: meta.pickupStopId ? stopUuidByLocalId.get(meta.pickupStopId) || null : null,
        contact: s["Contact"] || "",
        is_regular_hosteler: Boolean(meta.isRegularHosteler),
        status: s["Status"] || "Active",
      },
      { onConflict: "student_code" }
    );
    if (error) console.warn("Student upsert warn:", s["Student ID"], error.message);
  }

  const { data: dbStudents } = await sb.from("students").select("id, student_code, route_id, pickup_stop_id");
  const studentMap = new Map((dbStudents || []).map((s) => [s.student_code, s]));
  const { data: dbDrivers } = await sb.from("drivers").select("id, driver_code");
  const driverMap = new Map((dbDrivers || []).map((d) => [d.driver_code, d.id]));

  // 7. Bookings
  const bookings = readTable(mockDb, "Bookings");
  for (const b of bookings) {
    const st = studentMap.get(b["Student ID"]);
    if (!st) continue;
    await sb.from("bookings").upsert(
      {
        booking_code: b["Booking ID"],
        travel_date: b["Travel Date"],
        student_id: st.id,
        route_id: st.route_id,
        default_vehicle_code: b["Default Vehicle"] || "",
        booking_status: b["Booking Status"] || "Booked",
      },
      { onConflict: "student_id,travel_date" }
    );
  }

  // 8. DailyOperations & VehicleDailyStatus & Attendance
  for (const op of readTable(mockDb, "DailyOperations")) {
    const st = studentMap.get(op["Student ID"]);
    if (!st) continue;
    await sb.from("daily_operations").upsert(
      {
        op_date: op["Date"],
        student_id: st.id,
        default_vehicle_code: op["Default Vehicle"] || "",
        operational_vehicle_code: op["Operational Vehicle"] || "",
        clubbed: op["Clubbed"] === "TRUE" || op["Clubbed"] === "true",
        changed_by: op["Changed By"] || "",
        reason: op["Reason"] || "",
      },
      { onConflict: "op_date,student_id" }
    );
  }

  for (const vs of readTable(mockDb, "VehicleDailyStatus")) {
    await sb.from("vehicle_daily_status").upsert(
      {
        status_date: vs["Date"],
        vehicle_code: vs["Vehicle"],
        status: vs["Status"],
        reason: vs["Reason"] || "",
        updated_by: vs["Updated By"] || "",
      },
      { onConflict: "status_date,vehicle_code" }
    );
  }

  for (const a of readTable(mockDb, "Attendance")) {
    const st = studentMap.get(a["Student ID"]);
    if (!st) continue;
    await sb.from("attendance").upsert(
      {
        attendance_code: a["Attendance ID"],
        attendance_date: a["Date"],
        student_id: st.id,
        student_name: a["Student Name"],
        route_id: st.route_id,
        pickup_stop_id: st.pickup_stop_id,
        default_vehicle_code: a["Default Vehicle"] || "",
        operational_vehicle_code: a["Operational Vehicle"] || "",
        vehicle_code: a["Vehicle"] || "",
        marked_by_user_id: a["Driver"] || "",
        status: a["Status"],
        absence_reason: a["Absence Reason"] || "",
      },
      { onConflict: "student_id,attendance_date" }
    );
  }

  // 9. Coordinators
  for (const c of saitmState.coordinators || []) {
    const st = studentMap.get(c.studentId);
    const rtId = routeIdByCode.get(c.route);
    if (!st || !rtId) continue;
    await sb.from("coordinator_assignments").upsert(
      {
        student_id: st.id,
        route_id: rtId,
        assigned_by: c.assignedBy || "sync",
        status: c.status || "Active",
      },
      { onConflict: "student_id,route_id" }
    );
  }

  // 10. Driver Permissions
  for (const p of saitmState.driverPermissions || []) {
    const dId = driverMap.get(p.driverId);
    const rtId = routeIdByCode.get(p.route);
    if (!dId || !rtId) continue;
    await sb.from("driver_attendance_permissions").insert({
      driver_id: dId,
      route_id: rtId,
      permission_type: p.permissionType,
      single_date: p.singleDate || null,
      allowed_dates: p.allowedDates || [],
      active: Boolean(p.active),
      granted_by: p.grantedBy || "sync",
      notes: p.notes || "",
    });
  }

  // 11. Calendar Rules & Overrides
  for (const r of saitmState.calendarRules || []) {
    await sb.from("calendar_rules").insert({
      rule_type: r.ruleType,
      day_of_week: r.dayOfWeek ?? null,
      target_date: r.targetDate ?? null,
      reason: r.reason,
      active: Boolean(r.active),
      created_by: r.createdBy || "sync",
    });
  }
  for (const o of saitmState.calendarOverrides || []) {
    await sb.from("calendar_overrides").upsert(
      {
        target_date: o.targetDate,
        override_type: o.overrideType,
        reason: o.reason || "",
        expires_at: o.expiresAt || null,
        created_by: o.createdBy || "sync",
      },
      { onConflict: "target_date" }
    );
  }

  // 12. Exam Periods
  for (const ep of saitmState.examPeriods || []) {
    await sb.from("exam_periods").insert({
      name: ep.name,
      start_date: ep.startDate,
      end_date: ep.endDate,
      active: Boolean(ep.active),
      description: ep.description || "",
      created_by: ep.createdBy || "sync",
    });
  }

  console.log("\nLocal -> Supabase sync completed!");
  console.log(`  Routes:     ${routes.length}`);
  console.log(`  Stops:      ${stops.length}`);
  console.log(`  Users:      ${users.length}`);
  console.log(`  Vehicles:   ${vehicles.length}`);
  console.log(`  Drivers:    ${drivers.length}`);
  console.log(`  Students:   ${students.length}`);
  console.log(`  Bookings:   ${bookings.length}`);
  console.log(`  Rules:      ${(saitmState.calendarRules || []).length}`);
  console.log(`  Overrides:  ${(saitmState.calendarOverrides || []).length}`);
  console.log(`  Exams:      ${(saitmState.examPeriods || []).length}`);
}

main().catch((err) => {
  console.error("Sync failed:", err);
  process.exit(1);
});
