# Rally

Rally is a pickleball court booking app for one venue in Cordova, Cebu. Players browse weekly availability and reserve a court. The verified owner manages court details, schedules, bookings, and in-app notifications.

## Run locally

Install dependencies:

```powershell
npm.cmd install
```

Create `.env.local` in the project root with your Supabase project values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

For a new, empty Supabase project, run [`supabase/setup.sql`](supabase/setup.sql) once in the SQL Editor. For the existing Rally project, follow [`supabase/README.md`](supabase/README.md) and apply only migrations that have not already run. Never run the setup script against an existing database.

Start the app:

```powershell
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000). Restart the development server after changing `.env.local`.

## End-to-end tests

Install dependencies with `npm.cmd install`, then start Rally in one terminal with `npm.cmd run dev`. In a second terminal, run the browser tests with `npm.cmd run test:e2e`, or open Cypress with `npm.cmd run test:e2e:open`. Cypress uses `http://localhost:3000` by default; set `CYPRESS_BASE_URL` to target another local or test deployment.

The browser suite checks the public homepage, sign-in redirect for guests, and the photo carousel. The photo test is skipped if no published venue is configured, because the homepage only renders the gallery when venue data is available. Booking and owner schedule write tests should use a separate Supabase test project and seeded test accounts so they never modify live reservations or schedules.

## Notes

- The database supports one verified owner, one venue, multiple courts, per-court weekly schedules, and bookings attached to individual courts.
- Weekly schedules can be saved for specific weeks or set to repeat. The homepage shows available time ranges across the venue.
- Bookings require a signed-in player with a verified phone number. Active reservations block overlapping times for that court.
- Owner access is granted after verification. Do not assign owner access through public sign-up.
- The Supabase publishable key is safe for browser use when Row Level Security is enabled. Never expose a secret or service-role key in a `NEXT_PUBLIC_` variable or client code.
- Do not commit `.env.local`.
