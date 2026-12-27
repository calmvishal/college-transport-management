-- ============================================================================
-- SAITM College Bus Booking & Attendance Management System
-- Migration 006: Configurable Courses Dropdown List
-- ============================================================================
-- Run manually in Supabase SQL Editor.
-- ============================================================================

create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

alter table public.courses enable row level security;

grant all privileges on table public.courses to service_role;

insert into public.courses (name, created_by)
values
  ('B.Tech CSE', 'system'),
  ('B.Tech AI/ML', 'system'),
  ('B.Tech Data Science', 'system'),
  ('B.Tech ECE', 'system'),
  ('BCA', 'system'),
  ('BBA', 'system'),
  ('B.Pharm', 'system'),
  ('MBA', 'system'),
  ('MCA', 'system')
on conflict (name) do nothing;
