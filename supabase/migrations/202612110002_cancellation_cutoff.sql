-- Players may cancel only while more than 8 hours remain before the start. The
-- approved venue owner may cancel any active reservation until it starts.
-- lib/cancellation.ts holds the same number of hours: change them together.
create or replace function public.cancel_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  is_venue_owner boolean;
  booking_start timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to cancel a booking.';
  end if;

  is_venue_owner := exists (
    select 1
      from public.bookings b
      join public.courts c on c.id = b.court_id
      join public.venues v on v.id = c.venue_id
      join public.profiles owner_profile on owner_profile.id = v.owner_id
     where b.id = p_booking_id
       and v.owner_id = current_user_id
       and owner_profile.owner_enabled
  );

  select b.starts_at into booking_start
    from public.bookings b
   where b.id = p_booking_id
     and b.starts_at > now()
     and b.status in ('awaiting_payment', 'payment_reported', 'confirmed')
     and (is_venue_owner or b.player_id = current_user_id)
     for update;

  if not found then
    raise exception 'This booking cannot be cancelled. It may have started, already been cancelled, or belong to another account.';
  end if;

  if not is_venue_owner and booking_start <= now() + interval '8 hours' then
    raise exception 'Online cancellation closes 8 hours before your game, so the venue has time to offer the slot to someone else. For emergencies, please contact the venue.';
  end if;

  update public.bookings
     set status = 'cancelled', updated_at = now()
   where id = p_booking_id;
end;
$$;

revoke all on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.cancel_booking(uuid) to authenticated;

notify pgrst, 'reload schema';
