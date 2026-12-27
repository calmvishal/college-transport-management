"use client";

import { useSession } from "next-auth/react";
import NavBar from "@/components/NavBar";
import AttendanceWorkspace from "@/components/AttendanceWorkspace";

export default function CoordinatorPage() {
  const { data: session } = useSession();
  const routes = (session?.user?.coordinatorRoutes || []) as string[];
  const assignedRoute = routes[0] || session?.user?.route;

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-4xl px-4 py-6">
        <AttendanceWorkspace
          title="Student Coordinator Attendance"
          routeCode={assignedRoute}
        />
      </main>
    </div>
  );
}
