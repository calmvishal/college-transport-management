import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { getAllVehicles, setVehicleDailyStatus } from "@/lib/repository";
import { dbAddSaitmAudit } from "@/lib/supabaseSaitmStore";

const statusSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vehicleId: z.string().min(1),
  status: z.enum(["Sent", "Not Sent"]),
  reason: z.string().optional().default(""),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { date, vehicleId, status, reason } = parsed.data;

  // Enforce route-level authorization
  const vehicles = await getAllVehicles();
  const target = vehicles.find((v) => v.vehicleId === vehicleId);
  if (!target || target.route !== session.user.route) {
    return NextResponse.json({ error: "Vehicle not found on your route." }, { status: 404 });
  }

  if (status === "Not Sent" && !reason) {
    return NextResponse.json(
      { error: "A reason is required when marking a vehicle as Not Sent." },
      { status: 400 }
    );
  }

  await setVehicleDailyStatus({
    date,
    vehicleId,
    status,
    reason,
    updatedBy: session.user.name || session.user.id,
    updatedAt: new Date().toISOString(),
  });
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "VehicleStatus",
    `${date}:${vehicleId}`,
    "",
    `${status}${reason ? ` — ${reason}` : ""}`
  );

  return NextResponse.json({ success: true });
}
