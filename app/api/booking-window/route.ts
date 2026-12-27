import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/apiAuth";
import {
  evaluateBookingWindow,
  getBookingWindowStatus,
  saveBookingWindowConfig,
} from "@/lib/bookingWindow";
import { dbAddSaitmAudit } from "@/lib/supabaseSaitmStore";

/** GET /api/booking-window — returns current booking time limit config and
 * live IST open/closed status. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  const status = await getBookingWindowStatus();
  return NextResponse.json(status);
}

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const updateSchema = z.object({
  enabled: z.boolean(),
  startTime: z.string().regex(timeRegex, "startTime must be HH:mm (24-hour)."),
  endTime: z.string().regex(timeRegex, "endTime must be HH:mm (24-hour)."),
});

/** PUT /api/booking-window — Route Incharge enables/disables or updates the
 * daily booking start & cutoff times (Asia/Kolkata). */
export async function PUT(req: Request) {
  const session = await requireRole(["incharge"]);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide valid HH:mm start and cutoff times.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const saved = await saveBookingWindowConfig({
      enabled: parsed.data.enabled,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      updatedBy: session.user.name || session.user.id,
    });

    await dbAddSaitmAudit(
      session.user.name || session.user.id,
      "UPDATE",
      "BookingWindow",
      "default",
      "",
      `enabled=${saved.enabled}, ${saved.startTime}–${saved.endTime} IST`
    );

    return NextResponse.json({
      success: true,
      ...evaluateBookingWindow(saved),
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        error:
          err?.message?.includes("booking_settings")
            ? "Please run supabase/migrations/005_booking_window.sql in Supabase SQL Editor first."
            : err?.message || "Failed to save booking window.",
      },
      { status: 500 }
    );
  }
}
