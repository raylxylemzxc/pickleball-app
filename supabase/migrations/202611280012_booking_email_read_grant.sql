-- The server-side email route uses the Supabase service_role key to load the
-- booking's recipients and reservation details. Grant only the columns it needs.
grant select (id, player_id, court_id, starts_at, ends_at, total_amount_php, status)
  on table public.bookings to service_role;

grant select (id, name, venue_id)
  on table public.courts to service_role;

grant select (id, owner_id, business_name, street_address, barangay, city, province)
  on table public.venues to service_role;

grant select (id, full_name)
  on table public.profiles to service_role;
