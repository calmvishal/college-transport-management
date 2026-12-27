import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { getAllDrivers } from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbGrantDriverPermission,
  dbListDriverPermissions,
  dbRevokeDriverPermission,
} from "@/lib/supabaseSaitmStore";

export async function GET() {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const [drivers, rawPerms] = await Promise.all([
    getAllDrivers(),
    dbListDriverPermissions(session.user.route),
  ]);
  const routeDrivers = drivers.filter((d) => d.route === session.user.route);
  const driverMap = new Map(routeDrivers.map((d) => [d.driverId, d]));

  const permissions = rawPerms.map((p) => ({
    ...p,
    driverName: driverMap.get(p.driverId)?.name || p.driverId,
  }));

  return NextResponse.json({ permissions, drivers: routeDrivers });
}

const createSchema = z.object({
  driverId: z.string().min(1),
  permissionType: z.enum(["permanent", "single_day", "specified_days"]),
  singleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  allowedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  notes: z.string().optional().default(""),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const drivers = await getAllDrivers();
  const driver = drivers.find((d) => d.driverId === parsed.data.driverId && d.route === session.user.route);
  if (!driver) return NextResponse.json({ error: "Driver not found on your route." }, { status: 404 });

  if (parsed.data.permissionType === "single_day" && !parsed.data.singleDate) {
    return NextResponse.json({ error: "singleDate is required for single_day permission." }, { status: 400 });
  }
  if (
    parsed.data.permissionType === "specified_days" &&
    (!parsed.data.allowedDates || parsed.data.allowedDates.length === 0)
  ) {
    return NextResponse.json({ error: "At least one date is required for specified_days permission." }, { status: 400 });
  }

  const perm = await dbGrantDriverPermission({
    driverId: driver.driverId,
    route: session.user.route,
    permissionType: parsed.data.permissionType,
    singleDate: parsed.data.singleDate,
    allowedDates: parsed.data.allowedDates,
    grantedBy: session.user.name || session.user.id,
    notes: parsed.data.notes,
  });

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "GRANT_DRIVER_PERMISSION",
    "DriverPermission",
    perm.permissionId,
    "",
    `${driver.name}: ${perm.permissionType} (${perm.allowedDates.join(", ") || "permanent"})`
  );

  return NextResponse.json({ success: true, permission: perm });
}

const revokeSchema = z.object({ permissionId: z.string().min(1) });

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = revokeSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const ok = await dbRevokeDriverPermission(parsed.data.permissionId, session.user.name || session.user.id);
  if (!ok) return NextResponse.json({ error: "Permission not found." }, { status: 404 });

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "REVOKE_DRIVER_PERMISSION",
    "DriverPermission",
    parsed.data.permissionId
  );
  return NextResponse.json({ success: true });
}
