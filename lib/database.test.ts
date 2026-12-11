import { afterEach, describe, expect, it, vi } from "vitest";
import { getCourtDetails } from "@/lib/database";

const mocks = vi.hoisted(() => ({ lowerBounds: [] as string[] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from(table: string) {
      // Answers every query with a published venue or an empty list.
      const query = {
        select: () => query, eq: () => query, in: () => query, lte: () => query,
        gte: (_column: string, value: string) => { mocks.lowerBounds.push(value); return query; },
        maybeSingle: async () => ({ data: { id: "venue", courts: [] }, error: null }),
        then: (resolve: (value: { data: never[]; error: null }) => void) => resolve({ data: [], error: null }),
      };
      expect(["venues", "bookings", "court_weekly_hours", "court_weekly_overrides"]).toContain(table);
      return query;
    },
  }),
}));

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); mocks.lowerBounds.length = 0; });

describe("getCourtDetails override window", () => {
  it.each([
    ["early Sunday, to include Saturday's week", "2026-12-13T00:30:00+08:00", "2026-12-06"],
    ["from Monday, the current week only", "2026-12-14T00:30:00+08:00", "2026-12-13"],
  ])("starts %s", async (_, time, weekStart) => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(time));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test");
    await getCourtDetails("venue");
    expect(mocks.lowerBounds).toEqual([weekStart]);
  });
});
