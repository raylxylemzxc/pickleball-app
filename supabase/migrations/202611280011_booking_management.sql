-- Private, role-scoped booking list. This avoids granting broad access to booking rows.
create or replace function public.get_my_bookings(p_owner_view boolean default false)
returns table (
  id uuid,
  court_name text,
  venue_id uuid,
  venue_name text,
  venue_address text,
  player_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  total_amount_php integer,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in to view bookings.';
  end if;

  if p_owner_view then
    if not exists (
      select 1 from public.profiles p
       where p.id = current_user_id and p.owner_enabled
    ) then
      raise exception 'Verified owner access is required to manage venue bookings.';
    end if;

    return query
    select b.id, c.name, v.id, v.business_name,
           concat_ws(', ', v.street_address, v.barangay, v.city, v.province),
           coalesce(nullif(trim(player.full_name), ''), 'Player'),
           b.starts_at, b.ends_at, b.total_amount_php, b.status::text, b.created_at
      from public.bookings b
      join public.courts c on c.id = b.court_id
      join public.venues v on v.id = c.venue_id
      left join public.profiles player on player.id = b.player_id
     where v.owner_id = current_user_id
     order by b.starts_at desc;
  else
    return query
    select b.id, c.name, v.id, v.business_name,
           concat_ws(', ', v.street_address, v.barangay, v.city, v.province),
           coalesce(nullif(trim(player.full_name), ''), 'You'),
           b.starts_at, b.ends_at, b.total_amount_php, b.status::text, b.created_at
      from public.bookings b
      join public.courts c on c.id = b.court_id
      join public.venues v on v.id = c.venue_id
      left join public.profiles player on player.id = b.player_id
     where b.player_id = current_user_id
     order by b.starts_at desc;
  end if;
end;
$$;

-- Either party may cancel a future active reservation. Cancelled slots become available again.
create or replace function public.cancel_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in to cancel a booking.';
  end if;

  update public.bookings b
     set status = 'cancelled', updated_at = now()
   where b.id = p_booking_id
     and b.starts_at > now()
     and b.status in ('awaiting_payment', 'payment_reported', 'confirmed')
     and (
       b.player_id = current_user_id
       or exists (
         select 1
           from public.courts c
           join public.venues v on v.id = c.venue_id
           join public.profiles owner_profile on owner_profile.id = v.owner_id
          where c.id = b.court_id
            and v.owner_id = current_user_id
            and owner_profile.owner_enabled
       )
     );

  if not found then
    raise exception 'This booking cannot be cancelled. It may have started, already been cancelled, or belong to another account.';
  end if;
end;
$$;

revoke all on function public.get_my_bookings(boolean) from public, anon;
grant execute on function public.get_my_bookings(boolean) to authenticated;
revoke all on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.cancel_booking(uuid) to authenticated;

notify pgrst, 'reload schema';
