"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import NavBar from "@/components/NavBar";
import StatusBadge from "@/components/StatusBadge";
import DateNav from "@/components/DateNav";
import { useToast } from "@/components/ToastProvider";
import { todayKey, nextBookableDateKey, addDays } from "@/lib/dateUtils";

// Lazy-load exam calendar JS only when an exam period is actually active
const ExamBookingCalendar = dynamic(() => import("@/components/ExamBookingCalendar"), {
  ssr: false,
  loading: () => (
    <div className="card animate-pulse py-4 text-center text-xs text-slate-400">
      Loading exam booking calendar…
    </div>
  ),
});

interface StudentStatus {
  date: string;
  isToday: boolean;
  isBookableDay: boolean;
  bookableDate: string;
  routeCode: string;
  routeName: string;
  pickupStopId: string | null;
  pickupStopName: string | null;
  stopSequence: number | null;
  expectedPickupTime: string | null;
  isRegularHosteler: boolean;
  defaultVehicleId: string;
  defaultVehicleNumber: string;
  booked: boolean;
  operationalVehicleId: string | null;
  operationalVehicleNumber: string | null;
  clubbed: boolean;
  vehicleStatus: "Sent" | "Not Sent" | null;
  attendance: string;
  holidayOnBookableDate: string | null;
  isHoliday?: boolean;
  holidayReason?: string;
  bookingWindow?: {
    config: {
      enabled: boolean;
      startTime: string;
      endTime: string;
    };
    currentIstTime: string;
    isOpen: boolean;
    reason: string;
    formattedStart: string;
    formattedEnd: string;
  };
  coordinatorRoutes: string[];
  activeExamPeriods?: { examPeriodId: string }[];
}

interface HistoryBooking {
  bookingId: string;
  travelDate: string;
  vehicleNumber: string;
  bookingStatus: string;
}

