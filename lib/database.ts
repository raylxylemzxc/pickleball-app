import type { Court, CourtOwner, CourtWeekOverride, Weekday, WeeklySchedule } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

type VenueRow = {
  id: string; owner_id: string; business_name: string; description: string;
  street_address: string; barangay: string; city: string; province: string;
  status: string; courts: CourtUnitRow[];
};
type CourtUnitRow = { id: string; name: string; surface: string; setting: string; hourly_rate_php: number; is_active: boolean; schedule_repeats_weekly?: boolean };
type AvailabilityCourtRow = Pick<CourtUnitRow, "id" | "name" | "is_active" | "schedule_repeats_weekly">;
type HoursRow = { court_id: string; weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean };
type BookingRow = { court_id: string; starts_at: string; ends_at: string; status: string };

const weekdayByNumber: Weekday[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function dateKey(date: Date) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(date); }
function currentWeekStartKey(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => Number(parts.find(item => item.type === name)?.value ?? 0);
  const date = new Date(Date.UTC(part("year"), part("month") - 1, part("day"), 12));
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
}
export function getCurrentVenueWeekStart(now = new Date()) { return currentWeekStartKey(now); }
function timeLabel(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
function weekStartKey(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
}
function buildSchedule(rows: HoursRow[], courtId: string): WeeklySchedule {
  const schedule: WeeklySchedule = { monday: null, tuesday: null, wednesday: null, thursday: null, friday: null, saturday: null, sunday: null };
  for (const row of rows) {
    if (row.court_id !== courtId) continue;
    const day = weekdayByNumber[row.weekday];
    if (day && !row.is_closed && row.opens_at && row.closes_at) schedule[day] = { open: row.opens_at.slice(0, 5), close: row.closes_at.slice(0, 5) };
  }
  return schedule;
}
function mapVenue(venue: VenueRow) {
  const activeCourts = venue.courts.filter(court => court.is_active);
  if (!activeCourts.length) return undefined;
  const firstCourt = activeCourts[0];
  const court: Court = {
    id: venue.id, name: venue.business_name,
    barangay: venue.barangay, streetAddress: venue.street_address,
    courtCount: activeCourts.length,
    courtUnits: activeCourts.map(unit => ({ id: unit.id, name: unit.name, hourlyRatePhp: unit.hourly_rate_php })),
    surface: firstCourt.surface,
    setting: firstCourt.setting === "covered_outdoor" ? "Covered outdoor" : firstCourt.setting === "indoor" ? "Indoor" : "Outdoor",
    hourlyRatePhp: firstCourt.hourly_rate_php, description: venue.description,
    distance: `${venue.city}, ${venue.province}`,
  };
  const owner: CourtOwner = { fullName: "Court owner", businessName: venue.business_name, phone: "" };
  return { court, owner };
}

export async function getVenueWeekAvailability(weekStart = currentWeekStartKey(new Date())) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return null;
  try {
    const supabase = await createClient();
    const { data: venue, error: venueError } = await supabase.from("venues")
      .select("id,business_name,street_address,barangay,city,province,courts(id,name,is_active,schedule_repeats_weekly)")
      .eq("status", "published").maybeSingle();
    if (venueError) throw venueError;
    if (!venue) return null;
    const activeCourts = venue.courts.filter((court: AvailabilityCourtRow) => court.is_active);
    if (!activeCourts.length) return null;
    const courtIds = activeCourts.map(court => court.id);
    const bookingWindowStart = new Date(Date.parse(`${weekStart}T00:00:00+08:00`) - 24 * 60 * 60 * 1000).toISOString();
    const bookingWindowEnd = new Date(Date.parse(`${weekStart}T00:00:00+08:00`) + 9 * 24 * 60 * 60 * 1000).toISOString();
    const [{ data: hoursData, error: hoursError }, { data: overridesData, error: overridesError }, { data: bookingsData, error: bookingsError }] = await Promise.all([
      supabase.from("court_weekly_hours").select("court_id,weekday,opens_at,closes_at,is_closed").in("court_id", courtIds),
      supabase.from("court_weekly_overrides").select("court_id,week_start,weekday,opens_at,closes_at,is_closed").in("court_id", courtIds).eq("week_start", weekStart),
      supabase.from("bookings").select("court_id,starts_at,ends_at,status").in("court_id", courtIds).in("status", ["awaiting_payment", "payment_reported", "confirmed"]).gte("starts_at", bookingWindowStart).lt("starts_at", bookingWindowEnd),
    ]);
    if (hoursError || overridesError || bookingsError) throw hoursError ?? overridesError ?? bookingsError;
    const hoursRows = (hoursData ?? []) as HoursRow[];
    const overrides = (overridesData ?? []) as CourtWeekOverride[];
    const bookings = (bookingsData ?? []) as BookingRow[];
    const start = new Date(`${weekStart}T12:00:00Z`);
    const days = Array.from({ length: 7 }, (_, dayOffset) => {
      const date = new Date(start); date.setUTCDate(date.getUTCDate() + dayOffset);
      const dateString = date.toISOString().slice(0, 10);
      const weekday = date.getUTCDay();
      const rangesBySpan = new Map<string, { startHour: number; endHour: number; courtId: string; courtNames: string[] }>();
      const spans = new Set<string>();
      let configuredSchedules = 0;
      let futureSlotCount = 0;
      let bookedFutureSlotCount = 0;
      for (const court of activeCourts) {
        const override = overrides.find(item => item.court_id === court.id && item.weekday === weekday);
        const weeklySchedule = buildSchedule(hoursRows, court.id);
        const hours = override
          ? override.is_closed || !override.opens_at || !override.closes_at ? null : { open: override.opens_at.slice(0, 5), close: override.closes_at.slice(0, 5) }
          : court.schedule_repeats_weekly ? weeklySchedule[weekdayByNumber[weekday]] : null;
        if (override || (court.schedule_repeats_weekly && hoursRows.some(row => row.court_id === court.id && row.weekday === weekday))) configuredSchedules++;
        if (!hours) continue;
        spans.add(`${timeLabel(hours.open)} – ${timeLabel(hours.close)}`);
        const open = Number(hours.open.slice(0, 2));
        const close = Number(hours.close.slice(0, 2));
        const end = close <= open ? close + 24 : close;
        const availableHours: number[] = [];
        for (let hour = open; hour < end; hour++) {
          const actualHour = hour % 24;
          const slotStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + Math.floor(hour / 24), actualHour) - 8 * 60 * 60 * 1000;
          const slotEnd = slotStart + 60 * 60 * 1000;
          if (slotStart <= Date.now()) continue;
          futureSlotCount++;
          const overlaps = bookings.some(booking => {
            if (booking.court_id !== court.id) return false;
            return slotStart < new Date(booking.ends_at).getTime() && new Date(booking.starts_at).getTime() < slotEnd;
          });
          if (overlaps) bookedFutureSlotCount++;
          else availableHours.push(hour);
        }
        if (availableHours.length) {
          let rangeStart = availableHours[0];
          let previousHour = availableHours[0];
          const addRange = (startHour: number, endHour: number) => {
            const key = `${startHour}-${endHour}`;
            const existing = rangesBySpan.get(key);
            if (existing) existing.courtNames.push(court.name);
            else rangesBySpan.set(key, { startHour, endHour, courtId: court.id, courtNames: [court.name] });
          };
          for (const hour of availableHours.slice(1)) {
            if (hour !== previousHour + 1) {
              addRange(rangeStart, previousHour + 1);
              rangeStart = hour;
            }
            previousHour = hour;
          }
          addRange(rangeStart, previousHour + 1);
        }
      }
      const availableRanges = [...rangesBySpan.values()].sort((a, b) => a.startHour - b.startHour);
      const scheduleStatus: "open" | "closed" | "unpublished" = spans.size ? "open" : configuredSchedules ? "closed" : "unpublished";
      return {
        date: dateString,
        dayName: date.toLocaleDateString("en-PH", { weekday: "long", timeZone: "UTC" }),
        openHours: spans.size === 0 ? null : spans.size === 1 ? [...spans][0] : "Varies by court",
        scheduleStatus,
        emptyReason: (availableRanges.length ? null : spans.size === 0 ? configuredSchedules ? "closed" : "unpublished" : futureSlotCount === 0 ? "passed" : bookedFutureSlotCount >= futureSlotCount ? "fully_booked" : "unavailable") as "fully_booked" | "passed" | "closed" | "unpublished" | "unavailable" | null,
        availableRanges,
      };
    });
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6);
    return {
      venueId: venue.id, venueName: venue.business_name,
      location: `${venue.barangay}, ${venue.city}, ${venue.province}`,
      todayDate: dateKey(new Date()),
      weekStart, weekEnd: end.toISOString().slice(0, 10),
      currentWeekStart: currentWeekStartKey(new Date()), days,
    };
  } catch (error) {
    console.error("Unable to load the venue week schedule from Supabase.", error);
    return null;
  }
}

