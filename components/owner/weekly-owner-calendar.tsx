type CalendarBooking = { startMinute: number; endMinute: number; status: string; continues: boolean };
export type OwnerCalendarDay = {
  date: string;
  weekday: number;
  dayName: string;
  isToday: boolean;
  courts: {
    id: string;
    name: string;
    startMinute: number | null;
    endMinute: number | null;
    scheduleState: "open" | "closed" | "unpublished";
    bookings: CalendarBooking[];
  }[];
};

function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${date}T12:00:00Z`));
}

function timeLabel(totalMinutes: number) {
  const minuteOfDay = ((totalMinutes % 1440) + 1440) % 1440;
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const label = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(new Date(Date.UTC(2020, 0, 1, hour, minute)));
  return totalMinutes >= 1440 ? `${label} +1` : label;
}

function compactTimeLabel(totalMinutes: number) {
  const hour24 = Math.floor((((totalMinutes % 1440) + 1440) % 1440) / 60);
  return `${hour24 % 12 || 12}${hour24 < 12 ? "a" : "p"}`;
}

export function WeeklyOwnerCalendar({ days, weekStart, weekEnd }: { days: OwnerCalendarDay[]; weekStart: string; weekEnd: string }) {
  const weekLabel = `${dayLabel(weekStart)} – ${dayLabel(weekEnd)}, ${weekStart.slice(0, 4)}`;
  const ranges = days.flatMap(day => day.courts.flatMap(court => [
    ...(court.startMinute === null || court.endMinute === null ? [] : [{ start: court.startMinute, end: court.endMinute }]),
    ...court.bookings.map(booking => ({ start: booking.startMinute, end: booking.endMinute })),
  ]));
  const earliest = ranges.length ? Math.min(...ranges.map(range => range.start)) : 6 * 60;
  const latest = ranges.length ? Math.max(...ranges.map(range => range.end)) : 22 * 60;
  let axisStart = Math.floor(Math.max(0, earliest) / 60) * 60;
  let axisEnd = Math.min(24 * 60, Math.max(axisStart + 60, Math.ceil(latest / 60) * 60));
  if (axisEnd - axisStart < 8 * 60) {
    if (axisEnd === 24 * 60) axisStart = Math.max(0, axisEnd - 8 * 60);
    else axisEnd = Math.min(24 * 60, axisStart + 8 * 60);
  }
  const pxPerHour = 32;
  const timelineHeight = ((axisEnd - axisStart) / 60) * pxPerHour;
  const hours = Array.from({ length: (axisEnd - axisStart) / 60 + 1 }, (_, index) => axisStart + index * 60);

  function blockPosition(startMinute: number, endMinute: number) {
    const start = Math.max(axisStart, startMinute);
    const end = Math.min(axisEnd, endMinute);
    return {
      top: ((start - axisStart) / 60) * pxPerHour,
      height: Math.max(12, ((end - start) / 60) * pxPerHour),
    };
  }

  return <section aria-labelledby="weekly-calendar-heading" className="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-7">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Whole venue</p>
        <h2 id="weekly-calendar-heading" className="mt-2 text-2xl font-black">This week’s schedule</h2>
        <p className="mt-1 text-sm text-muted">Court hours and reservations for {weekLabel}.</p>
      </div>
      <a href="/owner/setup#court-schedules" className="text-sm font-bold text-hellblau-deep hover:underline">Edit court schedules →</a>
    </div>

    <div className="mt-5 flex flex-wrap gap-4 text-xs font-semibold text-muted" aria-label="Calendar key">
      <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full bg-chocolate" />Booked</span>
    </div>

    <div className="mt-4 overflow-x-auto overflow-y-hidden rounded-2xl border border-line">
      <div className="grid min-w-[680px] w-full grid-cols-[64px_repeat(7,minmax(0,1fr))]">
        <div className="sticky left-0 top-0 z-30 border-b border-r border-line bg-paper p-2 text-[10px] font-bold uppercase tracking-wide text-muted">Time</div>
        {days.map(day => <header key={day.date} className={`sticky top-0 z-20 border-b border-r border-line p-2 ${day.isToday ? "bg-hellblau-soft" : "bg-paper"}`}>
          <p className="text-xs font-extrabold">{day.dayName}</p>
          <p className={`text-[11px] ${day.isToday ? "font-bold text-hellblau-deep" : "text-muted"}`}>{dayLabel(day.date)}{day.isToday ? " · Today" : ""}</p>
          {day.courts.length > 0 && <div className="mt-2 flex gap-1 overflow-hidden">{day.courts.map(court => <span key={court.id} title={court.name} className="min-w-0 flex-1 truncate rounded bg-surface/80 px-1 py-0.5 text-[9px] font-semibold text-muted">{court.name}</span>)}</div>}
        </header>)}

        <div className="sticky left-0 z-10 relative border-r border-line bg-surface" style={{ height: `${timelineHeight}px` }}>
          {hours.map(hour => <div key={hour} className="absolute right-2 whitespace-nowrap bg-surface px-1 text-[10px] font-medium text-muted" style={{ top: `${((hour - axisStart) / 60) * pxPerHour + 3}px` }}>{timeLabel(hour)}</div>)}
        </div>
        {days.map(day => <div key={day.date} className={`relative border-r border-line ${day.isToday ? "bg-hellblau-soft/20" : "bg-surface"}`} style={{ height: `${timelineHeight}px`, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${pxPerHour - 1}px, var(--color-line) ${pxPerHour - 1}px, var(--color-line) ${pxPerHour}px)` }}>
          {day.courts.map((court, index) => {
            const laneWidth = 100 / Math.max(1, day.courts.length);
            const laneStyle = { left: `${index * laneWidth}%`, width: `${laneWidth}%` };
            return <div key={court.id} className="absolute inset-y-0 border-r border-dashed border-line/80 last:border-r-0" style={laneStyle}>
              {court.bookings.map((booking, bookingIndex) => {
                const start = Math.max(axisStart, booking.startMinute);
                const end = Math.min(axisEnd, booking.endMinute);
                if (end <= start) return null;
                const position = blockPosition(start, end);
                return <a key={`${booking.startMinute}-${bookingIndex}`} href="/bookings?view=owner" className="absolute inset-x-1 z-[2] overflow-hidden rounded-lg border border-chocolate bg-chocolate px-0.5 py-0.5 text-center text-[8px] font-bold leading-[10px] text-white shadow-sm hover:bg-chocolate/90" style={{ top: `${position.top}px`, height: `${position.height}px` }} title={`${booking.continues ? "Continues · " : ""}${timeLabel(booking.startMinute)} – ${timeLabel(booking.endMinute)} · ${court.name} · ${booking.status.replaceAll("_", " ")}`}>
                  <span className="block">Booked</span><span className="block font-medium">{compactTimeLabel(booking.startMinute)}–{compactTimeLabel(booking.endMinute)}</span>
                </a>;
              })}
            </div>;
          })}
          {!day.courts.length && <p className="absolute inset-x-1 top-3 text-center text-[10px] text-muted">No courts</p>}
        </div>)}
      </div>
    </div>
    <p className="mt-3 text-xs text-muted">Times are shown in Philippine time. Select a booked block to manage reservations.</p>
  </section>;
}
