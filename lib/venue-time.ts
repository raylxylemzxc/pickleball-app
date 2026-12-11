// Venue time is Asia/Manila (UTC+8, no DST). Nothing here depends on the browser's
// time zone. A date key is a venue calendar date written as YYYY-MM-DD, and slot
// hours of 24 or more fall on the following day (overnight schedules).
const HOUR_MS = 3_600_000;

export function venueDateKey(instant: number) {
  return new Date(instant + 8 * HOUR_MS).toISOString().slice(0, 10);
}

export function addDaysToDateKey(dateKey: string, amount: number) {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** 0 = Sunday, matching the database. */
export function weekdayOfDateKey(dateKey: string) {
  return new Date(`${dateKey}T12:00:00Z`).getUTCDay();
}

export function isDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T12:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function venueSlotStart(dateKey: string, hour: number) {
  return Date.parse(`${dateKey}T00:00:00+08:00`) + hour * HOUR_MS;
}

/** A slot starting exactly now has started, as in the create_booking check. */
export function hasSlotStarted(dateKey: string, hour: number, now: number) {
  return venueSlotStart(dateKey, hour) <= now;
}

export function hoursFromVenueMidnight(timestamp: string, dateKey: string) {
  return (Date.parse(timestamp) - venueSlotStart(dateKey, 0)) / HOUR_MS;
}

/** Whole-hour bounds of a day's hours; a close at or before the open is next day. */
export function scheduleHourRange(hours: { open: string; close: string }) {
  const open = Number(hours.open.slice(0, 2));
  const close = Number(hours.close.slice(0, 2));
  return { open, end: close <= open ? close + 24 : close };
}

/**
 * Dates a customer may pick: today through 30 days ahead, plus yesterday while
 * its overnight hours still have a slot that has not started.
 */
export function bookableDateRange(previousDayHours: { open: string; close: string } | null, now: number) {
  const today = venueDateKey(now);
  const yesterday = addDaysToDateKey(today, -1);
  const yesterdayOpen = previousDayHours !== null && !hasSlotStarted(yesterday, scheduleHourRange(previousDayHours).end - 1, now);
  return { min: yesterdayOpen ? yesterday : today, today, max: addDaysToDateKey(today, 30) };
}
