import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import { addCourse, deleteCourse, listCourses } from "@/lib/courses";
import { dbAddSaitmAudit } from "@/lib/supabaseSaitmStore";

/** GET /api/courses — returns the configured course dropdown options. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const result = await listCourses();
  return NextResponse.json(result);
}

const addSchema = z.object({
  name: z.string().trim().min(1, "Course name is required.").max(80),
});

/** POST /api/courses — Route Incharge adds a course option. */
export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json().catch(() => null);
  const parsed = addSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please enter a valid course name." },
      { status: 400 }
    );
  }

  try {
    const course = await addCourse(
      parsed.data.name,
      session.user.name || session.user.id
    );
    await dbAddSaitmAudit(
      session.user.name || session.user.id,
      "CREATE",
      "Course",
      course.id,
      "",
      course.name
    );
    return NextResponse.json({ success: true, course });
  } catch (err: any) {
    const msg: string = err?.message || "Failed to add course.";
    const missingTable = err?.code === "42P01" || err?.code === "PGRST205";
    return NextResponse.json(
      {
        error: missingTable
          ? "Please run supabase/migrations/006_courses.sql in Supabase SQL Editor first."
          : msg,
      },
      { status: msg.includes("already exists") ? 409 : 500 }
    );
  }
}

const deleteSchema = z.object({
  id: z.string().min(1),
});

/** DELETE /api/courses — Route Incharge removes a course option. */
export async function DELETE(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json().catch(() => null);
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Course id is required." }, { status: 400 });
  }

  try {
    const ok = await deleteCourse(parsed.data.id);
    if (!ok) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }
    await dbAddSaitmAudit(
      session.user.name || session.user.id,
      "DELETE",
      "Course",
      parsed.data.id,
      "",
      "Deleted course option"
    );
    return NextResponse.json({ success: true });
  } catch (err: any) {
    const msg: string = err?.message || "Failed to delete course.";
    const missingTable = err?.code === "42P01" || err?.code === "PGRST205";
    return NextResponse.json(
      {
        error: missingTable
          ? "Please run supabase/migrations/006_courses.sql in Supabase SQL Editor first."
          : msg,
      },
      { status: 500 }
    );
  }
}
