import { NextResponse } from "next/server";
import { requireRole } from "@/lib/apiAuth";
import { dbListSaitmAuditLogs } from "@/lib/supabaseSaitmStore";

export async function GET(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit") || 100), 500);
  return NextResponse.json({ logs: await dbListSaitmAuditLogs(limit) });
}
