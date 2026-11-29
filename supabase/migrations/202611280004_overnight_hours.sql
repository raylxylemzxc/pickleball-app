-- A closing time earlier than opening time means the venue closes the following day.
alter table public.venue_weekly_hours
  drop constraint if exists venue_weekly_hours_check;
alter table public.venue_weekly_hours
  add constraint venue_weekly_hours_valid_range check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  );

alter table public.court_date_hours
  drop constraint if exists court_date_hours_check;
alter table public.court_date_hours
  add constraint court_date_hours_valid_range check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  );
