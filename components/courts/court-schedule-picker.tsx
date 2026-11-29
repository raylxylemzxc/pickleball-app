"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { weekdays, type Court, type CourtWeekOverride, type Weekday, type WeeklySchedule } from "@/lib/domain";
import { Badge } from "@/components/ui/badge";
import { formatPhp } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

const weekdayLabels: Record<Weekday, string> = {
  monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday",
  friday: "Friday", saturday: "Saturday", sunday: "Sunday",
};

function addDays(date: Date, amount: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
}

function toDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateOffsetFromToday(dateKey?: string) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return 0;
  const [year, month, day] = dateKey.split("-").map(Number);
  const today = new Date();
  const targetDay = new Date(year, month - 1, day);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const offset = Math.round((targetDay.getTime() - todayStart.getTime()) / 86_400_000);
  return Math.max(0, Math.min(30, offset));
}

function weekdayFor(date: Date): Weekday {
  return weekdays[(date.getDay() + 6) % 7];
}

function formatTime(hour: number) {
  const displayHour = ((hour % 24) + 24) % 24;
  const suffix = displayHour >= 12 ? "PM" : "AM";
  return `${displayHour % 12 || 12}:00 ${suffix}`;
}

function overlapsBooking(start: number, end: number, bookingStart: number, bookingEnd: number) {
  return start < bookingEnd && bookingStart < end;
}

function hourRelativeToSelectedDate(timestamp: string, selectedDate: Date) {
  const value = new Date(timestamp);
  const datePart = toDateKey(value);
  const selectedPart = toDateKey(selectedDate);
  const dayOffset = Math.round((new Date(`${datePart}T00:00:00`).getTime() - new Date(`${selectedPart}T00:00:00`).getTime()) / 86_400_000);
  const hour = Number(value.toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "2-digit", hourCycle: "h23" }));
  return hour + dayOffset * 24;
}

type LiveBooking = { court_id: string; starts_at: string; ends_at: string; status: string };

