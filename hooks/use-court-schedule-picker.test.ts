// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCourtSchedulePicker } from "@/hooks/use-court-schedule-picker";
import type { Court, CourtWeekOverride, WeeklySchedule } from "@/lib/domain";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), router: { refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ rpc: mocks.rpc, from: () => ({ select: () => ({ is: async () => ({ count: 0 }) }) }) }),
}));

type Props = Parameters<typeof useCourtSchedulePicker>[0];
type Booking = NonNullable<Props["liveBookings"]>[number];

const court: Court = {
  id: "venue", name: "Test", barangay: "", streetAddress: "", courtCount: 2,
  courtUnits: [{ id: "c1", name: "Court 1", hourlyRatePhp: 100 }, { id: "c2", name: "Court 2", hourlyRatePhp: 100 }],
  surface: "", setting: "Outdoor", hourlyRatePhp: 100, description: "", distance: "",
};
function everyDay(open: string, close: string): WeeklySchedule {
  const hours = { open, close };
  return { monday: hours, tuesday: hours, wednesday: hours, thursday: hours, friday: hours, saturday: hours, sunday: hours };
}
const overnight = everyDay("18:00", "02:00");
const booking = (starts_at: string, ends_at: string, extra: Partial<Booking> = {}): Booking => ({ court_id: "c1", starts_at, ends_at, status: "confirmed", ...extra });
const at = (value: string) => Date.parse(value);

// 2026-12-11 is a Friday; its week starts on Sunday 2026-12-06.
function render(time: string, props: Partial<Props> = {}) {
  vi.setSystemTime(at(time));
  const initialProps: Props = {
    court, serverNow: at(time), schedules: { c1: overnight, c2: overnight }, scheduleRepeatsWeekly: { c1: true, c2: true },
    liveBookings: [], weeklyOverrides: [], ...props,
  };
  const { result } = renderHook((value: Props) => useCourtSchedulePicker(value), { initialProps });
  return result;
}
type Result = ReturnType<typeof render>;
const starts = (result: Result) => result.current.startOptions.map(segment => segment.start);
const chooseStart = (result: Result, hour: number) => act(() => result.current.chooseStart(String(hour)));
const confirm = (result: Result) => act(() => result.current.createBooking());

const originalZone = process.env.TZ;
beforeEach(() => {
  vi.useFakeTimers();
  mocks.rpc.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
});

describe.each([
  { zone: "Asia/Manila", offset: -480 },
  { zone: "America/Los_Angeles", offset: 480 },
  { zone: "Pacific/Auckland", offset: -780 },
])("RPC arguments with a $zone browser", ({ zone, offset }) => {
  beforeEach(() => { process.env.TZ = zone; });

  it("sends Manila timestamps and the service date", async () => {
    const result = render("2026-12-11T20:30:00+08:00");
    expect(new Date().getTimezoneOffset()).toBe(offset);
    expect(result.current.dateKey).toBe("2026-12-11");
    expect(starts(result)).toEqual([21, 22, 23, 24, 25]);
    chooseStart(result, 22);
    act(() => result.current.setEndHour(24));
    await confirm(result);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("create_booking", {
      p_court_id: "c1", p_service_date: "2026-12-11", p_starts_at: "2026-12-11T14:00:00.000Z", p_ends_at: "2026-12-11T16:00:00.000Z",
    });
    expect(result.current.bookingMessage?.type).toBe("success");
  });

  it("keeps an after-midnight booking on the previous service date", async () => {
    const result = render("2026-12-12T00:30:00+08:00", { initialDateKey: "2026-12-11", initialStartHour: 25 });
    await confirm(result);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("create_booking", {
      p_court_id: "c1", p_service_date: "2026-12-11", p_starts_at: "2026-12-11T17:00:00.000Z", p_ends_at: "2026-12-11T18:00:00.000Z",
    });
  });
});

describe("selection expiration", () => {
  const expectExpired = (result: Result) => {
    expect(result.current.startHour).toBeNull();
    expect(result.current.endHour).toBeNull();
    expect(result.current.bookingMessage?.text).toMatch("already started");
  };
  function selectNinePm() {
    const result = render("2026-12-11T20:59:40+08:00");
    chooseStart(result, 21);
    return result;
  }

  it("clears the selection when the timer passes its start", () => {
    const result = selectNinePm();
    act(() => { vi.advanceTimersByTime(30_000); });
    expectExpired(result);
    expect(starts(result)).not.toContain(21);
  });

  it.each([
    ["window focus", () => window.dispatchEvent(new Event("focus"))],
    ["tab visibility", () => document.dispatchEvent(new Event("visibilitychange"))],
  ])("refreshes the clock on %s without waiting for the timer", (_, dispatch) => {
    const result = selectNinePm();
    vi.setSystemTime(at("2026-12-11T21:00:00+08:00"));
    expect(result.current.startHour).toBe(21);
    act(() => { dispatch(); });
    expectExpired(result);
  });

  it("checks the clock again on Confirm", async () => {
    const result = selectNinePm();
    vi.setSystemTime(at("2026-12-11T21:00:00+08:00"));
    await confirm(result);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expectExpired(result);
  });

  it("rejects a linked start that already passed", () => {
    expectExpired(render("2026-12-11T20:30:00+08:00", { initialDateKey: "2026-12-11", initialStartHour: 19 }));
  });

  it("drops the linked hour when its date is no longer bookable", () => {
    const result = render("2026-12-11T12:00:00+08:00", { initialDateKey: "2026-12-09", initialStartHour: 19 });
    expect(result.current.dateKey).toBe("2026-12-11");
    expect(result.current.startHour).toBeNull();
  });
});

