import "server-only";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import type { SheetName } from "./sheets";
import { todayKey, addDays } from "./dateUtils";

/**
 * Local JSON-backed mock store matching the exact Google Sheets schema in
 * scripts/setupSheets.ts and scripts/seedDemoData.ts.
 *
 * Enabled only when USE_LOCAL_MOCK=true in .env.local so the app can run
 * locally without Google Sheets credentials.
 */

const SHEET_HEADERS: Record<SheetName, string[]> = {
  Users: ["User ID", "Name", "Role", "Auth ID", "Password Hash", "Route", "Vehicle ID", "Student ID", "Status"],
  Students: ["Student ID", "Name", "Class/Course", "Route", "Default Vehicle", "Contact", "Status"],
  Vehicles: ["Vehicle ID", "Vehicle Number", "Route", "Capacity", "Driver ID", "Status", "Date Added"],
  Drivers: ["Driver ID", "Name", "Phone", "License Info", "Vehicle ID", "Route", "Status"],
  Bookings: ["Booking ID", "Travel Date", "Student ID", "Default Vehicle", "Booking Status", "Timestamp"],
  DailyOperations: [
    "Date",
    "Student ID",
    "Default Vehicle",
    "Operational Vehicle",
    "Clubbed",
    "Changed By",
    "Changed At",
    "Reason",
  ],
  VehicleDailyStatus: ["Date", "Vehicle", "Status", "Reason", "Updated By", "Updated At"],
  Attendance: [
    "Attendance ID",
    "Date",
    "Student ID",
    "Student Name",
    "Default Vehicle",
    "Operational Vehicle",
    "Vehicle",
    "Driver",
    "Status",
    "Absence Reason",
    "Timestamp",
  ],
  ClubbingHistory: [
    "Date",
    "Student ID",
    "Student Name",
    "From Vehicle",
    "To Vehicle",
    "Changed By",
    "Timestamp",
    "Reason",
  ],
  AuditLog: ["Timestamp", "Actor", "Action", "Entity", "Entity ID", "Old Value", "New Value"],
  NonWorkingDays: ["Date", "Reason", "Marked By", "Marked At"],
};

type SheetTable = {
  headers: string[];
  rows: string[][];
};

type MockDb = Record<SheetName, SheetTable>;

const DB_FILE = path.join(process.cwd(), ".local-mock-db.json");

function buildInitialDb(): MockDb {
  const ROUTE = "Route 15";
  const inchargePass = bcrypt.hashSync("change-me-locally", 10);

  return {
    Users: {
      headers: [...SHEET_HEADERS.Users],
      rows: [
        // Seeded Route Incharge account
        ["USR-INCHARGE1", "Vishal", "incharge", "vishal@saitm.ac.in", inchargePass, ROUTE, "", "", "Active"],
      ],
    },
    Vehicles: { headers: [...SHEET_HEADERS.Vehicles], rows: [] },
    Drivers: { headers: [...SHEET_HEADERS.Drivers], rows: [] },
    Students: { headers: [...SHEET_HEADERS.Students], rows: [] },
    Bookings: { headers: [...SHEET_HEADERS.Bookings], rows: [] },
    DailyOperations: { headers: [...SHEET_HEADERS.DailyOperations], rows: [] },
    VehicleDailyStatus: { headers: [...SHEET_HEADERS.VehicleDailyStatus], rows: [] },
    Attendance: { headers: [...SHEET_HEADERS.Attendance], rows: [] },
    ClubbingHistory: { headers: [...SHEET_HEADERS.ClubbingHistory], rows: [] },
    AuditLog: { headers: [...SHEET_HEADERS.AuditLog], rows: [] },
    NonWorkingDays: { headers: [...SHEET_HEADERS.NonWorkingDays], rows: [] },
  };
}

const globalForMock = globalThis as typeof globalThis & { __collegeTransportMockDb?: MockDb };

function loadDb(): MockDb {
  if (globalForMock.__collegeTransportMockDb) {
    return globalForMock.__collegeTransportMockDb;
  }

  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as MockDb;
      globalForMock.__collegeTransportMockDb = parsed;
      return parsed;
    }
  } catch {
    // Fall through to fresh seed if file is unreadable or invalid
  }

  const db = buildInitialDb();
  globalForMock.__collegeTransportMockDb = db;
  saveDb(db);
  return db;
}

function saveDb(db: MockDb): void {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
  } catch {
    // Keep operating in memory if disk write fails
  }
}

