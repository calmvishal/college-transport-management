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
} from "@/lib/repository";
import { addSaitmAudit, getAllStudentMeta, listStops, setStudentMeta } from "@/lib/saitmStore";

/** GET /api/students — list students on the incharge's route, enriched with
 * pickup stop, expected pickup time, regular hosteler status, and login email. */
export async function GET() {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const [students, users] = await Promise.all([getAllStudents(), getAllUsers()]);
  const metaMap = getAllStudentMeta();
  const stops = listStops(session.user.route);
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

  const {
    pickupStopId,
    isRegularHosteler,
    email,
    useDefaultPassword,
    password,
    ...base
  } = parsed.data;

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
      return NextResponse.json(
        { error: "Custom password must be at least 6 characters." },
        { status: 400 }
      );
    }
  }

  const studentId = `STU-${uuid().slice(0, 8).toUpperCase()}`;
  await createStudent({
    studentId,
    status: "Active",
    route: session.user.route,
    ...base,
  });

  if (pickupStopId !== undefined || isRegularHosteler !== undefined) {
    setStudentMeta(studentId, { pickupStopId, isRegularHosteler });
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
    JSON.stringify({
      ...base,
      route: session.user.route,
      pickupStopId,
      isRegularHosteler,
      loginEmail: cleanEmail || undefined,
    })
  );
  addSaitmAudit(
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
  name: z.string().optional(),
  classCourse: z.string().optional(),
  defaultVehicleId: z.string().optional(),
  contact: z.string().optional(),
  status: z.enum(["Active", "Inactive"]).optional(),
  pickupStopId: z.string().optional(),
  isRegularHosteler: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { studentId, pickupStopId, isRegularHosteler, ...patch } = parsed.data;

  const existing = await getStudentById(studentId);
  if (!existing || existing.route !== session.user.route) {
    return NextResponse.json({ error: "Student not found on your route." }, { status: 404 });
  }

  if (Object.keys(patch).length > 0) {
    const updated = await updateStudent(studentId, patch);
    if (!updated) {
      return NextResponse.json({ error: "Student not found." }, { status: 404 });
    }
  }

  if (pickupStopId !== undefined || isRegularHosteler !== undefined) {
    setStudentMeta(studentId, { pickupStopId, isRegularHosteler });
  }

  await recordAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "Student",
    studentId,
    "",
    JSON.stringify({ ...patch, pickupStopId, isRegularHosteler })
  );
  addSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE",
    "Student",
    studentId,
    "",
    JSON.stringify({ ...patch, pickupStopId, isRegularHosteler })
  );

  return NextResponse.json({ success: true });
}