export function CourtSchedulePicker({ court, schedules, liveBookings, weeklyOverrides = [], scheduleRepeatsWeekly = {}, initialDateKey, initialCourtId, initialStartHour }: { court: Court; schedules: Record<string, WeeklySchedule>; liveBookings?: LiveBooking[]; weeklyOverrides?: CourtWeekOverride[]; scheduleRepeatsWeekly?: Record<string, boolean>; initialDateKey?: string; initialCourtId?: string; initialStartHour?: number }) {
  const router = useRouter();
  const [selectedDateOffset, setSelectedDateOffset] = useState(() => dateOffsetFromToday(initialDateKey));
  const [selectedUnitId, setSelectedUnitId] = useState(() => court.courtUnits.find(unit => unit.id === initialCourtId)?.id ?? court.courtUnits[0]?.id ?? "");
  const [startHour, setStartHour] = useState<number | null>(() => initialStartHour ?? null);
  const [endHour, setEndHour] = useState<number | null>(() => initialStartHour === undefined ? null : initialStartHour + 1);
  const [bookings, setBookings] = useState(liveBookings ?? []);
  const [bookingPending, setBookingPending] = useState(false);
  const [bookingMessage, setBookingMessage] = useState<{ type: "success" | "error" | "warning"; text: string } | null>(null);

  useEffect(() => setBookings(liveBookings ?? []), [liveBookings]);

  const today = new Date();
  const selectedDate = addDays(today, selectedDateOffset);
  const selectedWeekday = weekdayFor(selectedDate);
  const dateKey = toDateKey(selectedDate);
  const weekStart = new Date(selectedDate);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  const weekStartKey = toDateKey(weekStart);
  const weekOverride = weeklyOverrides.find(item => item.court_id === selectedUnitId && item.week_start === weekStartKey && item.weekday === selectedDate.getDay());
  const schedule = schedules[selectedUnitId] ?? { monday: null, tuesday: null, wednesday: null, thursday: null, friday: null, saturday: null, sunday: null };
  const repeatsThisCourt = scheduleRepeatsWeekly[selectedUnitId] ?? false;
  const weeklyHours = weekOverride
    ? weekOverride.is_closed || !weekOverride.opens_at || !weekOverride.closes_at
      ? null
      : { open: weekOverride.opens_at.slice(0, 5), close: weekOverride.closes_at.slice(0, 5) }
    : repeatsThisCourt ? schedule[selectedWeekday] : null;
  const hours = weeklyHours;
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

  const resetSelection = useCallback(() => {
    setStartHour(null);
    setEndHour(null);
  }, []);
  const startOptions = hourSegments.filter(segment => !dateBookings.some(booking => overlapsBooking(segment.start, segment.end, booking.start, booking.start + booking.durationHours)));
  useEffect(() => {
    if (startHour !== null && !startOptions.some(segment => segment.start === startHour)) resetSelection();
  }, [resetSelection, startHour, startOptions]);
  const endOptions = startHour === null ? [] : hourSegments
    .map(segment => segment.end)
    .filter((end, index, all) => all.indexOf(end) === index && end > startHour)
    .filter(end => !dateBookings.some(booking => overlapsBooking(startHour, end, booking.start, booking.start + booking.durationHours)));

  function chooseStart(value: string) {
    setBookingMessage(null);
    if (!value) {
      resetSelection();
      return;
    }
    const nextStart = Number(value);
    setStartHour(nextStart);
    setEndHour(nextStart + 1);
  }

  function hourToManilaIso(hour: number) {
    const normalizedDate = new Date(Date.UTC(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + Math.floor(hour / 24), (hour % 24) - 8));
    return normalizedDate.toISOString();
  }

  async function createBooking() {
    if (startHour === null || endHour === null || !selectedUnitId || bookingPending) return;
    setBookingPending(true);
    setBookingMessage(null);
    const startsAt = hourToManilaIso(startHour);
    const endsAt = hourToManilaIso(endHour);
    const supabase = createClient();
    const { error } = await supabase.rpc("create_booking", {
      p_court_id: selectedUnitId,
      p_service_date: dateKey,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
    });
    setBookingPending(false);
    if (error) {
      const message = error.code === "PGRST202"
        ? "Booking setup is not active in Supabase yet. Apply the booking migration, then try again."
        : error.message || "We couldn't create the booking. Please try again.";
      setBookingMessage({ type: "error", text: message });
      router.refresh();
      return;
    }
    setBookings(current => [...current, { court_id: selectedUnitId, starts_at: startsAt, ends_at: endsAt, status: "confirmed" }]);
    setBookingMessage({ type: "success", text: "Your court is booked. You and the venue owner can see the reservation in your notifications." });
    const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    window.dispatchEvent(new CustomEvent("rally-notifications-count", { detail: count ?? 0 }));
    setStartHour(null);
    setEndHour(null);
    router.refresh();
  }

  const selectedUnit = court.courtUnits.find(unit => unit.id === selectedUnitId);
  const duration = startHour !== null && endHour !== null ? endHour - startHour : 0;
  const selectedRate = selectedUnit?.hourlyRatePhp ?? court.hourlyRatePhp;

  return <section aria-labelledby="schedule-title" className="w-full min-w-0 max-w-full overflow-hidden rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Court availability</p><h2 id="schedule-title" className="mt-2 text-2xl font-black">Choose a time range</h2><p className="mt-2 text-sm text-muted">Pick a start and end time. Booked hours stay visible on the schedule.</p></div><Badge tone="success">Live schedule</Badge></div>

    <div className="mt-6 grid min-w-0 gap-4 sm:grid-cols-2"><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">Court<select aria-label="Court" value={selectedUnitId} onChange={event => { setSelectedUnitId(event.target.value); resetSelection(); }} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent">{court.courtUnits.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">Date<input aria-label="Date" type="date" min={toDateKey(today)} max={toDateKey(addDays(today, 30))} value={toDateKey(selectedDate)} onChange={event => { const [year, month, day] = event.target.value.split("-").map(Number); const offset = Math.round((new Date(year, month - 1, day).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000); if (offset >= 0 && offset <= 30) { setSelectedDateOffset(offset); resetSelection(); } }} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent" /></label></div>

    <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl bg-paper px-4 py-3"><div><p className="text-sm font-bold">{weekdayLabels[selectedWeekday]}{weekOverride ? " · Custom week" : ""}</p><p className="mt-0.5 text-xs text-muted">{hours ? `${formatTime(Number(hours.open.slice(0, 2)))} - ${formatTime(Number(hours.close.slice(0, 2)))}` : "Closed"}</p></div><div className="flex flex-wrap gap-4 text-[11px] font-medium text-muted"><span><span className="mr-1 inline-block size-2 rounded-full bg-hellblau-border"/>Available</span><span><span className="mr-1 inline-block size-2 rounded-full bg-booked"/>Booked</span><span><span className="mr-1 inline-block size-2 rounded-full bg-chocolate-wash"/>Selected</span></div></div>

    {hours ? <><div className="mt-5 min-w-0"><p className="mb-2 text-sm font-bold">Hourly schedule</p><div className="flex min-w-0 snap-x gap-2 overflow-x-auto pb-2">{hourSegments.map(segment => {
      const matchingBooking = dateBookings.find(booking => overlapsBooking(segment.start, segment.end, booking.start, booking.start + booking.durationHours));
      const isSelected = startHour !== null && endHour !== null && segment.start >= startHour && segment.end <= endHour;
      const status = isSelected ? "Selected" : matchingBooking ? "Booked" : "Available";
      const blockClass = isSelected ? "border-chocolate-strong bg-chocolate-wash text-chocolate-ink" : matchingBooking ? "border-booked bg-booked-soft text-booked-text" : "border-hellblau-border bg-hellblau-soft text-hellblau-deep";
      return <div key={segment.start} aria-label={`${formatTime(segment.start)} to ${formatTime(segment.end)}: ${status}`} className={`min-w-[5.4rem] shrink-0 snap-start rounded-xl border px-2.5 py-3 text-center ${blockClass}`}><span className="block whitespace-nowrap text-[11px] font-bold">{formatTime(segment.start)}</span><span className="my-1 block text-[10px] opacity-70">to {formatTime(segment.end)}</span><span className="block text-[10px] font-semibold">{status}</span></div>;
    })}</div></div>

    {!startOptions.length ? <p className="mt-5 rounded-xl bg-paper p-4 text-sm text-muted">No available hours for this court on this date.</p> : <div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2"><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">Start time<select aria-label="Start time" value={startHour ?? ""} onChange={event => chooseStart(event.target.value)} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent"><option value="">Choose a start time</option>{startOptions.map(segment => <option key={segment.start} value={segment.start}>{formatTime(segment.start)}</option>)}</select></label><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">End time<select aria-label="End time" value={endHour ?? ""} disabled={startHour === null} onChange={event => setEndHour(event.target.value ? Number(event.target.value) : null)} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent disabled:bg-paper disabled:text-booked-text"><option value="">{startHour === null ? "Choose a start time first" : "Choose an end time"}</option>{endOptions.map(end => <option key={end} value={end}>{formatTime(end)} ({end - (startHour ?? end)} {end - (startHour ?? end) === 1 ? "hour" : "hours"})</option>)}</select></label></div>}

    {startHour !== null && endHour !== null && <div className="mt-5 rounded-2xl bg-chocolate-wash p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-bold">{selectedUnit?.name} · {formatTime(startHour)} - {formatTime(endHour)} · {duration} {duration === 1 ? "hour" : "hours"}</p><p className="mt-1 text-xs text-muted">{dateKey} · {formatPhp(selectedRate * duration)} total</p></div><Badge tone="success">Ready to book</Badge></div><button type="button" onClick={createBooking} disabled={bookingPending} className="mt-4 w-full rounded-full bg-ink px-5 py-3 text-sm font-bold text-white transition hover:bg-ink/90 disabled:cursor-wait disabled:opacity-60">{bookingPending ? "Booking…" : "Confirm booking"}</button></div>}
    {bookingMessage && <div role={bookingMessage.type === "error" ? "alert" : "status"} className={`mt-4 rounded-xl p-3 text-sm ${bookingMessage.type === "error" ? "bg-danger-soft text-danger" : bookingMessage.type === "warning" ? "bg-chocolate-wash text-chocolate-ink" : "bg-chocolate-wash text-hellblau-deep"}`}><p>{bookingMessage.text}</p>{bookingMessage.type === "success" && <a href="/bookings" className="mt-2 inline-block font-bold underline underline-offset-2">View my bookings</a>}</div>}
    </> : <p className="mt-5 rounded-xl bg-paper p-4 text-sm font-medium text-muted">This court is closed on {weekdayLabels[selectedWeekday]}.</p>}

    <p className="mt-5 text-xs leading-5 text-muted">Availability is read from this court&apos;s schedule and active reservations. {repeatsThisCourt ? "Weekly hours repeat unless a selected week has a custom schedule." : "Schedules are set week by week."} Confirmed bookings immediately block the selected court and time.</p>
  </section>;
}
