"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import clsx from "clsx";

const INCHARGE_LINKS = [
  { href: "/incharge/dashboard", label: "Dashboard" },
  { href: "/incharge/attendance", label: "Attendance" },
  { href: "/incharge/routes", label: "Routes & Stops" },
  { href: "/incharge/calendar", label: "Calendar" },
  { href: "/incharge/exams", label: "Exams" },
  { href: "/incharge/clubbing", label: "Clubbing" },
  { href: "/incharge/students", label: "Students" },
  { href: "/incharge/drivers", label: "Drivers" },
  { href: "/incharge/vehicles", label: "Vehicles" },
  { href: "/incharge/coordinators", label: "Coordinators" },
  { href: "/incharge/driver-permissions", label: "Driver Perms" },
  { href: "/incharge/hostelers", label: "Hostelers" },
  { href: "/incharge/reports", label: "Reports" },
  { href: "/incharge/audit-logs", label: "Audit Logs" },
];

export default function NavBar() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const role = session?.user?.role;
  const isCoordinator = ((session?.user?.coordinatorRoutes || []) as string[]).length > 0;

  let links: { href: string; label: string }[] = [];
  if (role === "student") {
    links = [{ href: "/student", label: "My Bus" }];
    if (isCoordinator) links.push({ href: "/coordinator", label: "Coordinator" });
    links.push({ href: "/profile", label: "Account" });
  } else if (role === "driver") {
    links = [
      { href: "/driver", label: "Attendance" },
      { href: "/profile", label: "Account" },
    ];
  } else if (role === "incharge") {
    links = [...INCHARGE_LINKS, { href: "/profile", label: "Account" }];
  }

  return (
    <nav className="sticky top-0 z-30 border-b border-brand-700 bg-brand-500 text-white shadow-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-2.5">
        <Link href="/" className="flex items-center gap-2.5">
          <img
            src="/saitm-crest.png"
            alt="SAITM Crest"
            className="h-9 w-9 rounded-full border border-accent-200 bg-white object-contain p-0.5"
          />
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-wide text-white">SAITM Transport</div>
            <div className="text-[10px] font-medium text-accent-100">
              St. Andrews Group of Institutions
            </div>
          </div>
        </Link>

        {/* Desktop compact links for student/driver; drawer for dense incharge menu */}
        <div className="hidden items-center gap-1 whitespace-nowrap lg:flex">
          {links.slice(0, role === "incharge" ? 6 : links.length).map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={clsx(
                "shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium transition",
                pathname === link.href
                  ? "bg-white text-brand-700"
                  : "text-brand-50 hover:bg-brand-600"
              )}
            >
              {link.label}
            </Link>
          ))}
          {role === "incharge" && (
            <button
              onClick={() => setOpen((o) => !o)}
              className="shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-accent-100 hover:bg-brand-600"
            >
              More ▾
            </button>
          )}
          {session && (
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="ml-1 shrink-0 whitespace-nowrap rounded-md border border-brand-300/60 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-600"
            >
              Sign out
            </button>
          )}
        </div>

        {/* Mobile / tablet hamburger */}
        <button
          className="rounded-md p-2 text-white hover:bg-brand-600 lg:hidden"
          onClick={() => setOpen((o) => !o)}
          aria-label="Toggle navigation menu"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M3 6h18M3 12h18M3 18h18" />}
          </svg>
        </button>
      </div>

      {/* Expandable drawer (mobile + desktop 'More' for Incharge) */}
      {open && (
        <div className="border-t border-brand-600 bg-brand-600 px-4 py-3">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className={clsx(
                  "rounded-lg px-3 py-2 text-sm font-medium transition",
                  pathname === link.href
                    ? "bg-white text-brand-700"
                    : "text-brand-50 hover:bg-brand-700"
                )}
              >
                {link.label}
              </Link>
            ))}
          </div>
          {session && (
            <div className="mx-auto mt-3 flex max-w-7xl items-center justify-between border-t border-brand-500 pt-2.5">
              <span className="text-xs text-accent-100">
                {session.user.name} ({session.user.role}
                {isCoordinator ? " · coordinator" : ""})
              </span>
              <button
                onClick={() => signOut({ callbackUrl: "/login" })}
                className="rounded-lg bg-brand-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-900"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
