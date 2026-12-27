-- ============================================================================
-- SAITM College Bus Booking & Attendance Management System
-- Migration 005: Configurable Daily Booking Time Window (Start & Cutoff IST)
-- ============================================================================
-- Run manually in Supabase SQL Editor when approved.
-- ============================================================================

create table if not exists public.booking_settings (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default false,
  start_time text not null default '06:00',  -- 24h HH:mm in Asia/Kolkata (IST)
  end_time text not null default '22:00',    -- 24h HH:mm in Asia/Kolkata (IST)
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.booking_settings enable row level security;

grant all privileges on table public.booking_settings to service_role;

insert into public.booking_settings (id, enabled, start_time, end_time, updated_by)
values (1, false, '06:00', '22:00', 'system')
on conflict (id) do nothing;
