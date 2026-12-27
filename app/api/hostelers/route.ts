import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import { getAllStudents } from "@/lib/repository";
import {
  dbAddSaitmAudit,
  dbGetAllStudentMeta,
  dbListStops,
  dbSetStudentMeta,
} from "@/lib/supabaseSaitmStore";

export async function GET() {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const [students, metaMap, stops] = await Promise.all([
    getAllStudents(),
    dbGetAllStudentMeta(),
    dbListStops(session.user.route),
  ]);
  const stopMap = new Map(stops.map((s) => [s.stopId, s]));

  const rows = students
    .filter((s) => s.route === session.user.route)
    .map((s) => {
      const m = metaMap[s.studentId] || {};
      const stop = m.pickupStopId ? stopMap.get(m.pickupStopId) : undefined;
      return {
        studentId: s.studentId,
        name: s.name,
        classCourse: s.classCourse,
        pickupStopName: stop?.stopName || "Unassigned",
        isRegularHosteler: Boolean(m.isRegularHosteler),
        status: s.status,
      };
    });

  return NextResponse.json({ students: rows });
}

const patchSchema = z.object({
  studentId: z.string().min(1),
  isRegularHosteler: z.boolean(),
});

export async function PATCH(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const students = await getAllStudents();
  const student = students.find((s) => s.studentId === parsed.data.studentId && s.route === session.user.route);
  if (!student) return NextResponse.json({ error: "Student not found on your route." }, { status: 404 });

  await dbSetStudentMeta(student.studentId, { isRegularHosteler: parsed.data.isRegularHosteler });
  await dbAddSaitmAudit(
    session.user.name || session.user.id,
    "UPDATE_HOSTELER",
    "Student",
    student.studentId,
    "",
    `isRegularHosteler=${parsed.data.isRegularHosteler}`
  );
  return NextResponse.json({ success: true });
}
