import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import { getAllUsers, getUserByAuthId } from "@/lib/repository";
import { addSaitmAudit, getPasswordOverride, setPasswordOverride } from "@/lib/saitmStore";

/** GET /api/passwords — Incharge lists student/driver accounts on their route
 * for password reset search (NEVER returns password hashes). */
export async function GET(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim().toLowerCase();

  const users = await getAllUsers();
  const accounts = users
    .filter((u) => u.route === session.user.route && u.role !== "incharge")
    .filter((u) => {
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.authId.toLowerCase().includes(q) ||
        (u.studentId || "").toLowerCase().includes(q) ||
        (u.vehicleId || "").toLowerCase().includes(q)
      );
    })
    .map((u) => {
      const ov = getPasswordOverride(u.authId);
      return {
        userId: u.userId,
        name: u.name,
        role: u.role,
        authId: u.authId,
        studentId: u.studentId,
        vehicleId: u.vehicleId,
        status: u.status,
        forcePasswordChange: ov ? ov.forcePasswordChange : Boolean(u.forcePasswordChange),
      };
    });

  return NextResponse.json({ accounts });
}

const selfChangeSchema = z.object({
  mode: z.literal("self"),
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6, "New password must be at least 6 characters."),
});

const adminResetSchema = z.object({
  mode: z.literal("admin_reset"),
  authId: z.string().min(1),
  newPassword: z.string().min(6).optional(),
  generateTemporary: z.boolean().optional().default(true),
  forcePasswordChange: z.boolean().optional().default(true),
});

const postSchema = z.discriminatedUnion("mode", [selfChangeSchema, adminResetSchema]);

export async function POST(req: Request) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.mode === "self") {
    const authId = session.user.email || "";
    const user = await getUserByAuthId(authId);
    if (!user) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    const ov = getPasswordOverride(user.authId);
    const currentHash = ov ? ov.passwordHash : user.passwordHash;
    const valid = await bcrypt.compare(parsed.data.currentPassword, currentHash);
    if (!valid) {
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
    }

    const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
    setPasswordOverride(user.authId, newHash, false);
    addSaitmAudit(session.user.name || authId, "SELF_PASSWORD_CHANGE", "User", user.userId, "", "");
    return NextResponse.json({ success: true });
  }

  // Administrative reset — strictly Incharge only, same route only
  if (session.user.role !== "incharge") {
    return NextResponse.json({ error: "Only Route Incharge can reset passwords." }, { status: 403 });
  }

  const target = await getUserByAuthId(parsed.data.authId);
  if (!target || target.route !== session.user.route) {
    return NextResponse.json({ error: "User not found on your route." }, { status: 404 });
  }

  const tempPassword =
    parsed.data.newPassword ||
    `SAITM-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const hash = await bcrypt.hash(tempPassword, 10);
  setPasswordOverride(target.authId, hash, parsed.data.forcePasswordChange);

  addSaitmAudit(
    session.user.name || session.user.id,
    "ADMIN_PASSWORD_RESET",
    "User",
    target.userId,
    "",
    `Reset for ${target.authId} (forceChange=${parsed.data.forcePasswordChange})`
  );

  return NextResponse.json({
    success: true,
    authId: target.authId,
    temporaryPassword: tempPassword,
    forcePasswordChange: parsed.data.forcePasswordChange,
  });
}
