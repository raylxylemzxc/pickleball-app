// Runs the repo's SQL in an in-memory Postgres with minimal Supabase stubs.
// It never connects to a Supabase project.
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const supabaseDir = new URL("../", import.meta.url);
const migrationsDir = new URL("migrations/", supabaseDir);
const REVOKE_MIGRATION = "202612110001_block_direct_booking_inserts.sql";
const readSql = (url: URL) => readFileSync(url, "utf8").replaceAll("﻿", "");

const owner = "00000000-0000-0000-0000-000000000001";
const player = "00000000-0000-0000-0000-000000000002";
const venue = "10000000-0000-0000-0000-000000000001";
const court = "20000000-0000-0000-0000-000000000001";

async function createDatabase() {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  // Like Supabase, new objects are granted to the API roles by default.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  `);
  return db;
}

/** Columns of bookings that the role may insert into, by any route. */
async function insertableColumns(db: PGlite, role: string) {
  const { rows } = await db.query<{ attname: string }>(`
    select attname from pg_attribute
    where attrelid = 'public.bookings'::regclass and attnum > 0 and not attisdropped
      and has_column_privilege('${role}', attrelid, attnum, 'insert')
    order by attname`);
  return rows.map(row => row.attname);
}

async function as(db: PGlite, role: "anon" | "authenticated", uid: string, sql: string) {
  await db.exec(`set test.uid = '${uid}'; set role ${role};`);
  try { return (await db.query<Record<string, string>>(sql)).rows; }
  finally { await db.exec("reset role"); }
}

const directInsert = (day: string) => `
  insert into public.bookings (court_id, player_id, starts_at, ends_at, hourly_rate_php, total_amount_php, reservation_fee_php, status, payment_status)
  values ('${court}', '${player}', '${day}T18:00+08', '${day}T19:00+08', 0, 0, 0, 'awaiting_payment', 'awaiting')`;
const book = (serviceDate: string, start: string, end: string) =>
  `select public.create_booking('${court}', '${serviceDate}', '${start}+08', '${end}+08') as id`;

describe("booking authorization boundary (migrations)", () => {
  let db: PGlite;
  let columnsBefore: string[];
  let rowsBefore: unknown[];
  let day: { future: string; next: string; past: string };
  const allRows = async () => (await db.query("select * from public.bookings order by id")).rows;

  beforeAll(async () => {
    db = await createDatabase();
    for (const file of readdirSync(migrationsDir).sort().filter(name => name !== REVOKE_MIGRATION)) {
      await db.exec(readSql(new URL(file, migrationsDir)));
    }
    await db.exec(`
      insert into auth.users (id) values ('${owner}'), ('${player}');
      update public.profiles set phone_verified_at = now() where id = '${player}';
      update public.profiles set owner_enabled = true where id = '${owner}';
      insert into public.venues (id, owner_id, business_name, street_address, barangay, status)
        values ('${venue}', '${owner}', 'Test', 'x', 'y', 'published');
      insert into public.courts (id, venue_id, name, surface, setting, hourly_rate_php, schedule_repeats_weekly)
        values ('${court}', '${venue}', 'C1', 'Acrylic', 'outdoor', 100, true);
      insert into public.court_weekly_hours (court_id, weekday, opens_at, closes_at, is_closed)
        select '${court}', weekday, '18:00', '02:00', false from generate_series(0, 6) weekday;
    `);
    day = (await db.query<typeof day>(`
      select (today + 3)::text as future, (today + 4)::text as next, (today - 3)::text as past
      from (select (now() at time zone 'Asia/Manila')::date as today) t`)).rows[0];

    columnsBefore = await insertableColumns(db, "authenticated");
    // The hole being closed: a past booking written straight to the table.
    await as(db, "authenticated", player, directInsert("2020-01-01"));
    rowsBefore = await allRows();
    await db.exec(readSql(new URL(REVOKE_MIGRATION, migrationsDir)));
  }, 120_000);
  afterAll(() => db.close());

  it("removes every column-level INSERT grant with the table-level revoke", async () => {
    expect(columnsBefore).toHaveLength(9);
    expect(await insertableColumns(db, "authenticated")).toEqual([]);
    expect(await insertableColumns(db, "anon")).toEqual([]);
    const { rows } = await db.query(`
      select a.attname from pg_attribute a cross join lateral aclexplode(a.attacl) acl
      where a.attrelid = 'public.bookings'::regclass and acl.privilege_type = 'INSERT'`);
    expect(rows).toEqual([]);
  });

  it("leaves existing reservations unchanged", async () => {
    expect(rowsBefore).toHaveLength(1);
    expect(await allRows()).toEqual(rowsBefore);
  });

  it("denies direct inserts, past or future", async () => {
    for (const date of ["2020-01-02", day.future]) {
      await expect(as(db, "authenticated", player, directInsert(date))).rejects.toThrow("permission denied for table bookings");
    }
  });

  it("denies the RPC to anonymous and unidentified callers", async () => {
    const sql = book(day.future, `${day.future}T20:00`, `${day.future}T21:00`);
    await expect(as(db, "anon", "", sql)).rejects.toThrow("permission denied for function create_booking");
    await expect(as(db, "authenticated", "", sql)).rejects.toThrow("Sign in before booking a court.");
  });

  it("rejects a past start through the RPC", async () => {
    await expect(as(db, "authenticated", player, book(day.past, `${day.past}T18:00`, `${day.past}T19:00`))).rejects.toThrow("Choose a future time.");
  });

  it("still books, protects against overlaps and cancels", async () => {
    const sql = book(day.future, `${day.future}T18:00`, `${day.future}T19:00`);
    const [{ id }] = await as(db, "authenticated", player, sql);
    await expect(as(db, "authenticated", player, sql)).rejects.toThrow("just booked");
    await as(db, "authenticated", player, book(day.future, `${day.next}T01:00`, `${day.next}T02:00`));
    await as(db, "authenticated", player, `select public.cancel_booking('${id}')`);
    const { rows } = await db.query<{ status: string }>(`select status from public.bookings where id = '${id}'`);
    expect(rows[0].status).toBe("cancelled");
  });
});

describe("booking authorization boundary (setup.sql for a new project)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createDatabase();
    await db.exec(readSql(new URL("setup.sql", supabaseDir)));
  }, 120_000);
  afterAll(() => db.close());

  it("allows booking through the RPC only", async () => {
    expect(await insertableColumns(db, "authenticated")).toEqual([]);
    expect(await insertableColumns(db, "anon")).toEqual([]);
    const { rows } = await db.query(`
      select has_function_privilege('authenticated', oid, 'execute') as signed_in,
        has_function_privilege('anon', oid, 'execute') as anonymous, prosecdef as security_definer
      from pg_proc where oid = 'public.create_booking(uuid,date,timestamptz,timestamptz)'::regprocedure`);
    expect(rows).toEqual([{ signed_in: true, anonymous: false, security_definer: true }]);
  });
});
