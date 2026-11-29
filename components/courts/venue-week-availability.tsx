import Link from "next/link";

type WeekAvailability = {
  venueId: string;
  venueName: string;
  location: string;
  weekStart: string;
  weekEnd: string;
  currentWeekStart: string;
  todayDate: string;
  days: {
    date: string;
    dayName: string;
    openHours: string | null;
    scheduleStatus: "open" | "closed" | "unpublished";
    emptyReason: "fully_booked" | "passed" | "closed" | "unpublished" | "unavailable" | null;
    availableRanges: { startHour: number; endHour: number; courtId: string; courtNames: string[] }[];
  }[];
};

function shiftWeek(date: string, weeks: number) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + weeks * 7);
  return next.toISOString().slice(0, 10);
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-PH", { ...options, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function formatHour(hour: number) {
  const normalized = ((hour % 24) + 24) % 24;
  return `${normalized % 12 || 12}:00 ${normalized < 12 ? "AM" : "PM"}`;
}

export function VenueWeekAvailability({ schedule }: { schedule: WeekAvailability }) {
  const previousWeek = shiftWeek(schedule.weekStart, -1);
  const nextWeek = shiftWeek(schedule.weekStart, 1);
  const canGoPrevious = schedule.weekStart > schedule.currentWeekStart;
  const canGoNext = schedule.weekStart < shiftWeek(schedule.currentWeekStart, 3);
  const isCurrentWeek = schedule.weekStart === schedule.currentWeekStart;

  return <section id="availability" className="scroll-mt-6">
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">{schedule.venueName}</p><p className="mt-1 text-sm text-muted">{schedule.location}</p><h2 className="mt-3 text-2xl font-black sm:text-3xl">Find an open time</h2><p className="mt-1 text-sm text-muted">See free time ranges across every court. Select one to choose a court and reserve.</p></div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!isCurrentWeek && <Link href="/#availability" className="mr-1 rounded-full border border-line bg-surface px-4 py-2 text-xs font-bold text-ink transition hover:border-hellblau hover:bg-hellblau-soft">This week</Link>}
          {canGoPrevious ? <Link aria-label="Previous week" href={`/?week=${previousWeek}#availability`} className="grid size-10 place-items-center rounded-full border border-line bg-surface text-lg font-bold transition hover:border-hellblau hover:bg-hellblau-soft">←</Link> : <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border border-line bg-surface text-lg text-muted/40">←</span>}
          <div className="min-w-40 text-center"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-muted">{isCurrentWeek ? "This week" : "Upcoming week"}</p><p className="mt-0.5 text-sm font-bold">{formatDate(schedule.weekStart, { month: "short", day: "numeric" })} – {formatDate(schedule.weekEnd, { month: "short", day: "numeric", year: "numeric" })}</p></div>
          {canGoNext ? <Link aria-label="Next week" href={`/?week=${nextWeek}#availability`} className="grid size-10 place-items-center rounded-full border border-line bg-surface text-lg font-bold transition hover:border-hellblau hover:bg-hellblau-soft">→</Link> : <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border border-line bg-surface text-lg text-muted/40">→</span>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {schedule.days.map((day, index) => {
          const isToday = day.date === schedule.todayDate;
          const emptyMessage = day.emptyReason === "fully_booked" ? "Fully booked" : day.emptyReason === "passed" ? "Opening hours have passed" : day.emptyReason === "closed" ? "Venue is closed" : day.emptyReason === "unpublished" ? "No schedule published" : "No available hours";
          return <article key={day.date} aria-current={isToday ? "date" : undefined} className={`min-w-0 rounded-2xl border bg-surface p-4 shadow-card transition-shadow hover:shadow-lg ${isToday ? "border-hellblau ring-1 ring-hellblau" : "border-line"} ${index >= 4 ? "lg:translate-x-1/2" : ""}`}>
            <div className="flex items-start justify-between gap-2 border-b border-line pb-3"><div><div className="flex items-center gap-2"><h3 className="font-extrabold">{day.dayName}</h3>{isToday && <span className="rounded-full bg-hellblau px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink">Today</span>}</div><p className="mt-0.5 text-xs text-muted">{formatDate(day.date, { month: "short", day: "numeric" })}</p></div><span className="rounded-full bg-hellblau-soft px-2.5 py-1 text-[10px] font-semibold text-hellblau-deep">{day.openHours ?? (day.scheduleStatus === "closed" ? "Closed" : "Not scheduled")}</span></div>
            {day.availableRanges.length ? <div className="mt-3 space-y-2">{day.availableRanges.map(range => <a key={`${range.startHour}-${range.endHour}-${range.courtId}`} href={`/courts/${schedule.venueId}?date=${day.date}&court=${range.courtId}&start=${range.startHour}`} aria-label={`${formatHour(range.startHour)} to ${formatHour(range.endHour)} available at ${range.courtNames.join(", ")}. Choose this range.`} title={`Choose ${range.courtNames.join(", ")}`} className="group flex min-h-14 flex-col justify-center gap-1 rounded-xl border border-hellblau-border bg-hellblau-soft px-3 py-2.5 text-xs text-ink transition hover:border-hellblau hover:bg-hellblau hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"><span className="font-extrabold">{formatHour(range.startHour)} – {formatHour(range.endHour)}</span><span className="flex items-center justify-between gap-2 text-[10px] font-semibold text-muted group-hover:text-ink"><span className="truncate">{range.courtNames.length === 1 ? range.courtNames[0] : `${range.courtNames.length} courts available`}</span><span>Choose time <span aria-hidden="true">→</span></span></span></a>)}</div> : <p className="mt-3 rounded-lg bg-paper px-3 py-2 text-xs font-medium text-muted">{emptyMessage}</p>}
          </article>;
        })}
      </div>
      <p className="mt-4 text-xs text-muted">Times shown in Philippine time. Select a range to open its court schedule.</p>
    </div>
  </section>;
}
