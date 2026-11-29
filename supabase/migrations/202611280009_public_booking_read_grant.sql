-- The homepage reads only non-sensitive booking availability fields directly.
-- RLS limits visible rows to active bookings at published venues.
grant select (court_id, starts_at, ends_at, status)
  on table public.bookings
  to anon, authenticated;
