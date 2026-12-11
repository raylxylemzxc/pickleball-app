# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Rally is a pickleball court booking app for a single venue in Cordova, Cebu: Next.js 15 (App Router), React 19, Tailwind 4 and Supabase (auth, Postgres, RLS). `README.md` covers local setup and `supabase/README.md` covers database setup.

## Commands

On Windows PowerShell use `npm.cmd` in place of `npm`.

```bash
npm run dev      # http://localhost:3000; restart after changing .env.local
npm run build
npm run lint
npx tsc --noEmit # type check (no npm script for it)
npm run test:unit # Vitest: components, hooks, lib and supabase tests; needs no Supabase project

# Cypress needs the dev server already running
npm run test:e2e
npm run test:e2e -- --spec cypress/e2e/public.cy.ts  # one spec file
npm run test:e2e:open                                # interactive
```

To run a single test case, add `it.only` temporarily.

`CYPRESS_BASE_URL` points the tests at another deployment. The photo carousel test skips itself when no venue is published. Tests that write bookings or schedules belong on a separate Supabase test project, never on live data.

## Architecture

### No API layer

There are no route handlers or server actions. Server components read Supabase through `lib/supabase/server.ts` (queries for the public pages are in `lib/database.ts`). Client code reads and writes through `lib/supabase/client.ts`, with the logic in `hooks/use-*.ts` and the markup in `components/`.

Authorization therefore lives in the database: RLS policies, column grants and `security definer` RPCs. `middleware.ts` only refreshes the session and redirects signed-in users away from `/signin`; each protected page does its own redirect.

- Bookings are created and cancelled through the `create_booking` and `cancel_booking` RPCs, and listed through `get_my_bookings`. Direct selects on `bookings` are granted only for `court_id, starts_at, ends_at, status`.
- `profiles.owner_enabled` is the owner permission, set by hand after verification. `profiles.role` is only the UI mode, switched via `set_active_profile_role`. Unique indexes allow one owner and one published venue.
- Notifications are written by a trigger on `bookings`. After a change, the client dispatches the `rally-notifications-count` window event so the header badge updates.
- `create_booking` confirms immediately and does **not** check `phone_verified_at`, although `README.md` says bookings require a verified phone. The payment statuses in the enums are not used by this flow.

### Naming trap: "court" vs venue

In `lib/domain.ts`, `Court` describes the **venue**, and `Court.courtUnits` are the actual courts. Likewise the `[courtId]` in `/courts/[courtId]` is a venue ID, while the `?court=` query parameter is a real court ID.

### Schedules and time

Hours are per court, resolved in this order:

1. A `court_weekly_overrides` row for that `week_start` and weekday.
2. Otherwise the `court_weekly_hours` row, only if `courts.schedule_repeats_weekly` is true.
3. Otherwise the day is unpublished.

This resolution and the overlap rules are implemented separately in four places, so change them together:

- `lib/database.ts` (`getVenueWeekAvailability`, homepage)
- `hooks/use-court-schedule-picker.ts` (booking picker)
- `app/owner/page.tsx` (owner calendar)
- the `create_booking` SQL function (the authoritative check)

Conventions:

- Venue time is `Asia/Manila` (UTC+8, no DST). Use the helpers in `lib/venue-time.ts` for venue dates and slot instants, never the browser's local `getDate()`/`getDay()`.
- Weeks start on Sunday and the database uses `weekday` 0 = Sunday, but the `weekdays` array in `lib/domain.ts` starts on Monday.
- `closes_at <= opens_at` means closing the next day. Slot hours can therefore be 24 or higher, and `p_service_date` ties an after-midnight booking to the day whose hours it uses.
- Bookings are whole hours. Statuses `awaiting_payment`, `payment_reported` and `confirmed` hold a slot, enforced by an exclusion constraint.

### Database changes

Add a numbered file in `supabase/migrations/` **and** append the same SQL to `supabase/setup.sql`, which is the concatenation used to create a new project. Migrations are applied by hand in the Supabase SQL Editor.

Never run `setup.sql` against an existing database, and never re-run `202611290001_single_published_venue.sql`: it truncates `auth.users` and all app data. Earlier migrations create venue-wide schedule tables that `202611290003` drops, so check later files before relying on an earlier definition.

### Styling

Tailwind 4 with no config file; theme tokens (`ink`, `paper`, `hellblau`, ...) are declared in `app/globals.css`.


## Development Guidelines

- Follow existing architecture and naming conventions.
- Prefer existing components, hooks and utilities.
- Avoid unnecessary dependencies and abstractions.
- Maintain strict TypeScript typing.
- Avoid `any` unless explicitly justified.
- Keep changes focused on the requested task.
- Do not refactor unrelated code.
- Preserve existing behavior unless a change is requested.

## Development Workflow

- Investigate the relevant implementation before editing.
- For complex changes, propose a plan before implementation.
- For simple changes, implement directly when authorized.
- Identify root causes rather than masking symptoms.
- Ask for clarification when business requirements are ambiguous.
- Consider edge cases and potential regressions.

## Quality Assurance

- Run relevant lint, type-check and test commands after changes.
- Verify affected functionality before reporting completion.
- Report failed checks and checks that could not be performed.
- Never claim a task is complete without supporting evidence.

## Safety

- Never expose secrets or environment variable values.
- Never modify production data without explicit approval.
- Never weaken RLS policies to resolve application errors.
- Never execute destructive database operations without approval.
- Do not commit, push or deploy without explicit authorization.

## Task Completion

Provide a concise summary containing:

- Changes implemented.
- Relevant files modified.
- Verification performed and results.
- Remaining risks or limitations.

## External documentation

- Use Context7 when investigating unfamiliar,
  version-sensitive, or deprecated library APIs.
- Verify the installed dependency version before
  retrieving documentation.
- Prefer documentation matching the installed version.
- Disclose version mismatches.
- Never send confidential code, credentials, or
  customer data to external documentation services.