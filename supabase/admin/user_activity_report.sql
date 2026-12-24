-- Run as a project administrator in Supabase SQL Editor. The source tables
-- are inaccessible to browser roles, including authenticated.
with report_date as (
  select (statement_timestamp() at time zone 'UTC')::date as today
)
select
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(u.raw_user_meta_data ->> 'name'), '')
  ) as user_name,
  u.email,
  a.last_active_at,
  d.total_active_days,
  d.active_days_last_7,
  d.active_days_last_30
from auth.users u
cross join report_date
left join public.user_activity a on a.user_id = u.id
cross join lateral (
  select
    count(*) as total_active_days,
    count(*) filter (where active_day between today - 6 and today) as active_days_last_7,
    count(*) filter (where active_day between today - 29 and today) as active_days_last_30
  from public.user_daily_activity
  where user_id = u.id
) d
order by a.last_active_at desc nulls last, u.id;
