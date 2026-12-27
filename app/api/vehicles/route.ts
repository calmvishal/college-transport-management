import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import {
  createVehicle,
  deleteVehicle,
  getAllDrivers,
  getAllStudents,
  getAllVehicles,
  recordAudit,
  updateDriver,
  updateStudent,
  updateVehicle,
} from "@/lib/repository";
import { dbAddSaitmAudit } from "@/lib/supabaseSaitmStore";

/** GET /api/vehicles — scoped to the caller's authorized route. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const vehicles = await getAllVehicles();
  const scoped = session.user.route
    ? vehicles.filter((v) => v.route === session.user.route)
    : [];

  return NextResponse.json({ vehicles: scoped });
}

const createSchema = z.object({
  vehicleNumber: z.string().min(1),
  capacity: z.number().int().positive(),
  driverId: z.string().optional().default(""),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const vehicleId = `VEH-${uuid().slice(0, 8).toUpperCase()}`;
  await createVehicle({
    vehicleId,
    status: "Active",
    dateAdded: new Date().toISOString().slice(0, 10),
    route: session.user.route,
    ...parsed.data,
  });
  await recordAudit(
    session.user.name || session.user.id,
    "CREATE",
    "Vehicle",
    vehicleId,
    "",
    JSON.stringify({ ...parsed.data, route: session.user.route })
  );
  await dbAddSaitmAudit(session.user.name || session.user.id, "CREATE", "Vehicle", vehicleId, "", parsed.data.vehicleNumber);

  return NextResponse.json({ success: true, vehicleId });
}

const updateSchema = z.object({
  vehicleId: z.string().min(1),
  vehicleNumber: z.string().optional(),
  capacity: z.number().int().positive().optional(),
  driverId: z.string().optional(),
  status: z.enum(["Active", "Inactive"]).optional(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { vehicleId, ...patch } = parsed.data;

  // Enforce route-level authorization
  const vehicles = await getAllVehicles();
  const target = vehicles.find((v) => v.vehicleId === vehicleId);
  if (!target || target.route !== session.user.route) {
    return NextResponse.json({ error: "Vehicle not found on your route." }, { status: 404 });
  }

  const updated = await updateVehicle(vehicleId, patch);
  if (!updated) {
    return NextResponse.json({ error: "Vehicle not found." }, { status: 404 });
  }

  await recordAudit(session.user.name || session.user.id, "UPDATE", "Vehicle", vehicleId, "", JSON.stringify(patch));
  await dbAddSaitmAudit(session.user.name || session.user.id, "UPDATE", "Vehicle", vehicleId, "", JSON.stringify(patch));

  return NextResponse.json({ success: true });
}

const deleteSchema = z.object({
  vehicleId: z.string().min(1),
});

/** DELETE /api/vehicles — deletes a vehicle from the incharge's route and
 * safely clears active driver/student vehicle assignments pointing to it
 * (historical booking/attendance/clubbing snapshots remain untouched). */
export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const { vehicleId } = parsed.data;
  const [vehicles, drivers, students] = await Promise.all([
    getAllVehicles(),
    getAllDrivers(),
    getAllStudents(),
  ]);

  const target = vehicles.find((v) => v.vehicleId === vehicleId);
  if (!target || target.route !== session.user.route) {
    return NextResponse.json({ error: "Vehicle not found on your route." }, { status: 404 });
  }

  // Unassign any active driver/student currently referencing the deleted vehicle
  const assignedDrivers = drivers.filter(
    (d) => d.route === session.user.route && d.vehicleId === vehicleId
  );
  for (const d of assignedDrivers) {
    await updateDriver(d.driverId, { vehicleId: "" });
  }

  const assignedStudents = students.filter(
    (s) => s.route === session.user.route && s.defaultVehicleId === vehicleId
  );
  for (const s of assignedStudents) {
    await updateStudent(s.studentId, { defaultVehicleId: "" });
  }

  const deleted = await deleteVehicle(vehicleId);
  if (!deleted) {
    return NextResponse.json({ error: "Vehicle could not be deleted." }, { status: 404 });
  }

  const details = `${target.vehicleNumber} deleted (unassigned ${assignedDrivers.length} driver(s), ${assignedStudents.length} student(s))`;
  await recordAudit(session.user.name || session.user.id, "DELETE", "Vehicle", vehicleId, target.vehicleNumber, details);
  await dbAddSaitmAudit(session.user.name || session.user.id, "DELETE", "Vehicle", vehicleId, target.vehicleNumber, details);

  return NextResponse.json({
    success: true,
    unassignedDrivers: assignedDrivers.length,
    unassignedStudents: assignedStudents.length,
  });
}