export async function getCourtDetails(venueId: string) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return undefined;
  try {
    const supabase = await createClient();
    const { data: venue, error } = await supabase.from("venues")
      .select("id,owner_id,business_name,description,street_address,barangay,city,province,status,courts(id,name,surface,setting,hourly_rate_php,is_active,schedule_repeats_weekly)")
      .eq("status", "published").maybeSingle();
    if (error || !venue || venue.id !== venueId) return undefined;
    const activeCourts = venue.courts.filter((unit: CourtUnitRow) => unit.is_active);
    const courtIds = activeCourts.map((unit: CourtUnitRow) => unit.id);
    const dateStart = dateKey(new Date());
    const dateEndUtc = new Date(`${dateStart}T12:00:00Z`); dateEndUtc.setUTCDate(dateEndUtc.getUTCDate() + 30);
    const dateEnd = dateEndUtc.toISOString().slice(0, 10);
    const [hoursResult, bookingsResult, weeklyOverridesResult] = await Promise.all([
      supabase.from("court_weekly_hours").select("court_id,weekday,opens_at,closes_at,is_closed").in("court_id", courtIds),
      supabase.from("bookings").select("court_id,starts_at,ends_at,status").in("court_id", courtIds),
      supabase.from("court_weekly_overrides").select("court_id,week_start,weekday,opens_at,closes_at,is_closed").in("court_id", courtIds).gte("week_start", weekStartKey(dateStart)).lte("week_start", dateEnd),
    ]);
    if (hoursResult.error || bookingsResult.error || weeklyOverridesResult.error) throw hoursResult.error ?? bookingsResult.error ?? weeklyOverridesResult.error;
    const mapped = mapVenue(venue as VenueRow);
    if (!mapped) return undefined;
    const { data: ownerContact, error: ownerContactError } = await supabase.rpc("get_published_venue_owner_contact", { p_venue_id: venue.id });
    if (ownerContactError) console.error("Unable to load the venue owner's public contact details.", ownerContactError);
    const contact = Array.isArray(ownerContact) ? ownerContact[0] : ownerContact;
    const schedules = Object.fromEntries(activeCourts.map((unit: CourtUnitRow) => [unit.id, buildSchedule((hoursResult.data ?? []) as HoursRow[], unit.id)]));
    const repeats = Object.fromEntries(activeCourts.map((unit: CourtUnitRow) => [unit.id, !!unit.schedule_repeats_weekly]));
    return {
      ...mapped,
      owner: { ...mapped.owner, fullName: contact?.owner_name || "Venue owner", phone: contact?.owner_phone || "" },
      schedules, scheduleRepeatsWeekly: repeats,
      liveBookings: (bookingsResult.data ?? []) as BookingRow[],
      weeklyOverrides: (weeklyOverridesResult.data ?? []) as CourtWeekOverride[],
    };
  } catch (error) {
    console.error("Unable to load venue details from Supabase.", error);
    return undefined;
  }
}
