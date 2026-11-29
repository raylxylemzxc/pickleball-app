create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  type text not null check (type in ('booking_confirmed', 'booking_cancelled')),
  title text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, booking_id, type)
);

create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;

alter table public.notifications enable row level security;

create policy "users read their own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "users update their own notifications" on public.notifications
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.notifications from anon, authenticated;
grant select (id, booking_id, type, title, message, read_at, created_at)
  on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create or replace function public.write_booking_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  venue_owner_id uuid;
  venue_name text;
  court_name text;
  player_name text;
  session_label text;
begin
  if tg_op = 'INSERT' and new.status = 'confirmed' then
    select v.owner_id, v.business_name, c.name
      into venue_owner_id, venue_name, court_name
      from public.courts c
      join public.venues v on v.id = c.venue_id
     where c.id = new.court_id;

    select coalesce(nullif(trim(p.full_name), ''), 'A player')
      into player_name
      from public.profiles p
     where p.id = new.player_id;

    session_label := to_char(new.starts_at at time zone 'Asia/Manila', 'Dy, Mon DD, YYYY')
      || ' · ' || to_char(new.starts_at at time zone 'Asia/Manila', 'FMHH12:MI AM')
      || '–' || to_char(new.ends_at at time zone 'Asia/Manila', 'FMHH12:MI AM');

    if new.player_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (new.player_id, new.id, 'booking_confirmed', 'Reservation confirmed',
        'Your booking at ' || venue_name || ' · ' || court_name || ' is confirmed for ' || session_label || '.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;

    if venue_owner_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (venue_owner_id, new.id, 'booking_confirmed', 'New court booking',
        player_name || ' booked ' || court_name || ' at ' || venue_name || ' for ' || session_label || '.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'cancelled' then
    select v.owner_id, v.business_name, c.name
      into venue_owner_id, venue_name, court_name
      from public.courts c
      join public.venues v on v.id = c.venue_id
     where c.id = new.court_id;

    select coalesce(nullif(trim(p.full_name), ''), 'A player')
      into player_name
      from public.profiles p
     where p.id = new.player_id;

    session_label := to_char(new.starts_at at time zone 'Asia/Manila', 'Dy, Mon DD, YYYY')
      || ' · ' || to_char(new.starts_at at time zone 'Asia/Manila', 'FMHH12:MI AM')
      || '–' || to_char(new.ends_at at time zone 'Asia/Manila', 'FMHH12:MI AM');

    if new.player_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (new.player_id, new.id, 'booking_cancelled', 'Booking cancelled',
        'Your booking at ' || venue_name || ' · ' || court_name || ' for ' || session_label || ' was cancelled.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;

    if venue_owner_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (venue_owner_id, new.id, 'booking_cancelled', 'Booking cancelled',
        player_name || '''s booking for ' || court_name || ' at ' || venue_name || ' (' || session_label || ') was cancelled.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.write_booking_notifications() from public, anon, authenticated;

create trigger booking_notifications_after_insert
  after insert on public.bookings
  for each row execute function public.write_booking_notifications();

create trigger booking_notifications_after_cancel
  after update of status on public.bookings
  for each row execute function public.write_booking_notifications();

-- Notify both parties about existing upcoming reservations when this migration is installed.
with upcoming_bookings as (
  select b.id, b.player_id, v.owner_id, c.name as court_name, v.business_name as venue_name,
         to_char(b.starts_at at time zone 'Asia/Manila', 'Dy, Mon DD, YYYY')
           || ' · ' || to_char(b.starts_at at time zone 'Asia/Manila', 'FMHH12:MI AM')
           || '–' || to_char(b.ends_at at time zone 'Asia/Manila', 'FMHH12:MI AM') as session_label,
         coalesce(nullif(trim(player.full_name), ''), 'A player') as player_name
    from public.bookings b
    join public.courts c on c.id = b.court_id
    join public.venues v on v.id = c.venue_id
    left join public.profiles player on player.id = b.player_id
   where b.status = 'confirmed'
     and b.starts_at > now()
), notifications_to_create as (
  select player_id as user_id, id as booking_id, 'booking_confirmed'::text as type,
         'Reservation confirmed'::text as title,
         'Your booking at ' || venue_name || ' · ' || court_name || ' is confirmed for ' || session_label || '.' as message
    from upcoming_bookings where player_id is not null
  union all
  select owner_id, id, 'booking_confirmed'::text, 'New court booking'::text,
         player_name || ' booked ' || court_name || ' at ' || venue_name || ' for ' || session_label || '.'
    from upcoming_bookings where owner_id is not null
)
insert into public.notifications (user_id, booking_id, type, title, message)
select user_id, booking_id, type, title, message from notifications_to_create
on conflict (user_id, booking_id, type) do nothing;

notify pgrst, 'reload schema';
