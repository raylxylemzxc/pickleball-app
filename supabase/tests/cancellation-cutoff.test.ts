// Runs the repo's SQL in an in-memory Postgres with minimal Supabase stubs.
// It never connects to a Supabase project.
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const supabaseDir = new URL("../", import.meta.url);
const migrationsDir = new URL("migrations/", supabaseDir);
const readSql = (url: URL) => readFileSync(url, "utf8").replaceAll("﻿", "");

const owner = "00000000-0000-0000-0000-000000000001";
const player = "00000000-0000-0000-0000-000000000002";
const stranger = "00000000-0000-0000-0000-000000000003";
const venue = "10000000-0000-0000-0000-000000000001";
const court = "20000000-0000-0000-0000-000000000001";
const booking = "30000000-0000-0000-0000-000000000001";

const closed = "Online cancellation closes 8 hours before your game";
const unavailable = "This booking cannot be cancelled";

describe.each([
  ["migrations", readdirSync(migrationsDir).sort().map(file => new URL(file, migrationsDir))],
  ["setup.sql", [new URL("setup.sql", supabaseDir)]],
])("cancellation cutoff (%s)", (_, files) => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite({ extensions: { btree_gist, pgcrypto } });
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    `);
    for (const file of files) await db.exec(readSql(file));
    await db.exec(`
      insert into auth.users (id) values ('${owner}'), ('${player}'), ('${stranger}');
      update public.profiles set owner_enabled = true where id = '${owner}';
      insert into public.venues (id, owner_id, business_name, street_address, barangay, status)
        values ('${venue}', '${owner}', 'Test', 'x', 'y', 'published');
      insert into public.courts (id, venue_id, name, surface, setting, hourly_rate_php)
        values ('${court}', '${venue}', 'C1', 'Acrylic', 'outdoor', 100);
    `);
  }, 120_000);
  afterAll(() => db.close());

  // One transaction per test keeps now() fixed, so the boundary is exact.
  beforeEach(() => db.exec("begin"));
  afterEach(() => db.exec("rollback"));

  async function cancelAs(uid: string, startsIn: string, status = "confirmed", role = "authenticated") {
    await db.exec(`
      insert into public.bookings (id, court_id, player_id, starts_at, ends_at, hourly_rate_php, total_amount_php, reservation_fee_php, status, payment_status)
      values ('${booking}', '${court}', '${player}', now() + interval '${startsIn}', now() + interval '${startsIn}' + interval '1 hour', 100, 100, 0, '${status}', 'not_required');
      set local test.uid = '${uid}'; set local role ${role};
    `);
    await db.query(`select public.cancel_booking('${booking}')`);
    await db.exec("reset role");
    const { rows } = await db.query<{ status: string }>(`select status from public.bookings where id = '${booking}'`);
    return rows[0].status;
  }

  it("lets the player cancel with more than 8 hours left", async () => {
    expect(await cancelAs(player, "8 hours 1 second")).toBe("cancelled");
  });

  it.each(["8 hours", "7 hours 59 minutes", "1 minute"])("stops the player with %s left", async startsIn => {
    await expect(cancelAs(player, startsIn)).rejects.toThrow(closed);
  });

  it.each(["awaiting_payment", "payment_reported"])("applies the cutoff to %s bookings", async status => {
    await expect(cancelAs(player, "1 hour", status)).rejects.toThrow(closed);
  });

  it.each(["8 hours", "1 minute", "3 days"])("lets the owner cancel with %s left", async startsIn => {
    expect(await cancelAs(owner, startsIn)).toBe("cancelled");
  });

  it.each([["player", player], ["owner", owner]])("stops the %s once the game has started", async (_, uid) => {
    await expect(cancelAs(uid, "-1 minute")).rejects.toThrow(unavailable);
  });

  it("stops another account, without revealing the cutoff", async () => {
    await expect(cancelAs(stranger, "1 hour")).rejects.toThrow(unavailable);
  });

  it("stops cancelling an inactive booking", async () => {
    await expect(cancelAs(owner, "3 days", "cancelled")).rejects.toThrow(unavailable);
  });

  it("treats an owner whose access was withdrawn as any other account", async () => {
    await db.exec(`update public.profiles set owner_enabled = false where id = '${owner}'`);
    await expect(cancelAs(owner, "3 days")).rejects.toThrow(unavailable);
  });

  it("denies anonymous and unidentified callers", async () => {
    await expect(cancelAs("", "3 days")).rejects.toThrow("Sign in to cancel a booking.");
    await db.exec("rollback; begin");
    await expect(cancelAs("", "3 days", "confirmed", "anon")).rejects.toThrow("permission denied for function cancel_booking");
  });
});
