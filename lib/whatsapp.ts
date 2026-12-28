import "server-only";
import type { AttendanceNoteRecord, StudentDailyView } from "@/types";
import { formatDisplayDate } from "./dateUtils";

/**
 * Generates the exact SAITM WhatsApp attendance share message from persisted
 * attendance records ordered by route stop sequence.
 *
 * Format mandated by spec:
 *   SAITM Route 15 Attendance
 *
 *   Date: 28 December 2026
 *   Total Students: 35
 *   Hosteler: 4
 *
 *   1. Student Name
 *   2. Student Name (Hosteler)
 */
export function buildWhatsAppAttendanceMessage(params: {
  routeName: string;
  date: string;
  orderedViews: StudentDailyView[];
  notesByStudent: Map<string, AttendanceNoteRecord>;
  includeAbsentSection?: boolean;
}): { text: string; whatsappUrl: string; totalPresent: number; hostelerCount: number } {
  const { routeName, date, orderedViews, notesByStudent, includeAbsentSection = false } = params;

  const presentList = orderedViews.filter((s) => s.attendance === "Present");
  const absentList = orderedViews.filter(
    (s) => s.attendance === "Absent - Student" || s.attendance === "Absent - Vehicle Not Sent"
  );

  const isHosteler = (s: StudentDailyView) => {
    const note = notesByStudent.get(s.studentId);
    return Boolean(s.isRegularHosteler || note?.noteType === "single_day_hosteler");
  };

  const hostelerCount = presentList.filter(isHosteler).length;
  const headerRoute = routeName.toUpperCase().startsWith("SAITM") ? routeName : `SAITM ${routeName}`;

  const lines: string[] = [
    `${headerRoute} Attendance`,
    "",
    `Date: ${formatDisplayDate(date)}`,
    `Total Students: ${presentList.length}`,
    `Hosteler: ${hostelerCount}`,
    "",
  ];

  if (presentList.length === 0) {
    lines.push("No students marked Present.");
  } else {
    presentList.forEach((s, idx) => {
      const tag = isHosteler(s) ? " (Hosteler)" : "";
      lines.push(`${idx + 1}. ${s.studentName}${tag}`);
    });
  }

  if (includeAbsentSection && absentList.length > 0) {
    lines.push("");
    lines.push(`Absent (${absentList.length}):`);
    absentList.forEach((s, idx) => {
      const reason = s.attendance === "Absent - Vehicle Not Sent" ? " — Vehicle Not Sent" : "";
      lines.push(`${idx + 1}. ${s.studentName}${reason}`);
    });
  }

  const text = lines.join("\n");
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  return { text, whatsappUrl, totalPresent: presentList.length, hostelerCount };
}
