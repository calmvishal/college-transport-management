import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { getAllStudents } from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbAssignCoordinator,
  dbListCoordinators,
  dbRevokeCoordinator,
} from "@/lib/supabaseSaitmStore";

export async function GET() {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const [students, assignments] = await Promise.all([
    getAllStudents(),
    dbListCoordinators(session.user.route),
  ]);
  const studentMap = new Map(students.map((s) => [s.studentId, s]));

  const enriched = assignments.map((a) => ({
    ...a,
    studentName: studentMap.get(a.studentId)?.name || a.studentId,
    classCourse: studentMap.get(a.studentId)?.classCourse || "",
  }));

  return NextResponse.json({
    coordinators: enriched,
    students: students.filter((s) => s.route === session.user.route && s.status === "Active"),
  });
}

const createSchema = z.object({ studentId: z.string().min(1) });

export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const students = await getAllStudents();
  const student = students.find((s) => s.studentId === parsed.data.studentId && s.route === session.user.route);
  if (!student) return NextResponse.json({ error: "Student not found on your route." }, { status: 404 });

  const assignment = await dbAssignCoordinator(
    student.studentId,
    session.user.route,
    session.user.name || session.user.id
  );
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "ASSIGN_COORDINATOR",
    "Coordinator",
    assignment.assignmentId,
    "",
    `${student.name} -> ${session.user.route}`
  );
  return NextResponse.json({ success: true, assignment });
}

const deleteSchema = z.object({ assignmentId: z.string().min(1) });

export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const ok = await dbRevokeCoordinator(parsed.data.assignmentId);
  if (!ok) return NextResponse.json({ error: "Assignment not found." }, { status: 404 });

  await dbAddSaitmAudit(session.user.name || session.user.id, "REVOKE_COORDINATOR", "Coordinator", parsed.data.assignmentId);
  return NextResponse.json({ success: true });
}
