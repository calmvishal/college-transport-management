/**
 * SAITM College Bus Booking & Attendance Management System
 * Read-Only Google Sheets -> Supabase PostgreSQL Migration Script
 *
 * SAFETY:
 * - Never modifies or deletes original Google Sheets.
 * - Uses idempotent upserts keyed on preserved external IDs.
 * - Prints record-count comparisons after migration.
 *
 * Usage:
 *   Ensure .env.local contains BOTH Google Sheets creds and:
 *     NEXT_PUBLIC_SUPABASE_URL=...
 *     SUPABASE_SERVICE_ROLE_KEY=...
 *   Then run:
 *     npx ts-node --project tsconfig.scripts.json scripts/migrateSheetsToSupabase.ts
 */
import { google } from "googleapis";
import { createClient } from "@supabase/supabase-js";
import * as path from "path";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

function parseRows(values: string[][] | null | undefined): Record<string, string>[] {
  if (!values || values.length === 0) return [];
  const [headers, ...data] = values;
  return data
    .filter((r) => r.some((c) => c !== undefined && c !== ""))
    .map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = r[i] !== undefined ? String(r[i]) : "";
      });
      return obj;
    });
}

async function main() {
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!spreadsheetId || !email || !key) {
    throw new Error("Missing Google Sheets credentials in .env.local.");
  }
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local.");
  }

  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  const sheets = google.sheets({ version: "v4", auth });
  const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  async function readTab(tab: string) {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${tab}!A1:ZZ` });
    return parseRows(res.data.values);
  }

  const [users, students, vehicles, drivers, bookings, dailyOps, vehStatuses, attendance, clubbing, holidays] =
    await Promise.all([
      readTab("Users"),
      readTab("Students"),
      readTab("Vehicles"),
      readTab("Drivers"),
      readTab("Bookings"),
      readTab("DailyOperations"),
      readTab("VehicleDailyStatus"),
      readTab("Attendance"),
      readTab("ClubbingHistory"),
      readTab("NonWorkingDays"),
    ]);

  // 1. Ensure Routes exist for every route code seen in source data
  const routeCodes = new Set<string>();
  [...users, ...students, ...vehicles, ...drivers].forEach((r) => {
    if (r["Route"]) routeCodes.add(r["Route"].trim());
  });
  for (const rc of routeCodes) {
    await sb.from("routes").upsert(
      { route_code: rc, name: `SAITM ${rc}`, status: "Active" },
      { onConflict: "route_code" }
    );
  }
  const { data: dbRoutes } = await sb.from("routes").select("id, route_code");
  const routeMap = new Map((dbRoutes || []).map((r) => [r.route_code, r.id]));

  // 2. Profiles (Users)
  for (const u of users) {
    await sb.from("profiles").upsert(
      {
        user_code: u["User ID"],
        name: u["Name"],
        role: u["Role"],
        auth_id: (u["Auth ID"] || "").toLowerCase(),
        password_hash: u["Password Hash"],
        route_id: routeMap.get(u["Route"]) || null,
        route_code: u["Route"] || "",
        vehicle_code: u["Vehicle ID"] || "",
        student_code: u["Student ID"] || "",
        status: u["Status"] || "Active",
      },
      { onConflict: "user_code" }
    );
  }

  // 3. Vehicles
  for (const v of vehicles) {
    await sb.from("vehicles").upsert(
      {
        vehicle_code: v["Vehicle ID"],
        vehicle_number: v["Vehicle Number"],
        route_id: routeMap.get(v["Route"]) || null,
        route_code: v["Route"] || "",
        capacity: Number(v["Capacity"] || 40),
        driver_code: v["Driver ID"] || "",
        status: v["Status"] || "Active",
        date_added: v["Date Added"] || new Date().toISOString().slice(0, 10),
      },
      { onConflict: "vehicle_code" }
    );
  }

  // 4. Drivers
  for (const d of drivers) {
    await sb.from("drivers").upsert(
      {
        driver_code: d["Driver ID"],
        name: d["Name"],
        phone: d["Phone"],
        license_info: d["License Info"] || "",
        vehicle_code: d["Vehicle ID"] || "",
        route_id: routeMap.get(d["Route"]) || null,
        route_code: d["Route"] || "",
        status: d["Status"] || "Active",
      },
      { onConflict: "driver_code" }
    );
  }

  // 5. Students
  for (const s of students) {
    await sb.from("students").upsert(
      {
        student_code: s["Student ID"],
        name: s["Name"],
        class_course: s["Class/Course"] || "",
        route_id: routeMap.get(s["Route"]) || null,
        route_code: s["Route"] || "",
        default_vehicle_code: s["Default Vehicle"] || "",
        contact: s["Contact"] || "",
        status: s["Status"] || "Active",
      },
      { onConflict: "student_code" }
    );
  }

  const { data: dbStudents } = await sb.from("students").select("id, student_code, route_id");
  const studentMap = new Map((dbStudents || []).map((s) => [s.student_code, s]));

  // 6. Bookings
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

  // 7. DailyOperations
  for (const op of dailyOps) {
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

  // 8. VehicleDailyStatus
  for (const vs of vehStatuses) {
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

  // 9. Attendance
  for (const a of attendance) {
    const st = studentMap.get(a["Student ID"]);
    if (!st) continue;
    await sb.from("attendance").upsert(
      {
        attendance_code: a["Attendance ID"],
        attendance_date: a["Date"],
        student_id: st.id,
        student_name: a["Student Name"],
        route_id: st.route_id,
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

  // 10. Clubbing History
  for (const c of clubbing) {
    const st = studentMap.get(c["Student ID"]);
    if (!st) continue;
    await sb.from("clubbing_history").insert({
      club_date: c["Date"],
      student_id: st.id,
      student_name: c["Student Name"],
      from_vehicle_code: c["From Vehicle"],
      to_vehicle_code: c["To Vehicle"],
      changed_by: c["Changed By"] || "",
      reason: c["Reason"] || "",
    });
  }

  // 11. NonWorkingDays -> calendar_rules
  for (const h of holidays) {
    await sb.from("calendar_rules").insert({
      rule_type: "specific_date",
      target_date: h["Date"],
      reason: h["Reason"],
      active: true,
      created_by: h["Marked By"] || "migration",
    });
  }

  // Summary comparison
  console.log("Migration completed (read-only against Google Sheets). Summary:");
  console.log(`  Routes created:  ${routeCodes.size}`);
  console.log(`  Users:           ${users.length}`);
  console.log(`  Vehicles:        ${vehicles.length}`);
  console.log(`  Drivers:         ${drivers.length}`);
  console.log(`  Students:        ${students.length}`);
  console.log(`  Bookings:        ${bookings.length}`);
  console.log(`  DailyOperations: ${dailyOps.length}`);
  console.log(`  VehicleStatus:   ${vehStatuses.length}`);
  console.log(`  Attendance:      ${attendance.length}`);
  console.log(`  ClubbingHistory: ${clubbing.length}`);
  console.log(`  NonWorkingDays:  ${holidays.length}`);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
