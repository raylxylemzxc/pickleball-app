"use client";

import { type Court, type CourtWeekOverride, type Weekday, type WeeklySchedule } from "@/lib/domain";
import { Badge } from "@/components/ui/badge";
import { formatPhp } from "@/lib/format";
import { CANCELLATION_CUTOFF_HOURS } from "@/lib/cancellation";
import { overlapsBooking, useCourtSchedulePicker } from "@/hooks/use-court-schedule-picker";

type LiveBooking = { court_id: string; starts_at: string; ends_at: string; status: string };
const weekdayLabels: Record<Weekday, string> = {
  monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday",
  friday: "Friday", saturday: "Saturday", sunday: "Sunday",
};
function formatTime(hour: number) {
  const displayHour = ((hour % 24) + 24) % 24;
  return `${displayHour % 12 || 12}:00 ${displayHour >= 12 ? "PM" : "AM"}`;
}

type CourtSchedulePickerProps = {
  court: Court; serverNow: number; schedules: Record<string, WeeklySchedule>; liveBookings?: LiveBooking[];
  weeklyOverrides?: CourtWeekOverride[]; scheduleRepeatsWeekly?: Record<string, boolean>;
  initialDateKey?: string; initialCourtId?: string; initialStartHour?: number;
};

export function CourtSchedulePicker(props: CourtSchedulePickerProps) {
  const { court } = props;
  const {
    dateKey, minDateKey, maxDateKey, isPastHour, selectedWeekday, selectedUnitId, setSelectedUnitId, startHour, endHour, setEndHour,
    bookingPending, bookingMessage, createBooking, chooseStart, chooseDate, resetSelection, weekOverride,
    repeatsThisCourt, hours, dateBookings, hourSegments, startOptions, endOptions, selectedUnit, duration, selectedRate, cancellationLocked,
  } = useCourtSchedulePicker(props);  return <section aria-labelledby="schedule-title" className="w-full min-w-0 max-w-full overflow-hidden rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Court availability</p><h2 id="schedule-title" className="mt-2 text-2xl font-black">Choose a time range</h2><p className="mt-2 text-sm text-muted">Pick a start and end time. Booked hours stay visible on the schedule.</p></div><Badge tone="success">Live schedule</Badge></div>

    <div className="mt-6 grid min-w-0 gap-4 sm:grid-cols-2"><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">Court<select aria-label="Court" value={selectedUnitId} onChange={event => { setSelectedUnitId(event.target.value); resetSelection(); }} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent">{court.courtUnits.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">Date<input aria-label="Date" type="date" min={minDateKey} max={maxDateKey} value={dateKey} onChange={event => chooseDate(event.target.value)} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent" /></label></div>

    <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl bg-paper px-4 py-3"><div><p className="text-sm font-bold">{weekdayLabels[selectedWeekday]}{weekOverride ? " · Custom week" : ""}</p><p className="mt-0.5 text-xs text-muted">{hours ? `${formatTime(Number(hours.open.slice(0, 2)))} - ${formatTime(Number(hours.close.slice(0, 2)))}` : "Closed"}</p></div><div className="flex flex-wrap gap-4 text-[11px] font-medium text-muted"><span><span className="mr-1 inline-block size-2 rounded-full bg-hellblau-border"/>Available</span><span><span className="mr-1 inline-block size-2 rounded-full bg-booked"/>Booked</span><span><span className="mr-1 inline-block size-2 rounded-full bg-chocolate-wash"/>Selected</span><span><span className="mr-1 inline-block size-2 rounded-full bg-line"/>Past</span></div></div>

    {hours ? <><div className="mt-5 min-w-0"><p className="mb-2 text-sm font-bold">Hourly schedule</p><div className="flex min-w-0 snap-x gap-2 overflow-x-auto pb-2">{hourSegments.map(segment => {
      const matchingBooking = dateBookings.find(booking => overlapsBooking(segment.start, segment.end, booking.start, booking.start + booking.durationHours));
      const isSelected = startHour !== null && endHour !== null && segment.start >= startHour && segment.end <= endHour;
      const status = isSelected ? "Selected" : matchingBooking ? "Booked" : isPastHour(segment.start) ? "Past" : "Available";
      const blockClass = isSelected ? "border-chocolate-strong bg-chocolate-wash text-chocolate-ink" : matchingBooking ? "border-booked bg-booked-soft text-booked-text" : status === "Past" ? "border-line bg-paper text-muted" : "border-hellblau-border bg-hellblau-soft text-hellblau-deep";
      return <div key={segment.start} aria-label={`${formatTime(segment.start)} to ${formatTime(segment.end)}: ${status}`} className={`min-w-[5.4rem] shrink-0 snap-start rounded-xl border px-2.5 py-3 text-center ${blockClass}`}><span className="block whitespace-nowrap text-[11px] font-bold">{formatTime(segment.start)}</span><span className="my-1 block text-[10px] opacity-70">to {formatTime(segment.end)}</span><span className="block text-[10px] font-semibold">{status}</span></div>;
    })}</div></div>

    {!startOptions.length ? <p className="mt-5 rounded-xl bg-paper p-4 text-sm text-muted">No available hours for this court on this date.</p> : <div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2"><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">Start time<select aria-label="Start time" value={startHour ?? ""} onChange={event => chooseStart(event.target.value)} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent"><option value="">Choose a start time</option>{startOptions.map(segment => <option key={segment.start} value={segment.start}>{formatTime(segment.start)}</option>)}</select></label><label className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted">End time<select aria-label="End time" value={endHour ?? ""} disabled={startHour === null} onChange={event => setEndHour(event.target.value ? Number(event.target.value) : null)} className="mt-2 w-full min-w-0 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink outline-none focus:border-accent disabled:bg-paper disabled:text-booked-text"><option value="">{startHour === null ? "Choose a start time first" : "Choose an end time"}</option>{endOptions.map(end => <option key={end} value={end}>{formatTime(end)} ({end - (startHour ?? end)} {end - (startHour ?? end) === 1 ? "hour" : "hours"})</option>)}</select></label></div>}

    {startHour !== null && endHour !== null && <div className="mt-5 rounded-2xl bg-chocolate-wash p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-bold">{selectedUnit?.name} · {formatTime(startHour)} - {formatTime(endHour)} · {duration} {duration === 1 ? "hour" : "hours"}</p><p className="mt-1 text-xs text-muted">{dateKey} · {formatPhp(selectedRate * duration)} total</p></div><Badge tone="success">Ready to book</Badge></div><p className="mt-3 text-xs font-semibold text-chocolate-ink">{cancellationLocked ? `This game starts within ${CANCELLATION_CUTOFF_HOURS} hours, so you won't be able to cancel it online.` : `You can cancel up to ${CANCELLATION_CUTOFF_HOURS} hours before the start time.`}</p><button type="button" onClick={createBooking} disabled={bookingPending} className="mt-4 w-full rounded-full bg-ink px-5 py-3 text-sm font-bold text-white transition hover:bg-ink/90 disabled:cursor-wait disabled:opacity-60">{bookingPending ? "Booking…" : "Confirm booking"}</button></div>}
    {bookingMessage && <div role={bookingMessage.type === "error" ? "alert" : "status"} className={`mt-4 rounded-xl p-3 text-sm ${bookingMessage.type === "error" ? "bg-danger-soft text-danger" : bookingMessage.type === "warning" ? "bg-chocolate-wash text-chocolate-ink" : "bg-chocolate-wash text-hellblau-deep"}`}><p>{bookingMessage.text}</p>{bookingMessage.type === "success" && <a href="/bookings" className="mt-2 inline-block font-bold underline underline-offset-2">View my bookings</a>}</div>}
    </> : <p className="mt-5 rounded-xl bg-paper p-4 text-sm font-medium text-muted">This court is closed on {weekdayLabels[selectedWeekday]}.</p>}

    <p className="mt-5 text-xs leading-5 text-muted">Availability is read from this court&apos;s schedule and active reservations. {repeatsThisCourt ? "Weekly hours repeat unless a selected week has a custom schedule." : "Schedules are set week by week."} Confirmed bookings immediately block the selected court and time.</p>
  </section>;
}
