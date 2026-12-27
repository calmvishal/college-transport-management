-- ============================================================================
-- SAITM COLLEGE BUS BOOKING & ATTENDANCE MANAGEMENT SYSTEM
-- Migration 003: Demo Seed Data (Safe / Idempotent via ON CONFLICT DO NOTHING)
-- ============================================================================
-- Note: Replace password hashes using:
--   node -e "console.log(require('bcryptjs').hashSync('yourpass', 10))"
-- Default demo accounts seeded by scripts/migrateSheetsToSupabase.ts or local mock:
--   incharge@example.com / incharge123
--   driver1@example.com  / driver123
--   student1@example.com / student123
-- ============================================================================

insert into public.routes (route_code, name, description, status)
values ('Route 15', 'SAITM Route 15', 'Dharuhera - Hero Chowk - Bhiwadi Mod - Rewari Road - College', 'Active')
on conflict (route_code) do nothing;

-- Seed default Sunday recurring non-working rule
insert into public.calendar_rules (rule_type, day_of_week, reason, active, created_by)
select 'weekly_recurring', 0, 'Sunday (Weekly Off)', true, 'system'
where not exists (
  select 1 from public.calendar_rules
  where rule_type = 'weekly_recurring' and day_of_week = 0
);

-- Seed illustrative stops for Route 15 (only if route has no stops yet)
do $$
declare
  v_route_id uuid;
begin
  select id into v_route_id from public.routes where route_code = 'Route 15' limit 1;
  if v_route_id is not null and not exists (select 1 from public.route_stops where route_id = v_route_id) then
    insert into public.route_stops (route_id, stop_name, sequence_number, expected_pickup_time) values
      (v_route_id, 'Dharuhera Bus Stand', 1, '07:30 AM'),
      (v_route_id, 'Hero Chowk',          2, '07:35 AM'),
      (v_route_id, 'Bhiwadi Mod',         3, '07:42 AM'),
      (v_route_id, 'Rewari Road',         4, '07:50 AM'),
      (v_route_id, 'SAITM Campus',        5, '08:00 AM');
  end if;
end $$;
