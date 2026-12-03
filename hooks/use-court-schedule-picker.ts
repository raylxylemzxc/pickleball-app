"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { weekdays, type Court, type CourtWeekOverride, type Weekday, type WeeklySchedule } from "@/lib/domain";
import { createClient } from "@/lib/supabase/client";

type LiveBooking = { court_id: string; starts_at: string; ends_at: string; status: string };
const emptySchedule: WeeklySchedule = { monday: null, tuesday: null, wednesday: null, thursday: null, friday: null, saturday: null, sunday: null };

export function addDays(date: Date, amount: number) { const result = new Date(date); result.setDate(result.getDate() + amount); return result; }
export function toDateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function dateOffsetFromToday(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 0;
  const [year, month, day] = value.split("-").map(Number);
  const today = new Date();
  const target = new Date(year, month - 1, day);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.min(30, Math.round((target.getTime() - todayStart.getTime()) / 86_400_000)));
}
export function overlapsBooking(start: number, end: number, bookingStart: number, bookingEnd: number) { return start < bookingEnd && bookingStart < end; }
function hourRelativeToSelectedDate(timestamp: string, selectedDate: Date) {
  const value = new Date(timestamp);
  const datePart = toDateKey(value);
  const selectedPart = toDateKey(selectedDate);
  const dayOffset = Math.round((new Date(`${datePart}T00:00:00`).getTime() - new Date(`${selectedPart}T00:00:00`).getTime()) / 86_400_000);
  const hour = Number(value.toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "2-digit", hourCycle: "h23" }));
  return hour + dayOffset * 24;
}

export function useCourtSchedulePicker({ court, schedules, liveBookings = [], weeklyOverrides = [], scheduleRepeatsWeekly = {}, initialDateKey, initialCourtId, initialStartHour }: {
  court: Court; schedules: Record<string, WeeklySchedule>; liveBookings?: LiveBooking[]; weeklyOverrides?: CourtWeekOverride[];
  scheduleRepeatsWeekly?: Record<string, boolean>; initialDateKey?: string; initialCourtId?: string; initialStartHour?: number;
}) {
  const router = useRouter();
  const [selectedDateOffset, setSelectedDateOffset] = useState(() => dateOffsetFromToday(initialDateKey));
  const [selectedUnitId, setSelectedUnitId] = useState(() => court.courtUnits.find(unit => unit.id === initialCourtId)?.id ?? court.courtUnits[0]?.id ?? "");
  const [startHour, setStartHour] = useState<number | null>(() => initialStartHour ?? null);
  const [endHour, setEndHour] = useState<number | null>(() => initialStartHour === undefined ? null : initialStartHour + 1);
  const [bookings, setBookings] = useState(liveBookings);
  const [bookingPending, setBookingPending] = useState(false);
  const [bookingMessage, setBookingMessage] = useState<{ type: "success" | "error" | "warning"; text: string } | null>(null);
  useEffect(() => setBookings(liveBookings), [liveBookings]);

  const today = new Date();
  const selectedDate = addDays(today, selectedDateOffset);
  const weekday = weekdays[(selectedDate.getDay() + 6) % 7] as Weekday;
  const dateKey = toDateKey(selectedDate);
  const weekStart = new Date(selectedDate);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  const weekStartKey = toDateKey(weekStart);
  const weekOverride = weeklyOverrides.find(item => item.court_id === selectedUnitId && item.week_start === weekStartKey && item.weekday === selectedDate.getDay());
  const repeatsThisCourt = scheduleRepeatsWeekly[selectedUnitId] ?? false;
  const schedule = schedules[selectedUnitId] ?? emptySchedule;
  const hours = useMemo(() => weekOverride
    ? weekOverride.is_closed || !weekOverride.opens_at || !weekOverride.closes_at ? null : { open: weekOverride.opens_at.slice(0, 5), close: weekOverride.closes_at.slice(0, 5) }
    : repeatsThisCourt ? schedule[weekday] : null, [weekOverride, repeatsThisCourt, schedule, weekday]);
  const dateBookings = bookings
    .filter(booking => booking.court_id === selectedUnitId && ["awaiting_payment", "payment_reported", "confirmed"].includes(booking.status))
    .map(booking => ({ start: hourRelativeToSelectedDate(booking.starts_at, selectedDate), durationHours: (new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()) / 3_600_000 }))
    .filter(booking => booking.start < 48 && booking.start + booking.durationHours > 0);
  const hourSegments = useMemo(() => {
    if (!hours) return [];
    const open = Number(hours.open.slice(0, 2));
    const close = Number(hours.close.slice(0, 2));
    const end = close <= open ? close + 24 : close;
    return Array.from({ length: Math.max(0, end - open) }, (_, index) => ({ start: open + index, end: open + index + 1 }));
  }, [hours]);
  const resetSelection = useCallback(() => { setStartHour(null); setEndHour(null); }, []);
  const startOptions = hourSegments.filter(segment => !dateBookings.some(booking => overlapsBooking(segment.start, segment.end, booking.start, booking.start + booking.durationHours)));
  useEffect(() => {
    if (startHour !== null && !startOptions.some(segment => segment.start === startHour)) resetSelection();
  }, [resetSelection, startHour, startOptions]);
  const endOptions = startHour === null ? [] : hourSegments.map(segment => segment.end)
    .filter((end, index, all) => all.indexOf(end) === index && end > startHour)
    .filter(end => !dateBookings.some(booking => overlapsBooking(startHour, end, booking.start, booking.start + booking.durationHours)));

  function chooseStart(value: string) {
    setBookingMessage(null);
    if (!value) return resetSelection();
    const nextStart = Number(value);
    setStartHour(nextStart);
    setEndHour(nextStart + 1);
  }
  function chooseDate(value: string) {
    const [year, month, day] = value.split("-").map(Number);
    const offset = Math.round((new Date(year, month - 1, day).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
    if (offset >= 0 && offset <= 30) { setSelectedDateOffset(offset); resetSelection(); }
  }
  function hourToManilaIso(hour: number) {
    return new Date(Date.UTC(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + Math.floor(hour / 24), (hour % 24) - 8)).toISOString();
  }
  async function createBooking() {
    if (startHour === null || endHour === null || !selectedUnitId || bookingPending) return;
    setBookingPending(true);
    setBookingMessage(null);
    const startsAt = hourToManilaIso(startHour);
    const endsAt = hourToManilaIso(endHour);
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
    today, selectedDate, dateKey, selectedWeekday: weekday, selectedUnitId, setSelectedUnitId, selectedDateOffset, setSelectedDateOffset,
    startHour, endHour, setEndHour, bookingPending, bookingMessage, setBookingMessage, createBooking, chooseStart, chooseDate,
    resetSelection, weekOverride, repeatsThisCourt, hours, dateBookings, hourSegments, startOptions, endOptions, selectedUnit, duration, selectedRate,
  };
}
