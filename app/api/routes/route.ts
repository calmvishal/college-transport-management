import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import {
  dbAddSaitmAudit,
  dbDeleteRoute,
  dbListRoutes,
  dbListStops,
  dbUpsertRoute,
} from "@/lib/supabaseSaitmStore";

export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const allRoutes = await dbListRoutes();
  const scoped =
    session.user.role === "incharge"
      ? allRoutes
      : allRoutes.filter(
          (r) =>
            r.routeCode === session.user.route ||
            (session.user.coordinatorRoutes || []).includes(r.routeCode)
        );

  const routesWithStops = await Promise.all(
    scoped.map(async (r) => ({
      ...r,
      stops: await dbListStops(r.routeCode),
    }))
  );

  return NextResponse.json({ routes: routesWithStops });
}

const routeSchema = z.object({
  routeId: z.string().optional(),
  routeCode: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional().default(""),
  status: z.enum(["Active", "Inactive"]).optional().default("Active"),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = routeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid route payload.", details: parsed.error.flatten() }, { status: 400 });
  }

  const route = await dbUpsertRoute(parsed.data);
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    parsed.data.routeId ? "UPDATE" : "CREATE",
    "Route",
    route.routeId,
    "",
    `${route.routeCode}: ${route.name}`
  );
  return NextResponse.json({ success: true, route });
}

const patchSchema = z.object({
  routeId: z.string().min(1),
  routeCode: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  status: z.enum(["Active", "Inactive"]).optional(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid route update.", details: parsed.error.flatten() }, { status: 400 });
  }

  const route = await dbUpsertRoute(parsed.data);
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "Route",
    route.routeId,
    "",
    `${route.routeCode}: ${route.name}`
  );
  return NextResponse.json({ success: true, route });
}

const deleteSchema = z.object({
  routeId: z.string().min(1),
});

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const res = await dbDeleteRoute(parsed.data.routeId);
  if (!res.ok) return NextResponse.json({ error: "Route not found." }, { status: 404 });

  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "DELETE",
    "Route",
    parsed.data.routeId,
    res.deletedCode || "",
    `Removed route and ${res.removedStops || 0} stop(s)`
  );
  return NextResponse.json({ success: true, removedStops: res.removedStops || 0 });
}
