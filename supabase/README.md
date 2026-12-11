# Supabase setup

## New, empty project

Run `setup.sql` once in the Supabase SQL Editor. It combines the current schema and migrations, including the owner-contact function.

## Existing Rally project

Apply only migrations that have not already run, in filename order. Keep the numbered files as migration history; do not run `setup.sql` against an existing database.

`202611290001_single_published_venue.sql` clears test users and app data before enforcing the single-venue setup. It was intended as a one-time reset and must not be run again after it has succeeded. `202611290002_single_owner.sql` enforces one owner without clearing data. `202611290003_per_court_schedules.sql` moves schedules from the old venue-wide tables to individual courts and removes the retired tables. `202611300001_published_owner_contact.sql` adds the restricted function that exposes only the published venue owner's name and phone to authenticated visitors. `202612110001_block_direct_booking_inserts.sql` removes direct inserts into `bookings`, so reservations are created only through `create_booking`. `202612110002_cancellation_cutoff.sql` stops players cancelling within 8 hours of the start time; the venue owner can still cancel until the game starts.

The current data model is one verified owner, one venue, multiple courts, per-court weekly hours and week-specific overrides, and bookings attached to individual courts. Row Level Security protects owner and player data. No venue ID environment variable is needed.
