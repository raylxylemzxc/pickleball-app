-- Move opening hours from venue-wide records to each court. Existing venue
-- schedules are copied to every court so the migration preserves availability.
begin;

alter table public.courts
  add column if not exists schedule_repeats_weekly boolean not null default false;

create table if not exists public.court_weekly_hours (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  unique (court_id, weekday),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  )
);

create table if not exists public.court_weekly_overrides (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete cascade,
  week_start date not null,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (court_id, week_start, weekday),
  check (extract(dow from week_start) = 0),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  )
);

create index if not exists court_weekly_overrides_range_idx
  on public.court_weekly_overrides(court_id, week_start);

-- Preserve the old shared schedule by copying it to each existing court.
insert into public.court_weekly_hours (court_id, weekday, opens_at, closes_at, is_closed)
select c.id, h.weekday, h.opens_at, h.closes_at, h.is_closed
from public.courts c
join public.venue_weekly_hours h on h.venue_id = c.venue_id
join public.venues v on v.id = c.venue_id and v.schedule_repeats_weekly
on conflict (court_id, weekday) do nothing;

insert into public.court_weekly_overrides (court_id, week_start, weekday, opens_at, closes_at, is_closed)
select c.id, h.week_start, h.weekday, h.opens_at, h.closes_at, h.is_closed
from public.courts c
join public.venue_weekly_overrides h on h.venue_id = c.venue_id
on conflict (court_id, week_start, weekday) do nothing;

update public.courts c
set schedule_repeats_weekly = v.schedule_repeats_weekly
from public.venues v
where v.id = c.venue_id;

-- This deployment has one verified owner and one venue, with courts beneath it.
create unique index if not exists venues_single_owner_idx on public.venues(owner_id);

alter table public.court_weekly_hours enable row level security;
alter table public.court_weekly_overrides enable row level security;

create policy "court hours at published venues are public" on public.court_weekly_hours
  for select to anon, authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );
create policy "approved owners manage own court hours" on public.court_weekly_hours
  for all to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  ) with check (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  );

create policy "court overrides at published venues are public" on public.court_weekly_overrides
  for select to anon, authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );
create policy "approved owners manage own court overrides" on public.court_weekly_overrides
  for all to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  ) with check (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  );

grant select on public.court_weekly_hours, public.court_weekly_overrides to anon, authenticated;
grant insert, update, delete on public.court_weekly_hours, public.court_weekly_overrides to authenticated;

-- Booking validation reads the selected court's schedule, including its own
-- weekly overrides and recurrence setting.
create or replace function public.create_booking(
  p_court_id uuid,
  p_service_date date,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  player uuid := auth.uid();
  court_row record;
  service_date date;
  service_week_start date;
  service_weekday smallint;
  open_time time;
  close_time time;
  is_closed boolean;
  local_start timestamp;
  local_end timestamp;
  opens_at timestamp;
  closes_at timestamp;
  booking_id uuid;
  rate integer;
  hours integer;
begin
  if player is null then raise exception 'Sign in before booking a court.'; end if;
  if p_service_date is null or p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'Choose a valid start and end time.';
  end if;
  if extract(epoch from (p_ends_at - p_starts_at))::integer % 3600 <> 0
    or extract(minute from p_starts_at at time zone 'Asia/Manila') <> 0
    or extract(second from p_starts_at at time zone 'Asia/Manila') <> 0
    or extract(minute from p_ends_at at time zone 'Asia/Manila') <> 0
    or extract(second from p_ends_at at time zone 'Asia/Manila') <> 0 then
    raise exception 'Bookings must use whole-hour time ranges.';
  end if;
  if p_starts_at <= now() then raise exception 'Choose a future time.'; end if;

  select c.id, c.venue_id, c.hourly_rate_php, c.schedule_repeats_weekly
    into court_row
    from public.courts c join public.venues v on v.id = c.venue_id
   where c.id = p_court_id and c.is_active and v.status = 'published';
  if not found then raise exception 'This court is not currently available for booking.'; end if;

  local_start := p_starts_at at time zone 'Asia/Manila';
  local_end := p_ends_at at time zone 'Asia/Manila';
  service_date := p_service_date;
  service_week_start := service_date - extract(dow from service_date)::integer;
  service_weekday := extract(dow from service_date)::smallint;

  select o.opens_at, o.closes_at, o.is_closed into open_time, close_time, is_closed
    from public.court_weekly_overrides o
   where o.court_id = p_court_id and o.week_start = service_week_start and o.weekday = service_weekday;
  if not found then
    if not court_row.schedule_repeats_weekly then
      raise exception 'The court has no published schedule for this week.';
    end if;
    select h.opens_at, h.closes_at, h.is_closed into open_time, close_time, is_closed
      from public.court_weekly_hours h where h.court_id = p_court_id and h.weekday = service_weekday;
    if not found then raise exception 'The court has no published hours for this day.'; end if;
  end if;

  if is_closed or open_time is null or close_time is null then raise exception 'The court is closed on this date.'; end if;
  opens_at := service_date + open_time;
  closes_at := service_date + close_time;
  if close_time <= open_time then closes_at := closes_at + interval '1 day'; end if;
  if local_start < opens_at or local_end > closes_at then
    raise exception 'The selected time is outside the court opening hours.';
  end if;
  if exists (select 1 from public.court_blocks b where b.court_id = p_court_id
    and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')) then
    raise exception 'The selected time is blocked by the court.';
  end if;

  hours := extract(epoch from (p_ends_at - p_starts_at))::integer / 3600;
  rate := court_row.hourly_rate_php;
  begin
    insert into public.bookings (
      court_id, player_id, starts_at, ends_at, hourly_rate_php,
      total_amount_php, reservation_fee_php, status, payment_status
    ) values (p_court_id, player, p_starts_at, p_ends_at, rate, rate * hours, 0, 'confirmed', 'not_required')
    returning id into booking_id;
  exception when exclusion_violation then
    raise exception 'That time was just booked. Please choose another available time.';
  end;
  return booking_id;
end;
$$;

revoke all on function public.create_booking(uuid, date, timestamptz, timestamptz) from public, anon;
grant execute on function public.create_booking(uuid, date, timestamptz, timestamptz) to authenticated;

-- The per-court copies are now authoritative; remove the obsolete venue-wide
-- schedule storage and repeat flag so there is only one source of truth.
drop table public.venue_weekly_overrides;
drop table public.venue_weekly_hours;
alter table public.venues drop column if exists schedule_repeats_weekly;

notify pgrst, 'reload schema';
commit;
