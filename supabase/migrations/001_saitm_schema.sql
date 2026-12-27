-- ============================================================================
-- SAITM COLLEGE BUS BOOKING & ATTENDANCE MANAGEMENT SYSTEM
-- Migration 001: Core Relational PostgreSQL Schema (Supabase Free Plan)
-- ============================================================================
-- Portable PostgreSQL 15+ schema with UUID primary keys, preserved legacy
-- external codes (e.g., STU-RAHUL, DRV-D1, VEH-BUS1), foreign keys, unique
-- constraints, indexes, UTC timestamps, and transactional helper RPCs.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ROUTES & STOPS
-- ----------------------------------------------------------------------------
create table if not exists public.routes (
  id uuid primary key default gen_random_uuid(),
  route_code text unique not null,          -- e.g. 'Route 15' (matches legacy Route text)
  name text not null,                      -- e.g. 'SAITM Route 15'
  description text not null default '',
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.route_stops (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.routes(id) on delete cascade,
  stop_name text not null,
  sequence_number integer not null check (sequence_number > 0),
  expected_pickup_time text not null,      -- e.g. '07:30 AM'
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_route_stops_route_seq
  on public.route_stops(route_id, sequence_number);

-- ----------------------------------------------------------------------------
-- 2. PROFILES (LOGIN ACCOUNTS — compatible with NextAuth Credentials / bcrypt)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_code text unique not null,          -- preserved legacy User ID e.g. USR-INCHARGE1
  name text not null,
  role text not null check (role in ('incharge', 'student', 'driver')),
  auth_id text unique not null,            -- login email or ID (lowercased)
  password_hash text not null,             -- bcrypt hash, never plain text
  route_id uuid references public.routes(id) on delete set null,
  route_code text not null default '',
  vehicle_code text not null default '',
  student_code text not null default '',
  force_password_change boolean not null default false,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. VEHICLES, DRIVERS, STUDENTS
-- ----------------------------------------------------------------------------
create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  vehicle_code text unique not null,       -- e.g. VEH-BUS1
  vehicle_number text not null,            -- e.g. Bus 1
  route_id uuid references public.routes(id) on delete set null,
  route_code text not null default '',
  capacity integer not null check (capacity > 0),
  driver_code text not null default '',
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  date_added date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.drivers (
  id uuid primary key default gen_random_uuid(),
  driver_code text unique not null,        -- e.g. DRV-D1
  name text not null,
  phone text not null,
  license_info text not null default '',
  vehicle_code text not null default '',
  route_id uuid references public.routes(id) on delete set null,
  route_code text not null default '',
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  student_code text unique not null,       -- e.g. STU-RAHUL
  name text not null,
  class_course text not null,
  route_id uuid references public.routes(id) on delete set null,
  route_code text not null default '',
  default_vehicle_code text not null default '',
  pickup_stop_id uuid references public.route_stops(id) on delete set null,
  contact text not null default '',
  is_regular_hosteler boolean not null default false,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_students_route on public.students(route_id);
create index if not exists idx_students_stop on public.students(pickup_stop_id);

-- Normalized assignment history tables
create table if not exists public.student_route_assignments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete restrict,
  stop_id uuid references public.route_stops(id) on delete set null,
  assigned_by text not null default '',
  assigned_at timestamptz not null default now(),
  unique (student_id)
);

create index if not exists idx_student_route_assignments_student
  on public.student_route_assignments(student_id);

create table if not exists public.driver_route_assignments (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete restrict,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  assigned_by text not null default '',
  assigned_at timestamptz not null default now(),
  unique (driver_id)
);

-- ----------------------------------------------------------------------------
-- 4. HOSTELER RECORDS (Audit/history of permanent hosteler status changes)
-- ----------------------------------------------------------------------------
create table if not exists public.hosteler_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  is_regular_hosteler boolean not null,
  reason text not null default '',
  changed_by text not null,
  changed_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 5. COORDINATOR ASSIGNMENTS (Route-scoped; student retains student access)
-- ----------------------------------------------------------------------------
create table if not exists public.coordinator_assignments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete cascade,
  assigned_by text not null,
  assigned_at timestamptz not null default now(),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  unique (student_id, route_id)
);

create index if not exists idx_coordinator_route
  on public.coordinator_assignments(route_id) where status = 'Active';

-- ----------------------------------------------------------------------------
-- 6. DRIVER ATTENDANCE PERMISSIONS
-- ----------------------------------------------------------------------------
create table if not exists public.driver_attendance_permissions (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete cascade,
  permission_type text not null check (permission_type in ('permanent', 'single_day', 'specified_days')),
  single_date date,
  allowed_dates date[] not null default '{}',
  active boolean not null default true,
  granted_by text not null,
  granted_at timestamptz not null default now(),
  revoked_by text,
  revoked_at timestamptz,
  notes text not null default ''
);

create index if not exists idx_driver_perm_driver_active
  on public.driver_attendance_permissions(driver_id, active);

-- ----------------------------------------------------------------------------
-- 7. BOOKINGS, DAILY OPERATIONS (CLUBBING), VEHICLE DAILY STATUS
-- ----------------------------------------------------------------------------
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text unique not null,
  travel_date date not null,
  student_id uuid not null references public.students(id) on delete restrict,
  route_id uuid references public.routes(id) on delete set null,
  default_vehicle_code text not null default '',
  booking_status text not null default 'Booked' check (booking_status in ('Booked', 'Cancelled')),
  exam_period_id uuid,
  created_at timestamptz not null default now(),
  unique (student_id, travel_date)
);

create index if not exists idx_bookings_student_date
  on public.bookings(student_id, travel_date);
create index if not exists idx_bookings_route_date
  on public.bookings(route_id, travel_date);