function rowsToObjects(table: SheetTable): Record<string, string>[] {
  return table.rows
    .filter((row) => row.some((cell) => cell !== undefined && cell !== ""))
    .map((row) => {
      const obj: Record<string, string> = {};
      table.headers.forEach((header, i) => {
        obj[header] = row[i] !== undefined ? String(row[i]) : "";
      });
      return obj;
    });
}

export function mockReadSheet(sheetName: SheetName): Record<string, string>[] {
  const db = loadDb();
  return rowsToObjects(db[sheetName]);
}

export function mockBatchReadSheets<T extends SheetName>(
  sheetNames: T[]
): Record<T, Record<string, string>[]> {
  const db = loadDb();
  const result = {} as Record<T, Record<string, string>[]>;
  for (const name of sheetNames) {
    result[name] = rowsToObjects(db[name]);
  }
  return result;
}

export function mockAppendRow(sheetName: SheetName, values: (string | number)[]): void {
  const db = loadDb();
  db[sheetName].rows.push(values.map((v) => String(v)));
  saveDb(db);
}

export function mockAppendRows(sheetName: SheetName, rows: (string | number)[][]): void {
  if (rows.length === 0) return;
  const db = loadDb();
  for (const row of rows) {
    db[sheetName].rows.push(row.map((v) => String(v)));
  }
  saveDb(db);
}

export function mockFindRowNumber(
  sheetName: SheetName,
  matchColumn: string,
  matchValue: string
): { rowNumber: number; headers: string[]; row: string[] } | null {
  const db = loadDb();
  const table = db[sheetName];
  const colIndex = table.headers.indexOf(matchColumn);
  if (colIndex === -1) return null;

  for (let i = 0; i < table.rows.length; i++) {
    if ((table.rows[i][colIndex] || "") === matchValue) {
      return { rowNumber: i + 2, headers: [...table.headers], row: [...table.rows[i]] };
    }
  }
  return null;
}

export function mockUpdateRowByKey(
  sheetName: SheetName,
  matchColumn: string,
  matchValue: string,
  patch: Record<string, string | number>
): boolean {
  const db = loadDb();
  const table = db[sheetName];
  const colIndex = table.headers.indexOf(matchColumn);
  if (colIndex === -1) return false;

  for (let i = 0; i < table.rows.length; i++) {
    if ((table.rows[i][colIndex] || "") === matchValue) {
      const newRow = [...table.rows[i]];
      while (newRow.length < table.headers.length) newRow.push("");
      for (const [key, value] of Object.entries(patch)) {
        const idx = table.headers.indexOf(key);
        if (idx !== -1) newRow[idx] = String(value);
      }
      table.rows[i] = newRow;
      saveDb(db);
      return true;
    }
  }
  return false;
}

export function mockUpdateRowByCompositeKey(
  sheetName: SheetName,
  matchColumnA: string,
  matchValueA: string,
  matchColumnB: string,
  matchValueB: string,
  patch: Record<string, string | number>
): boolean {
  const db = loadDb();
  const table = db[sheetName];
  const colA = table.headers.indexOf(matchColumnA);
  const colB = table.headers.indexOf(matchColumnB);
  if (colA === -1 || colB === -1) return false;

  for (let i = 0; i < table.rows.length; i++) {
    if ((table.rows[i][colA] || "") === matchValueA && (table.rows[i][colB] || "") === matchValueB) {
      const newRow = [...table.rows[i]];
      while (newRow.length < table.headers.length) newRow.push("");
      for (const [key, value] of Object.entries(patch)) {
        const idx = table.headers.indexOf(key);
        if (idx !== -1) newRow[idx] = String(value);
      }
      table.rows[i] = newRow;
      saveDb(db);
      return true;
    }
  }
  return false;
}

export function mockFindRowByCompositeKey(
  sheetName: SheetName,
  matchColumnA: string,
  matchValueA: string,
  matchColumnB: string,
  matchValueB: string
): Record<string, string> | null {
  const rows = mockReadSheet(sheetName);
  return rows.find((r) => r[matchColumnA] === matchValueA && r[matchColumnB] === matchValueB) || null;
}

export function mockDeleteRowByKey(
  sheetName: SheetName,
  matchColumn: string,
  matchValue: string
): boolean {
  const db = loadDb();
  const table = db[sheetName];
  const colIndex = table.headers.indexOf(matchColumn);
  if (colIndex === -1) return false;

  const idx = table.rows.findIndex((row) => (row[colIndex] || "") === matchValue);
  if (idx === -1) return false;
  table.rows.splice(idx, 1);
  saveDb(db);
  return true;
}
