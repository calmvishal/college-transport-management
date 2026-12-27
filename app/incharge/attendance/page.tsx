"use client";

import NavBar from "@/components/NavBar";
import AttendanceWorkspace from "@/components/AttendanceWorkspace";

export default function InchargeAttendancePage() {
  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <AttendanceWorkspace title="Route Attendance (Stop-Ordered)" />
      </main>
    </div>
  );
}