create table if not exists public.daily_operations (
  id uuid primary key default gen_random_uuid(),
  op_date date not null,
  student_id uuid not null references public.students(id) on delete restrict,
  default_vehicle_code text not null default '',
  operational_vehicle_code text not null default '',
  clubbed boolean not null default false,
  changed_by text not null default '',
  changed_at timestamptz not null default now(),
  reason text not null default '',
  unique (op_date, student_id)
);

create table if not exists public.vehicle_daily_status (
  id uuid primary key default gen_random_uuid(),
  status_date date not null,
  vehicle_code text not null,
  status text not null check (status in ('Sent', 'Not Sent')),
  reason text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  unique (status_date, vehicle_code)
);

create table if not exists public.clubbing_history (
  id uuid primary key default gen_random_uuid(),
  club_date date not null,
  student_id uuid not null references public.students(id) on delete restrict,
  student_name text not null,
  from_vehicle_code text not null,
  to_vehicle_code text not null,
  changed_by text not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 8. SHARED ATTENDANCE & SINGLE-DAY NOTES
-- ----------------------------------------------------------------------------
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  attendance_code text unique not null,
  attendance_date date not null,
  student_id uuid not null references public.students(id) on delete restrict,
  student_name text not null,
  route_id uuid references public.routes(id) on delete set null,
  pickup_stop_id uuid references public.route_stops(id) on delete set null,
  default_vehicle_code text not null default '',
  operational_vehicle_code text not null default '',
  vehicle_code text not null default '',
  marked_by_user_id text not null default '',
  marked_by_name text not null default '',
  marked_by_role text not null default '',
  status text not null check (status in ('Present', 'Absent - Student', 'Absent - Vehicle Not Sent', 'Pending')),
  absence_reason text not null default '',
  manually_added boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (student_id, attendance_date)
);

create index if not exists idx_attendance_student_date
  on public.attendance(student_id, attendance_date);
create index if not exists idx_attendance_route_date
  on public.attendance(route_id, attendance_date);

create table if not exists public.attendance_notes (
  id uuid primary key default gen_random_uuid(),
  note_date date not null,
  student_id uuid not null references public.students(id) on delete restrict,
  route_id uuid references public.routes(id) on delete set null,
  note_type text not null default 'single_day_hosteler'
    check (note_type in ('single_day_hosteler', 'special_pickup', 'temp_route_change', 'other')),
  note_text text not null,
  created_by text not null,
  updated_at timestamptz not null default now(),
  unique (note_date, student_id)
);

-- ----------------------------------------------------------------------------
-- 9. CALENDAR RULES & TEMPORARY WEEKLY OVERRIDES
-- ----------------------------------------------------------------------------
create table if not exists public.calendar_rules (
  id uuid primary key default gen_random_uuid(),
  rule_type text not null check (rule_type in ('weekly_recurring', 'specific_date')),
  day_of_week smallint check (day_of_week between 0 and 6), -- 0=Sunday .. 6=Saturday
  target_date date,
  reason text not null,
  active boolean not null default true,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  check (
    (rule_type = 'weekly_recurring' and day_of_week is not null) or
    (rule_type = 'specific_date' and target_date is not null)
  )
);

create table if not exists public.calendar_overrides (
  id uuid primary key default gen_random_uuid(),
  target_date date unique not null,
  override_type text not null check (override_type in ('enable_booking', 'disable_booking')),
  reason text not null default '',
  week_start date,
  expires_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_calendar_overrides_target_date
  on public.calendar_overrides(target_date);

-- ----------------------------------------------------------------------------
-- 10. EXAM PERIODS & MULTI-DAY BOOKINGS
-- ----------------------------------------------------------------------------
create table if not exists public.exam_periods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date not null,
  end_date date not null,
  active boolean not null default true,
  description text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.exam_period_bookings (
  id uuid primary key default gen_random_uuid(),
  exam_period_id uuid not null references public.exam_periods(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  travel_date date not null,
  created_at timestamptz not null default now(),
  unique (exam_period_id, student_id, travel_date)
);

-- ----------------------------------------------------------------------------
-- 11. PUSH NOTIFICATIONS & LOGS
-- ----------------------------------------------------------------------------
create table if not exists public.notification_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_code text not null,
  student_code text not null default '',
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  enabled boolean not null default true,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.notification_subscriptions(id) on delete set null,
  target_date date not null,
  notification_type text not null default 'daily_7pm_reminder',
  status text not null check (status in ('sent', 'skipped', 'failed', 'expired')),
  detail text not null default '',
  sent_at timestamptz not null default now()
);

create index if not exists idx_notification_logs_target_date
  on public.notification_logs(target_date, notification_type);

-- ----------------------------------------------------------------------------
-- 12. AUDIT LOGS
-- ----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor text not null,
  action text not null,
  entity text not null,
  entity_id text not null default '',
  old_value text not null default '',
  new_value text not null default ''
);

create index if not exists idx_audit_logs_created_at
  on public.audit_logs(created_at desc);

-- ----------------------------------------------------------------------------
-- 13. TRANSACTIONAL RPC HELPERS
-- ----------------------------------------------------------------------------
-- Atomically reorder stops for a route without losing stable stop UUIDs.
create or replace function public.reorder_route_stops(
  p_route_id uuid,
  p_ordered_stop_ids uuid[]
) returns void
language plpgsql
security definer
as $$
declare
  idx integer := 1;
  sid uuid;
begin
  foreach sid in array p_ordered_stop_ids loop
    update public.route_stops
       set sequence_number = idx,
           updated_at = now()
     where id = sid
       and route_id = p_route_id;
    idx := idx + 1;
  end loop;
end;
$$;
