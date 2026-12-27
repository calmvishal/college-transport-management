import "server-only";
import { getAllDrivers } from "./repository";
import { getCoordinatorRoutesForStudent, listDriverPermissions } from "./saitmStore";

/**
 * Server-side authorization helpers for:
 *  - Student Coordinator route-scoped access
 *  - Driver Attendance Permissions (permanent / single_day / specified_days)
 */

export function canStudentCoordinateRoute(studentId: string, routeCode: string): boolean {
  if (!studentId || !routeCode) return false;
  return getCoordinatorRoutesForStudent(studentId).includes(routeCode);
}

export async function canDriverMarkAttendance(params: {
  driverIdOrUserId: string;
  vehicleId: string;
  routeCode: string;
  date: string;
}): Promise<{ allowed: boolean; reason: string; permissionType?: string }> {
  const { driverIdOrUserId, vehicleId, routeCode, date } = params;

  const drivers = await getAllDrivers();
  const matchedDriver = drivers.find(
    (d) =>
      d.driverId === driverIdOrUserId ||
      (vehicleId && d.vehicleId === vehicleId)
  );

  if (!matchedDriver || matchedDriver.status !== "Active") {
    return { allowed: false, reason: "Driver record not active." };
  }

  const perms = listDriverPermissions(routeCode).filter(
    (p) => p.active && p.driverId === matchedDriver.driverId
  );

  for (const p of perms) {
    if (p.permissionType === "permanent") {
      return { allowed: true, reason: "Permanent permission active.", permissionType: "permanent" };
    }
    if (p.permissionType === "single_day" && p.singleDate === date) {
      return {
        allowed: true,
        reason: `Single-day permission active for ${date}.`,
        permissionType: "single_day",
      };
    }
    if (p.permissionType === "specified_days" && p.allowedDates.includes(date)) {
      return {
        allowed: true,
        reason: `Specified-days permission active for ${date}.`,
        permissionType: "specified_days",
      };
    }
  }

  return {
    allowed: false,
    reason: `No active attendance permission granted for ${date}. Contact the Route Incharge.`,
  };
}
