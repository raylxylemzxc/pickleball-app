-- Reservations are created only through create_booking, which rejects past start
-- times and checks the court schedule and price. Direct inserts skipped all of that.
-- Existing rows are not touched.
revoke insert on public.bookings from authenticated;
drop policy if exists "verified players create booking requests" on public.bookings;

notify pgrst, 'reload schema';
