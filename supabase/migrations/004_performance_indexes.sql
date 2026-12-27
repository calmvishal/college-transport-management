-- ============================================================================
-- SAITM College Bus Booking & Attendance Management System
-- Migration 004: Performance Composite Indexes (Optional / Safe / Idempotent)
-- ============================================================================
-- Run manually in Supabase SQL Editor when approved. Does NOT modify data.
-- ============================================================================

-- Fast per-date booking lookups (daily dashboard, attendance roster, batch exam checks)
create index if not exists idx_bookings_travel_date_status
  on public.bookings(travel_date, booking_status);

-- Fast per-date operational vehicle lookups (clubbing + driver roster)
create index if not exists idx_daily_ops_date_vehicle
  on public.daily_operations(op_date, operational_vehicle_code);

-- Fast per-date vehicle sent/not-sent lookup
create index if not exists idx_vehicle_daily_status_date
  on public.vehicle_daily_status(status_date);

-- Fast per-date attendance lookup
create index if not exists idx_attendance_date_route
  on public.attendance(attendance_date, route_id);

-- Fast single-day notes lookup
create index if not exists idx_attendance_notes_date_route
  on public.attendance_notes(note_date, route_id);

-- Fast active coordinator lookups
create index if not exists idx_coordinator_student_active
  on public.coordinator_assignments(student_id)
  where status = 'Active';

-- Fast active calendar rules lookup
create index if not exists idx_calendar_rules_active
  on public.calendar_rules(rule_type, active)
  where active = true;

-- Fast active exam period lookup
create index if not exists idx_exam_periods_active_end
  on public.exam_periods(end_date)
  where active = true;

-- Analyze tables so PostgreSQL query planner uses the new indexes immediately
analyze public.bookings;
analyze public.daily_operations;
analyze public.vehicle_daily_status;
analyze public.attendance;
analyze public.route_stops;
analyze public.students;
