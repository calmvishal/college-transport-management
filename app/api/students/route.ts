import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import {
  createStudent,
  createUser,
  getAllStudents,
  getAllUsers,
  getStudentById,
  getUserByAuthId,
  recordAudit,
  updateStudent,
  updateUserByStudentId,
} from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbGetAllStudentMeta,
  dbListStops,
  dbSetPasswordOverride,
  dbSetStudentMeta,
} from "@/lib/supabaseSaitmStore";

export async function GET() {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const [students, users, metaMap, stops] = await Promise.all([
    getAllStudents(),
    getAllUsers(),
    dbGetAllStudentMeta(),
    dbListStops(session.user.route),
  ]);
  const stopById = new Map(stops.map((s) => [s.stopId, s]));
  const emailByStudentId = new Map(
    users.filter((u) => u.role === "student" && u.studentId).map((u) => [u.studentId, u.authId])
  );

  const enriched = students
    .filter((s) => s.route === session.user.route)
    .map((s) => {
      const m = metaMap[s.studentId] || {};
      const stop = m.pickupStopId ? stopById.get(m.pickupStopId) : undefined;
      return {
        ...s,
        email: emailByStudentId.get(s.studentId) || "",
        pickupStopId: m.pickupStopId || "",
        pickupStopName: stop?.stopName || "",
        stopSequence: stop?.sequenceNumber || null,
        expectedPickupTime: stop?.expectedPickupTime || "",
        isRegularHosteler: Boolean(m.isRegularHosteler),
      };
    });

  return NextResponse.json({ students: enriched });
}

const createSchema = z.object({
  name: z.string().min(1),
  classCourse: z.string().min(1),
  defaultVehicleId: z.string().min(1),
  contact: z.string().optional().default(""),
  pickupStopId: z.string().optional(),
  isRegularHosteler: z.boolean().optional(),
  email: z.string().email("Please enter a valid login email.").optional().or(z.literal("")),
  useDefaultPassword: z.boolean().optional().default(true),
  password: z.string().optional().default(""),
});

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }

  const { pickupStopId, isRegularHosteler, email, useDefaultPassword, password, ...base } = parsed.data;
  const cleanEmail = (email || "").trim().toLowerCase();

  if (cleanEmail) {
    const existingUser = await getUserByAuthId(cleanEmail);
    if (existingUser) {
      return NextResponse.json(
        { error: `A login account with email "${cleanEmail}" already exists.` },
        { status: 409 }
      );
    }
    const chosenPassword = useDefaultPassword ? "student123" : password.trim();
    if (chosenPassword.length < 6) {
      return NextResponse.json({ error: "Custom password must be at least 6 characters." }, { status: 400 });
    }
  }

  const studentId = `STU-${uuid().slice(0, 8).toUpperCase()}`;
  await createStudent({
    studentId,
    status: "Active",
    route: session.user.route,
    pickupStopId: pickupStopId || undefined,
    isRegularHosteler: Boolean(isRegularHosteler),
    ...base,
  });

  if (pickupStopId !== undefined || isRegularHosteler !== undefined) {
    await dbSetStudentMeta(studentId, { pickupStopId, isRegularHosteler });
  }

  if (cleanEmail) {
    const chosenPassword = useDefaultPassword ? "student123" : password.trim();
    const passwordHash = await bcrypt.hash(chosenPassword, 10);
    await createUser({
      userId: `USR-${uuid().slice(0, 8).toUpperCase()}`,
      name: base.name,
      role: "student",
      authId: cleanEmail,
      passwordHash,
      route: session.user.route,
      vehicleId: "",
      studentId,
      status: "Active",
    });
  }

  await recordAudit(
    session.user.name || session.user.id,
    "CREATE",
    "Student",
    studentId,
    "",
    JSON.stringify({ ...base, route: session.user.route, pickupStopId, isRegularHosteler, loginEmail: cleanEmail || undefined })
  );
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "CREATE",
    "Student",
    studentId,
    "",
    `${base.name}${cleanEmail ? ` (login: ${cleanEmail})` : ""}`
  );

  return NextResponse.json({
    success: true,
    studentId,
    loginCreated: !!cleanEmail,
    loginEmail: cleanEmail || null,
  });
}

