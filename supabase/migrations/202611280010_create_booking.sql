-- Create a confirmed booking only after validating the published court's current schedule.
-- The exclusion constraint on bookings remains the final concurrency guard.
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
  if player is null then
    raise exception 'Sign in before booking a court.';
  end if;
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
  if p_starts_at <= now() then
    raise exception 'Choose a future time.';
  end if;

  select c.id, c.venue_id, c.hourly_rate_php, v.schedule_repeats_weekly
    into court_row
    from public.courts c
    join public.venues v on v.id = c.venue_id
   where c.id = p_court_id
     and c.is_active
     and v.status = 'published';
  if not found then
    raise exception 'This court is not currently available for booking.';
  end if;

  local_start := p_starts_at at time zone 'Asia/Manila';
  local_end := p_ends_at at time zone 'Asia/Manila';
  -- The selected service date keeps overnight sessions tied to the day whose
  -- published hours they use, even when the session starts after midnight.
  service_date := p_service_date;
  service_week_start := service_date - extract(dow from service_date)::integer;
  service_weekday := extract(dow from service_date)::smallint;

  select o.opens_at, o.closes_at, o.is_closed
    into open_time, close_time, is_closed
    from public.venue_weekly_overrides o
   where o.venue_id = court_row.venue_id
     and o.week_start = service_week_start
     and o.weekday = service_weekday;

  if not found then
    if not court_row.schedule_repeats_weekly then
      raise exception 'The court has no published schedule for this week.';
    end if;
    select h.opens_at, h.closes_at, h.is_closed
      into open_time, close_time, is_closed
      from public.venue_weekly_hours h
     where h.venue_id = court_row.venue_id
       and h.weekday = service_weekday;
    if not found then
      raise exception 'The court has no published hours for this day.';
    end if;
  end if;

  if is_closed or open_time is null or close_time is null then
    raise exception 'The court is closed on this date.';
  end if;
  opens_at := service_date + open_time;
  closes_at := service_date + close_time;
  if close_time <= open_time then
    closes_at := closes_at + interval '1 day';
  end if;
  if local_start < opens_at or local_end > closes_at then
    raise exception 'The selected time is outside the court opening hours.';
  end if;

  if exists (
    select 1 from public.court_blocks b
     where b.court_id = p_court_id
       and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    raise exception 'The selected time is blocked by the court.';
  end if;

  hours := extract(epoch from (p_ends_at - p_starts_at))::integer / 3600;
  rate := court_row.hourly_rate_php;
  begin
    insert into public.bookings (
      court_id, player_id, starts_at, ends_at, hourly_rate_php,
      total_amount_php, reservation_fee_php, status, payment_status
    ) values (
      p_court_id, player, p_starts_at, p_ends_at, rate,
      rate * hours, 0, 'confirmed', 'not_required'
    ) returning id into booking_id;
  exception when exclusion_violation then
    raise exception 'That time was just booked. Please choose another available time.';
  end;

  return booking_id;
end;
$$;

revoke all on function public.create_booking(uuid, date, timestamptz, timestamptz) from public, anon;
grant execute on function public.create_booking(uuid, date, timestamptz, timestamptz) to authenticated;
