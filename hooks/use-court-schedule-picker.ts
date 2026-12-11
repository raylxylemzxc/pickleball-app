"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isPastCancellationCutoff } from "@/lib/cancellation";
import { weekdays, type Court, type CourtWeekOverride, type Weekday, type WeeklySchedule } from "@/lib/domain";
import { createClient } from "@/lib/supabase/client";
import { addDaysToDateKey, bookableDateRange, hasSlotStarted, hoursFromVenueMidnight, isDateKey, scheduleHourRange, venueDateKey, venueSlotStart, weekdayOfDateKey } from "@/lib/venue-time";

type LiveBooking = { court_id: string; starts_at: string; ends_at: string; status: string };
const emptySchedule: WeeklySchedule = { monday: null, tuesday: null, wednesday: null, thursday: null, friday: null, saturday: null, sunday: null };
const startedMessage = { type: "warning" as const, text: "That time has already started. Please choose a later one." };
const cutoffPassedMessage = { type: "warning" as const, text: "Online cancellation for this time has just closed. Confirm again if you still want to book it." };

export function overlapsBooking(start: number, end: number, bookingStart: number, bookingEnd: number) { return start < bookingEnd && bookingStart < end; }

export function useCourtSchedulePicker({ court, serverNow, schedules, liveBookings = [], weeklyOverrides = [], scheduleRepeatsWeekly = {}, initialDateKey, initialCourtId, initialStartHour }: {
  court: Court; serverNow: number; schedules: Record<string, WeeklySchedule>; liveBookings?: LiveBooking[]; weeklyOverrides?: CourtWeekOverride[];
  scheduleRepeatsWeekly?: Record<string, boolean>; initialDateKey?: string; initialCourtId?: string; initialStartHour?: number;
}) {
  const router = useRouter();

  function scheduleFor(unitId: string, dateKey: string) {
    const day = weekdayOfDateKey(dateKey);
    const weekStartKey = addDaysToDateKey(dateKey, -day);
    const weekday = weekdays[(day + 6) % 7] as Weekday;
    const weekOverride = weeklyOverrides.find(item => item.court_id === unitId && item.week_start === weekStartKey && item.weekday === day);
    const repeatsThisCourt = scheduleRepeatsWeekly[unitId] ?? false;
    const hours = weekOverride
      ? weekOverride.is_closed || !weekOverride.opens_at || !weekOverride.closes_at ? null : { open: weekOverride.opens_at.slice(0, 5), close: weekOverride.closes_at.slice(0, 5) }
      : repeatsThisCourt ? (schedules[unitId] ?? emptySchedule)[weekday] : null;
    return { weekday, weekOverride, repeatsThisCourt, hours };
  }
  function dateRangeFor(unitId: string, instant: number) {
    return bookableDateRange(scheduleFor(unitId, addDaysToDateKey(venueDateKey(instant), -1)).hours, instant);
  }

  // Starts from the server's clock so the first client render matches the server's.
  const [now, setNow] = useState(serverNow);
  const [selectedUnitId, setSelectedUnitId] = useState(() => court.courtUnits.find(unit => unit.id === initialCourtId)?.id ?? court.courtUnits[0]?.id ?? "");
  const [initialSelection] = useState(() => {
    const { min, today, max } = dateRangeFor(selectedUnitId, serverNow);
    const start = initialStartHour ?? null;
    if (!initialDateKey) return { dateKey: today, start };
    if (isDateKey(initialDateKey) && initialDateKey >= min && initialDateKey <= max) return { dateKey: initialDateKey, start };
    // A requested start hour only means something on the date it was requested for.
    return { dateKey: isDateKey(initialDateKey) && initialDateKey > max ? max : today, start: null };
  });
  const [pickedDateKey, setPickedDateKey] = useState(initialSelection.dateKey);
  const [startHour, setStartHour] = useState<number | null>(initialSelection.start);
  const [endHour, setEndHour] = useState<number | null>(initialSelection.start === null ? null : initialSelection.start + 1);
  const [bookings, setBookings] = useState(liveBookings);
  const [bookingPending, setBookingPending] = useState(false);
  const [bookingMessage, setBookingMessage] = useState<{ type: "success" | "error" | "warning"; text: string } | null>(null);
  useEffect(() => setBookings(liveBookings), [liveBookings]);
  // How far the device clock trails the server's. A slow clock must not promise a
  // cancellation that cancel_booking will refuse. Set after mount to keep hydration stable.
  const [clockLag, setClockLag] = useState(0);
  useEffect(() => setClockLag(Math.max(0, serverNow - Date.now())), [serverNow]);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") refresh(); };
    refresh();
    // Background tabs throttle timers, so also refresh as soon as the tab returns.
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  const { min: minDateKey, today: todayKey, max: maxDateKey } = dateRangeFor(selectedUnitId, now);
  const dateKey = pickedDateKey >= minDateKey && pickedDateKey <= maxDateKey ? pickedDateKey : todayKey;
  // The picked date can expire while the page is open. Never carry its hours over to another day.
  if (dateKey !== pickedDateKey) {
    setPickedDateKey(dateKey);
    if (startHour !== null) { setStartHour(null); setEndHour(null); setBookingMessage(startedMessage); }
  }
  const { weekday, weekOverride, repeatsThisCourt, hours } = scheduleFor(selectedUnitId, dateKey);
  const dateBookings = bookings
    .filter(booking => booking.court_id === selectedUnitId && ["awaiting_payment", "payment_reported", "confirmed"].includes(booking.status))
    .map(booking => ({ start: hoursFromVenueMidnight(booking.starts_at, dateKey), durationHours: (new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()) / 3_600_000 }))
    .filter(booking => booking.start < 48 && booking.start + booking.durationHours > 0);
  const hourRange = hours ? scheduleHourRange(hours) : null;
  const hourSegments = hourRange ? Array.from({ length: Math.max(0, hourRange.end - hourRange.open) }, (_, index) => ({ start: hourRange.open + index, end: hourRange.open + index + 1 })) : [];
  const isPastHour = (hour: number) => hasSlotStarted(dateKey, hour, now);
  const resetSelection = useCallback(() => { setStartHour(null); setEndHour(null); }, []);
  const startOptions = hourSegments.filter(segment => !isPastHour(segment.start) && !dateBookings.some(booking => overlapsBooking(segment.start, segment.end, booking.start, booking.start + booking.durationHours)));
  useEffect(() => {
    if (startHour === null || startOptions.some(segment => segment.start === startHour)) return;
    if (hasSlotStarted(dateKey, startHour, now)) setBookingMessage(current => current?.type === "success" ? current : startedMessage);
    resetSelection();
  }, [dateKey, now, resetSelection, startHour, startOptions]);
  const endOptions = startHour === null ? [] : hourSegments.map(segment => segment.end)
    .filter((end, index, all) => all.indexOf(end) === index && end > startHour)
    .filter(end => !dateBookings.some(booking => overlapsBooking(startHour, end, booking.start, booking.start + booking.durationHours)));

  const isCancellationClosed = (hour: number, time: number) => isPastCancellationCutoff(venueSlotStart(dateKey, hour), time + clockLag);
  const cancellationLocked = startHour !== null && isCancellationClosed(startHour, now);

  function chooseStart(value: string) {
    setBookingMessage(null);
    if (!value) return resetSelection();
    const nextStart = Number(value);
    setStartHour(nextStart);
    setEndHour(nextStart + 1);
  }
  function chooseDate(value: string) {
    if (isDateKey(value) && value >= minDateKey && value <= maxDateKey) { setPickedDateKey(value); resetSelection(); }
  }
  async function createBooking() {
    if (startHour === null || endHour === null || !selectedUnitId || bookingPending) return;
    // The clock may have passed the start since the last refresh.
    if (hasSlotStarted(dateKey, startHour, Date.now())) {
      setNow(Date.now());
      resetSelection();
      setBookingMessage(startedMessage);
      return;
    }
    // Never book on the promise of a cancellation that has just closed.
    if (!cancellationLocked && isCancellationClosed(startHour, Date.now())) {
      setNow(Date.now());
      setBookingMessage(cutoffPassedMessage);
      return;
    }
    setBookingPending(true);
    setBookingMessage(null);
    const startsAt = new Date(venueSlotStart(dateKey, startHour)).toISOString();
    const endsAt = new Date(venueSlotStart(dateKey, endHour)).toISOString();
    const supabase = createClient();
    const { error } = await supabase.rpc("create_booking", { p_court_id: selectedUnitId, p_service_date: dateKey, p_starts_at: startsAt, p_ends_at: endsAt });
    setBookingPending(false);
    if (error) {
      const message = error.code === "PGRST202" ? "Booking setup is not active in Supabase yet. Apply the booking migration, then try again." : error.message || "We couldn't create the booking. Please try again.";
      setBookingMessage({ type: "error", text: message });
      router.refresh();
      return;
    }
    setBookings(current => [...current, { court_id: selectedUnitId, starts_at: startsAt, ends_at: endsAt, status: "confirmed" }]);
    setBookingMessage({ type: "success", text: "Your court is booked. You and the venue owner can see the reservation in your notifications." });
    const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    window.dispatchEvent(new CustomEvent("rally-notifications-count", { detail: count ?? 0 }));
    resetSelection();
    router.refresh();
  }

  const selectedUnit = court.courtUnits.find(unit => unit.id === selectedUnitId);
  const duration = startHour !== null && endHour !== null ? endHour - startHour : 0;
  const selectedRate = selectedUnit?.hourlyRatePhp ?? court.hourlyRatePhp;
  return {
    dateKey, minDateKey, maxDateKey, isPastHour, selectedWeekday: weekday, selectedUnitId, setSelectedUnitId,
    startHour, endHour, setEndHour, bookingPending, setBookingMessage,
    // "Confirm again" makes no sense once the selection is gone.
    bookingMessage: bookingMessage === cutoffPassedMessage && startHour === null ? null : bookingMessage, createBooking, chooseStart, chooseDate,
    resetSelection, weekOverride, repeatsThisCourt, hours, dateBookings, hourSegments, startOptions, endOptions, selectedUnit, duration, selectedRate, cancellationLocked,
  };
}
