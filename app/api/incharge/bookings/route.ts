import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { requireRole } from "@/lib/apiAuth";
import {
  bulkCreateBookingsForDate,
  getAllStudents,
  getBookingsForDate,
} from "@/lib/repository";
import { dbAddSaitmAudit } from "@/lib/supabaseSaitmStore";

const bodySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be yyyy-MM-dd."),
  studentIds: z.array(z.string().min(1)).min(1).max(200),
});

/** POST /api/incharge/bookings — Route Incharge books one or multiple students
 * for a selected date in a single batch operation. Skips already-booked
 * students and only accepts active students on the incharge's route. */
export async function POST(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please select a valid date and at least one student.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { date } = parsed.data;
  const uniqueIds = Array.from(new Set(parsed.data.studentIds));

  const [allStudents, existingBookings] = await Promise.all([
    getAllStudents(),
    getBookingsForDate(date),
  ]);

  const routeStudents = new Map(
    allStudents
      .filter((s) => s.route === session.user.route && s.status === "Active")
      .map((s) => [s.studentId, s])
  );
  const alreadyBooked = new Set(existingBookings.map((b) => b.studentId));

  const actor = session.user.name || session.user.id;
  const timestamp = new Date().toISOString();

  const toCreate = uniqueIds
    .filter((id) => routeStudents.has(id) && !alreadyBooked.has(id))
    .map((id) => {
      const st = routeStudents.get(id)!;
      return {
        bookingId: uuid(),
        studentId: st.studentId,
        defaultVehicleId: st.defaultVehicleId,
        reason: "Booked by Route Incharge",
        changedBy: actor,
        timestamp,
      };
    });

  if (toCreate.length === 0) {
    return NextResponse.json(
      {
        error: "Selected student(s) are already booked or not active on your route.",
        bookedCount: 0,
        skippedCount: uniqueIds.length,
      },
      { status: 409 }
    );
  }

  const bookedStudentIds = await bulkCreateBookingsForDate(date, toCreate);

  await dbAddSaitmAudit(
    actor,
    "INCHARGE_BULK_BOOK",
    "Booking",
    `${date}:${session.user.route}`,
    "",
    `Booked ${bookedStudentIds.length} student(s): ${bookedStudentIds.slice(0, 10).join(", ")}${
      bookedStudentIds.length > 10 ? "…" : ""
    }`
  );

  return NextResponse.json({
    success: true,
    date,
    bookedCount: bookedStudentIds.length,
    skippedCount: uniqueIds.length - bookedStudentIds.length,
    bookedStudentIds,
  });
}
