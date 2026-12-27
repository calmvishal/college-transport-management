import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { dbAddSaitmAudit, dbReorderStops } from "@/lib/supabaseSaitmStore";

const schema = z.object({
  routeCode: z.string().optional(),
  orderedStopIds: z.array(z.string()).min(1),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload.", details: parsed.error.flatten() }, { status: 400 });
  }

  const routeCode = parsed.data.routeCode || session.user.route;
  const stops = await dbReorderStops(routeCode, parsed.data.orderedStopIds);

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "REORDER",
    "RouteStops",
    routeCode,
    "",
    stops.map((s) => `${s.sequenceNumber}:${s.stopName}`).join(" -> ")
  );

  return NextResponse.json({ success: true, stops });
}