const updateSchema = z.object({
  studentId: z.string().min(1),
  name: z.string().min(1).optional(),
  classCourse: z.string().min(1).optional(),
  defaultVehicleId: z.string().optional(),
  contact: z.string().optional(),
  status: z.enum(["Active", "Inactive"]).optional(),
  pickupStopId: z.string().optional(),
  isRegularHosteler: z.boolean().optional(),
  email: z.string().email("Please enter a valid login email.").optional().or(z.literal("")),
  useDefaultPassword: z.boolean().optional().default(false),
  newPassword: z.string().optional().default(""),
  forcePasswordChange: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const {
    studentId,
    pickupStopId,
    isRegularHosteler,
    email,
    useDefaultPassword,
    newPassword,
    forcePasswordChange,
    ...patch
  } = parsed.data;

  const [existing, allUsers] = await Promise.all([
    getStudentById(studentId),
    getAllUsers(),
  ]);
  if (!existing || existing.route !== session.user.route) {
    return NextResponse.json({ error: "Student not found on your route." }, { status: 404 });
  }

  const linkedUser = allUsers.find((u) => u.role === "student" && u.studentId === studentId);
  const cleanEmail = email !== undefined ? email.trim().toLowerCase() : undefined;
  const trimmedNewPass = newPassword.trim();
  const wantsPasswordChange = useDefaultPassword || trimmedNewPass.length > 0;

  if (wantsPasswordChange && !useDefaultPassword && trimmedNewPass.length < 6) {
    return NextResponse.json(
      { error: "New password must be at least 6 characters." },
      { status: 400 }
    );
  }

  // Validate email uniqueness if changing or adding login email
  if (cleanEmail) {
    const conflict = allUsers.find(
      (u) => u.authId.toLowerCase() === cleanEmail && u.studentId !== studentId
    );
    if (conflict) {
      return NextResponse.json(
        { error: `A login account with email "${cleanEmail}" already exists.` },
        { status: 409 }
      );
    }
  }

  if (Object.keys(patch).length > 0) {
    const updated = await updateStudent(studentId, patch);
    if (!updated) return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  if (pickupStopId !== undefined || isRegularHosteler !== undefined) {
    await dbSetStudentMeta(studentId, { pickupStopId, isRegularHosteler });
  }

  let loginUpdated = false;
  let loginCreated = false;
  let passwordUpdated = false;

  const chosenPassword = useDefaultPassword ? "student123" : trimmedNewPass;
  const passwordHash = wantsPasswordChange ? await bcrypt.hash(chosenPassword, 10) : undefined;

  if (linkedUser) {
    const userPatch: {
      name?: string;
      authId?: string;
      passwordHash?: string;
      status?: "Active" | "Inactive";
      forcePasswordChange?: boolean;
    } = {};
    if (patch.name !== undefined && patch.name !== linkedUser.name) {
      userPatch.name = patch.name;
    }
    if (cleanEmail && cleanEmail !== linkedUser.authId.toLowerCase()) {
      userPatch.authId = cleanEmail;
    }
    if (patch.status !== undefined && patch.status !== linkedUser.status) {
      userPatch.status = patch.status;
    }
    if (passwordHash) {
      userPatch.passwordHash = passwordHash;
      userPatch.forcePasswordChange = Boolean(forcePasswordChange);
      passwordUpdated = true;
    } else if (forcePasswordChange !== undefined) {
      userPatch.forcePasswordChange = Boolean(forcePasswordChange);
    }

    if (Object.keys(userPatch).length > 0) {
      await updateUserByStudentId(studentId, userPatch);
      loginUpdated = true;
      // Keep local mock password overrides aligned with the updated account
      if (passwordHash) {
        const targetAuthId = userPatch.authId || linkedUser.authId;
        await dbSetPasswordOverride(targetAuthId, passwordHash, Boolean(forcePasswordChange));
      }
    }
  } else if (cleanEmail) {
    // Student didn't have a login account yet — create one now
    const finalHash = passwordHash || (await bcrypt.hash("student123", 10));
    await createUser({
      userId: `USR-${uuid().slice(0, 8).toUpperCase()}`,
      name: patch.name || existing.name,
      role: "student",
      authId: cleanEmail,
      passwordHash: finalHash,
      route: session.user.route,
      vehicleId: "",
      studentId,
      status: patch.status || existing.status,
    });
    loginCreated = true;
    passwordUpdated = true;
  }

  // Never log plain-text passwords in audit entries
  const auditSummary = JSON.stringify({
    ...patch,
    pickupStopId,
    isRegularHosteler,
    ...(cleanEmail ? { email: cleanEmail } : {}),
    ...(passwordUpdated ? { passwordUpdated: true } : {}),
    ...(loginCreated ? { loginCreated: true } : {}),
  });

  await recordAudit(session.user.name || session.user.id, "UPDATE", "Student", studentId, "", auditSummary);
  await dbAddSaitmAudit(session.user.name || session.user.id, "UPDATE", "Student", studentId, "", auditSummary);

  return NextResponse.json({
    success: true,
    loginUpdated,
    loginCreated,
    passwordUpdated,
  });
}
