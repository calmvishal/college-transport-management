import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import {
  dbAddSaitmAudit,
  dbCountStudentsAssignedToStop,
  dbCreateStop,
  dbDeleteStop,
  dbListStops,
  dbUpdateStop,
} from "@/lib/supabaseSaitmStore";

export async function GET(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const routeCode = searchParams.get("routeCode") || session.user.route;
  const rawStops = await dbListStops(routeCode);
  const stops = await Promise.all(
    rawStops.map(async (st) => ({
      ...st,
      assignedStudentCount: await dbCountStudentsAssignedToStop(st.stopId),
    }))
  );

  return NextResponse.json({ routeCode, stops });
}

const createSchema = z.object({
  routeCode: z.string().optional(),
  stopName: z.string().min(1),
  expectedPickupTime: z.string().min(1),
  sequenceNumber: z.number().int().positive().optional(),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid stop payload.", details: parsed.error.flatten() }, { status: 400 });
  }

  const routeCode = parsed.data.routeCode || session.user.route;
  const stop = await dbCreateStop({ ...parsed.data, routeCode });
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "CREATE",
    "RouteStop",
    stop.stopId,
    "",
    `${routeCode}: ${stop.stopName} (${stop.expectedPickupTime})`
  );
  return NextResponse.json({ success: true, stop });
}

const updateSchema = z.object({
  stopId: z.string().min(1),
  stopName: z.string().min(1).optional(),
  expectedPickupTime: z.string().min(1).optional(),
  status: z.enum(["Active", "Inactive"]).optional(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload.", details: parsed.error.flatten() }, { status: 400 });
  }

  const { stopId, ...patch } = parsed.data;
  const updated = await dbUpdateStop(stopId, patch);
  if (!updated) return NextResponse.json({ error: "Stop not found." }, { status: 404 });

  await dbAddSaitmAudit(session.user.name || session.user.id, "UPDATE", "RouteStop", stopId, "", JSON.stringify(patch));
  return NextResponse.json({ success: true, stop: updated });
}

const deleteSchema = z.object({
  stopId: z.string().min(1),
  reassignToStopId: z.string().optional().nullable(),
});

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid delete payload.", details: parsed.error.flatten() }, { status: 400 });
  }

  const assignedCount = await dbCountStudentsAssignedToStop(parsed.data.stopId);
  if (assignedCount > 0 && parsed.data.reassignToStopId === undefined) {
    return NextResponse.json(
      {
        error: `${assignedCount} student(s) are assigned to this stop. Provide reassignToStopId (or null to unassign) to safely remove it.`,
        assignedCount,
      },
      { status: 409 }
    );
  }

  const ok = await dbDeleteStop(parsed.data.stopId, parsed.data.reassignToStopId);
  if (!ok) return NextResponse.json({ error: "Stop not found." }, { status: 404 });

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "DELETE",
    "RouteStop",
    parsed.data.stopId,
    "",
    parsed.data.reassignToStopId ? `Reassigned to ${parsed.data.reassignToStopId}` : "Unassigned students"
  );
  return NextResponse.json({ success: true });
}
