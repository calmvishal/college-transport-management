-- ============================================================================
-- SAITM COLLEGE BUS BOOKING & ATTENDANCE MANAGEMENT SYSTEM
-- Migration 002: Row Level Security (RLS) Policies
-- ============================================================================
-- Security model:
-- All application reads/writes execute through authenticated Next.js API
-- routes using the Supabase service_role key (server-side only, NEVER sent
-- to browsers). Service role bypasses RLS; enabling RLS with NO public
-- policies locks down direct anon/client PostgREST access by default.
-- ============================================================================

alter table public.routes enable row level security;
alter table public.route_stops enable row level security;
alter table public.profiles enable row level security;
alter table public.vehicles enable row level security;
alter table public.drivers enable row level security;
alter table public.students enable row level security;
alter table public.student_route_assignments enable row level security;
alter table public.driver_route_assignments enable row level security;
alter table public.hosteler_records enable row level security;
alter table public.coordinator_assignments enable row level security;
alter table public.driver_attendance_permissions enable row level security;
alter table public.bookings enable row level security;
alter table public.daily_operations enable row level security;
alter table public.vehicle_daily_status enable row level security;
alter table public.clubbing_history enable row level security;
alter table public.attendance enable row level security;
alter table public.attendance_notes enable row level security;
alter table public.calendar_rules enable row level security;
alter table public.calendar_overrides enable row level security;
alter table public.exam_periods enable row level security;
alter table public.exam_period_bookings enable row level security;
alter table public.notification_subscriptions enable row level security;
alter table public.notification_logs enable row level security;
alter table public.audit_logs enable row level security;

-- Explicit grants for server-side service_role access (required on newer Supabase sb_secret_* keys)
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Lock down direct execution of privileged helper RPCs
revoke all on function public.reorder_route_stops(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_route_stops(uuid, uuid[]) to service_role;

-- Explicit read-only note: If you later switch to direct Supabase Auth client
-- queries, add scoped SELECT policies comparing auth.uid() against profiles.id
-- and restrict route mutations exclusively to role = 'incharge'.
