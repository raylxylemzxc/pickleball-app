import assert from "node:assert/strict";
import { afterEach, describe, it } from "vitest";
import {
  addDaysToDateKey, bookableDateRange, hasSlotStarted, hoursFromVenueMidnight, isDateKey,
  scheduleHourRange, venueDateKey, venueSlotStart, weekdayOfDateKey,
} from "./venue-time";

const at = (value: string) => Date.parse(value);
const originalZone = process.env.TZ;
// Zones behind and ahead of Manila, some with daylight saving.
const zones = ["Asia/Manila", "UTC", "America/Los_Angeles", "Pacific/Auckland", "Pacific/Kiritimati"];

for (const zone of zones) {
  describe(`venue time with a ${zone} browser`, () => {
    const useZone = () => { process.env.TZ = zone; };
    afterEach(() => { process.env.TZ = originalZone ?? ""; if (originalZone === undefined) delete process.env.TZ; });

    it("changes date at Manila midnight", () => {
      useZone();
      assert.equal(venueDateKey(at("2026-12-31T15:59:59Z")), "2026-12-31");
      assert.equal(venueDateKey(at("2026-12-31T16:00:00Z")), "2027-01-01");
    });

    it("does calendar math across month and year boundaries", () => {
      useZone();
      assert.equal(addDaysToDateKey("2026-12-31", 1), "2027-01-01");
      assert.equal(addDaysToDateKey("2027-03-01", -1), "2027-02-28");
      assert.equal(weekdayOfDateKey("2026-12-13"), 0);
      assert.equal(weekdayOfDateKey("2026-12-12"), 6);
    });

    it("places slots in Manila time, including after midnight", () => {
      useZone();
      assert.equal(venueSlotStart("2026-12-11", 21), at("2026-12-11T21:00:00+08:00"));
      assert.equal(venueSlotStart("2026-12-31", 25), at("2027-01-01T01:00:00+08:00"));
    });

    it("treats a slot as started from its first instant", () => {
      useZone();
      assert.equal(hasSlotStarted("2026-12-11", 21, at("2026-12-11T20:59:59+08:00")), false);
      assert.equal(hasSlotStarted("2026-12-11", 21, at("2026-12-11T21:00:00+08:00")), true);
      assert.equal(hasSlotStarted("2026-12-11", 21, at("2026-12-11T21:30:00+08:00")), true);
    });

    it("keeps yesterday bookable only while its overnight slots are ahead", () => {
      useZone();
      const overnight = { open: "18:00", close: "02:00" };
      assert.deepEqual(bookableDateRange(overnight, at("2026-12-12T00:30:00+08:00")), { min: "2026-12-11", today: "2026-12-12", max: "2027-01-11" });
      assert.equal(bookableDateRange(overnight, at("2026-12-12T01:00:00+08:00")).min, "2026-12-12");
      assert.equal(bookableDateRange({ open: "08:00", close: "22:00" }, at("2026-12-12T00:00:00+08:00")).min, "2026-12-12");
      assert.equal(bookableDateRange(null, at("2026-12-12T00:30:00+08:00")).min, "2026-12-12");
    });

    it("positions reservations relative to the selected date", () => {
      useZone();
      assert.equal(hoursFromVenueMidnight("2026-12-11T10:00:00+00:00", "2026-12-11"), 18);
      assert.equal(hoursFromVenueMidnight("2026-12-11T17:00:00+00:00", "2026-12-11"), 25);
      assert.equal(hoursFromVenueMidnight("2026-12-11T15:00:00+00:00", "2026-12-12"), -1);
    });
  });
}

describe("schedule values", () => {
  it("reads overnight and 24-hour ranges", () => {
    assert.deepEqual(scheduleHourRange({ open: "08:00", close: "22:00" }), { open: 8, end: 22 });
    assert.deepEqual(scheduleHourRange({ open: "18:00", close: "02:00" }), { open: 18, end: 26 });
    assert.deepEqual(scheduleHourRange({ open: "06:00", close: "06:00" }), { open: 6, end: 30 });
  });

  it("rejects dates that do not exist", () => {
    assert.equal(isDateKey("2028-02-29"), true);
    for (const value of ["2027-02-29", "2026-12-45", "2026-13-01", "12/11/2026", ""]) assert.equal(isDateKey(value), false, value);
  });
});
