-- Weekly schedules are one-time by default. Owners can explicitly opt into recurrence.
alter table public.venues
  add column if not exists schedule_repeats_weekly boolean not null default false;

-- Preserve existing venues' published hours for the current week as a one-time schedule.
insert into public.venue_weekly_overrides (venue_id, week_start, weekday, opens_at, closes_at, is_closed)
select
  hours.venue_id,
  (date_trunc('week', (now() at time zone 'Asia/Manila')::date + 1)::date - 1),
  hours.weekday,
  hours.opens_at,
  hours.closes_at,
  hours.is_closed
from public.venue_weekly_hours as hours
on conflict (venue_id, week_start, weekday) do nothing;