export default function StudentPage() {
  const { data: session } = useSession();
  const { showToast } = useToast();
  const [date, setDate] = useState(todayKey());
  const [status, setStatus] = useState<StudentStatus | null>(null);
  const [history, setHistory] = useState<HistoryBooking[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState(false);
  const bookingLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/student/status?date=${date}`);
    if (res.ok) setStatus(await res.json());
    setLoading(false);
  }, [date]);

  const loadHistory = useCallback(async () => {
    const res = await fetch("/api/booking/history");
    if (res.ok) {
      const json = await res.json();
      setHistory(json.bookings || []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (showHistory) loadHistory();
  }, [showHistory, loadHistory]);

  async function handleBook() {
    // Ref guard prevents accidental double-tap POSTs within the same render frame
    if (bookingLock.current) return;
    bookingLock.current = true;
    setBooking(true);
    try {
      const res = await fetch("/api/booking", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        showToast("Booking confirmed.", "success");
        // Immediately reflect server-confirmed booking state without re-fetching dashboard
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                booked: true,
                operationalVehicleId: prev.defaultVehicleId,
                operationalVehicleNumber: prev.defaultVehicleNumber,
                clubbed: false,
                attendance: "Pending",
              }
            : prev
        );
        if (showHistory) loadHistory();
      } else {
        showToast(data.error || "Booking failed.", "error");
        if (res.status === 403 || res.status === 409) {
          load();
        }
      }
    } catch {
      showToast("Network error. Please check your connection and try again.", "error");
    } finally {
      bookingLock.current = false;
      setBooking(false);
    }
  }

  const minViewDate = addDays(todayKey(), -7);
  const maxViewDate = nextBookableDateKey();

  const dayLabel = !status
    ? ""
    : status.isToday
    ? "Today"
    : status.date === status.bookableDate
    ? "Tomorrow"
    : status.date < todayKey()
    ? "Past"
    : "";

  return (
    <div>
      <NavBar />
      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="section-title">Hi, {session?.user?.name}</h1>
            <p className="text-xs text-slate-500">
              St. Andrews Institute of Technology & Management · Transport Portal
            </p>
          </div>
          {status?.coordinatorRoutes && status.coordinatorRoutes.length > 0 && (
            <Link href="/coordinator" className="btn-accent text-xs">
              Open Coordinator Attendance
            </Link>
          )}
        </div>

        {/* MY BUS DETAILS card */}
        {status && (
          <div className="card border-l-4 border-l-brand-500">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-brand-700">
                My Bus Details
              </h2>
              {status.isRegularHosteler && (
                <span className="rounded-full bg-accent-100 px-2.5 py-0.5 text-[11px] font-semibold text-accent-700">
                  Regular Hosteler
                </span>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-[11px] text-slate-500">Route</div>
                <div className="font-semibold text-slate-900">{status.routeName}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Default Vehicle</div>
                <div className="font-semibold text-slate-900">{status.defaultVehicleNumber}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Pickup Stop</div>
                <div className="font-semibold text-slate-900">
                  {status.pickupStopName || "Not assigned yet"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Stop # / Expected Time</div>
                <div className="font-semibold text-brand-700">
                  {status.stopSequence ? `#${status.stopSequence}` : "—"}
                  {status.expectedPickupTime ? ` · ${status.expectedPickupTime}` : ""}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Next-day / Daily status card */}
        <div className="space-y-3">
          <DateNav date={date} onChange={setDate} minDate={minViewDate} maxDate={maxViewDate} />

          {loading || !status ? (
            <div className="card animate-pulse py-8 text-center text-sm text-slate-400">
              Loading transport status…
            </div>
          ) : (
            <div className="card space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {dayLabel}
                </span>
                <span className="font-bold text-slate-900">{status.date}</span>
              </div>

              <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                <span className="text-sm text-slate-600">Booking Status</span>
                <StatusBadge
                  status={
                    status.booked
                      ? "Booked"
                      : status.isHoliday
                      ? "Holiday"
                      : "Not Booked"
                  }
                />
              </div>

              {!status.booked && status.isHoliday && !status.isBookableDay && status.holidayReason && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Holiday: {status.holidayReason}
                </div>
              )}

              {status.booked && (
                <>
                  <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                    <span className="text-sm text-slate-600">Operational Vehicle</span>
                    <span className="font-semibold text-slate-900">
                      {status.operationalVehicleNumber}
                    </span>
                  </div>

                  {status.clubbed && (
                    <div className="rounded-lg bg-purple-50 px-3 py-2 text-xs font-medium text-purple-800">
                      You were clubbed from {status.defaultVehicleNumber} to{" "}
                      {status.operationalVehicleNumber} on {status.date}.
                    </div>
                  )}

                  {status.vehicleStatus && (
                    <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                      <span className="text-sm text-slate-600">Vehicle Status</span>
                      <StatusBadge status={status.vehicleStatus} />
                    </div>
                  )}

                  {status.attendance !== "Not Booked" && status.attendance !== "Pending" && (
                    <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                      <span className="text-sm text-slate-600">Attendance</span>
                      <StatusBadge status={status.attendance} />
                    </div>
                  )}
                </>
              )}

              {status.isBookableDay &&
                !status.booked &&
                (status.holidayOnBookableDate ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                    {status.date} is not bookable ({status.holidayOnBookableDate}).
                  </div>
                ) : status.bookingWindow && !status.bookingWindow.isOpen ? (
                  <div className="space-y-2.5">
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-900">
                      <p className="font-semibold">Booking Window Closed</p>
                      <p className="mt-0.5 text-xs">{status.bookingWindow.reason}</p>
                      <p className="mt-1 text-[11px] text-red-700">
                        Daily window: {status.bookingWindow.formattedStart} –{" "}
                        {status.bookingWindow.formattedEnd} IST (Now:{" "}
                        {status.bookingWindow.currentIstTime} IST)
                      </p>
                    </div>
                    <button
                      className="btn-primary w-full opacity-50"
                      disabled
                      aria-disabled="true"
                    >
                      Booking Closed for {status.date}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {status.bookingWindow?.config.enabled && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                        Booking open today:{" "}
                        <strong>
                          {status.bookingWindow.formattedStart} –{" "}
                          {status.bookingWindow.formattedEnd} IST
                        </strong>
                      </div>
                    )}
                    <button className="btn-primary w-full" onClick={handleBook} disabled={booking}>
                      {booking ? "Booking…" : `Book Bus for Tomorrow (${status.date})`}
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Active Exam Period Multi-Day Booking — only loaded & fetched when active */}
        {status?.activeExamPeriods && status.activeExamPeriods.length > 0 && (
          <ExamBookingCalendar onBooked={() => { load(); if (showHistory) loadHistory(); }} />
        )}

        {/* Booking History (Current + Previous Month) */}
        <div className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-brand-800">
              Booking History (Current & Previous Month)
            </h2>
            <button
              type="button"
              className="text-xs font-semibold text-brand-600 hover:underline"
              onClick={() => setShowHistory((v) => !v)}
            >
              {showHistory ? "Hide" : "Show"}
            </button>
          </div>
          {showHistory && (
            <div className="mt-3 space-y-2">
              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No bookings found for this period.</p>
              ) : (
                history.map((h) => (
                  <div
                    key={h.bookingId}
                    className="flex items-center justify-between rounded-lg border border-stone-100 bg-stone-50 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800">{h.travelDate}</span>
                    <span className="text-slate-600">{h.vehicleNumber}</span>
                    <StatusBadge status={h.bookingStatus} />
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Quick Links: Account & App Install */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Link href="/profile" className="btn-secondary w-full text-center text-sm font-medium">
            Account & Password
          </Link>
          <Link href="/profile" className="btn-primary w-full text-center text-sm font-medium">
            Add App to Home Screen
          </Link>
        </div>
      </main>
    </div>
  );
}