describe("midnight rollover", () => {
  const passMidnight = () => act(() => { vi.advanceTimersByTime(30_000); });

  it("keeps an overnight selection on its service date", () => {
    const result = render("2026-12-11T23:59:40+08:00");
    chooseStart(result, 25);
    passMidnight();
    expect(result.current).toMatchObject({ dateKey: "2026-12-11", minDateKey: "2026-12-11", startHour: 25, endHour: 26 });
  });

  it("keeps a selection made for the following day", () => {
    const result = render("2026-12-11T23:59:40+08:00");
    act(() => result.current.chooseDate("2026-12-12"));
    chooseStart(result, 18);
    passMidnight();
    expect(result.current).toMatchObject({ dateKey: "2026-12-12", startHour: 18 });
  });

  it("moves to the new day when the old one has nothing left", () => {
    const day = everyDay("08:00", "22:00");
    const result = render("2026-12-11T23:59:40+08:00", { schedules: { c1: day, c2: day } });
    passMidnight();
    expect(result.current).toMatchObject({ dateKey: "2026-12-12", minDateKey: "2026-12-12", maxDateKey: "2027-01-11" });
  });

  it("never carries an expired overnight hour onto the next day", async () => {
    const result = render("2026-12-12T00:59:40+08:00", { initialDateKey: "2026-12-11", initialStartHour: 25 });
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(result.current).toMatchObject({ dateKey: "2026-12-12", startHour: null, endHour: null });
    expect(result.current.bookingMessage?.text).toMatch("already started");
    await confirm(result);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("previous-week overrides early on Sunday", () => {
  const saturday = (values: Partial<CourtWeekOverride>): CourtWeekOverride => ({
    court_id: "c1", week_start: "2026-12-06", weekday: 6, opens_at: "20:00:00", closes_at: "03:00:00", is_closed: false, ...values,
  });
  const open = (override: CourtWeekOverride) => render("2026-12-13T00:30:00+08:00", { weeklyOverrides: [override], initialDateKey: "2026-12-12" });

  it("uses Saturday's override from the week that just ended", () => {
    const result = open(saturday({}));
    expect(result.current).toMatchObject({ dateKey: "2026-12-12", minDateKey: "2026-12-12" });
    expect(starts(result)).toEqual([25, 26]);
  });

  it("does not offer Saturday when that override closed it", () => {
    const result = open(saturday({ is_closed: true }));
    expect(result.current).toMatchObject({ dateKey: "2026-12-13", minDateKey: "2026-12-13" });
  });
});

describe("overlap handling", () => {
  it("blocks booked hours and allows back-to-back reservations", () => {
    const result = render("2026-12-11T12:00:00+08:00", { liveBookings: [booking("2026-12-11T20:00:00+08:00", "2026-12-11T22:00:00+08:00")] });
    expect(starts(result)).toEqual([18, 19, 22, 23, 24, 25]);
    chooseStart(result, 18);
    expect(result.current.endOptions).toEqual([19, 20]);
    chooseStart(result, 22);
    expect(result.current.endOptions).toEqual([23, 24, 25, 26]);
  });

  it.each(["awaiting_payment", "payment_reported", "confirmed"])("treats %s as holding the slot after midnight", status => {
    const result = render("2026-12-11T12:00:00+08:00", { liveBookings: [booking("2026-12-11T16:00:00+00:00", "2026-12-11T17:00:00+00:00", { status })] });
    expect(starts(result)).toEqual([18, 19, 20, 21, 22, 23, 25]);
  });

  it("ignores cancelled reservations and other courts", () => {
    const result = render("2026-12-11T12:00:00+08:00", {
      liveBookings: [
        booking("2026-12-11T20:00:00+08:00", "2026-12-11T21:00:00+08:00", { status: "cancelled" }),
        booking("2026-12-11T22:00:00+08:00", "2026-12-11T23:00:00+08:00", { court_id: "c2" }),
      ],
    });
    expect(starts(result)).toEqual([18, 19, 20, 21, 22, 23, 24, 25]);
  });
});
