import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { WeeklyOwnerCalendar, type OwnerCalendarDay } from "@/components/owner/weekly-owner-calendar";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { createClient } from "@/lib/supabase/server";

type BookingSummary = {
  id: string;
  court_name: string;
  player_name: string;
  starts_at: string;
  ends_at: string;
  status: string;
};
type CourtSummary = { id: string; name: string; is_active: boolean; schedule_repeats_weekly: boolean };
type ScheduleRow = { court_id: string; weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean };
type CalendarBookingRow = { court_id: string; starts_at: string; ends_at: string; status: string };

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function getCurrentWeekDates(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value ?? 0);
  const sunday = new Date(Date.UTC(value("year"), value("month") - 1, value("day"), 12));
  sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(sunday);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  });
}

function minutesSinceMidnight(value: string) {
  const [hour, minute] = value.slice(0, 5).split(":").map(Number);
  return hour * 60 + minute;
}

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function StatCard({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return <article className="rounded-2xl border border-line bg-surface p-5 shadow-card">
    <p className="text-xs font-bold uppercase tracking-[.13em] text-muted">{label}</p>
    <p className="mt-3 text-3xl font-black tracking-tight">{value}</p>
    <p className="mt-1 text-sm text-muted">{detail}</p>
  </article>;
}

export const metadata = {
  title: "Owner dashboard | Rally",
  description: "Manage your venue, courts, schedules, and reservations.",
};

export default async function OwnerDashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin?next=%2Fowner");

  const { data: profile } = await supabase.from("profiles").select("owner_enabled").eq("id", user.id).maybeSingle();
  if (!profile?.owner_enabled) redirect("/");

  const { data: venue } = await supabase.from("venues")
    .select("id,business_name,status,courts(id,name,is_active,schedule_repeats_weekly)")
    .eq("owner_id", user.id)
    .maybeSingle();

  const { data: bookingRows, error: bookingsError } = await supabase.rpc("get_my_bookings", { p_owner_view: true });
  const bookings = (bookingRows ?? []) as BookingSummary[];
  const activeBookings = bookings.filter(booking => !["cancelled", "rejected", "expired"].includes(booking.status));
  const upcomingBookings = activeBookings
    .filter(booking => new Date(booking.starts_at).getTime() >= Date.now())
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
  const needsAttention = activeBookings.filter(booking => ["awaiting_payment", "payment_reported"].includes(booking.status)).length;
  const activeCourtRows = (venue?.courts ?? []).filter((court: CourtSummary) => court.is_active) as CourtSummary[];
  const activeCourts = activeCourtRows.length;
  const weekDates = getCurrentWeekDates();
  const currentWeekStart = weekDates[0];
  const nextWeekStart = new Date(`${currentWeekStart}T12:00:00Z`);
  nextWeekStart.setUTCDate(nextWeekStart.getUTCDate() + 7);
  const bookingQueryStart = new Date(`${currentWeekStart}T00:00:00+08:00`);
  bookingQueryStart.setTime(bookingQueryStart.getTime() - 24 * 60 * 60 * 1000);
  const bookingQueryEnd = new Date(`${nextWeekStart.toISOString().slice(0, 10)}T00:00:00+08:00`);

  let calendarDays: OwnerCalendarDay[] = weekDates.map((date, weekday) => ({
    date, weekday, dayName: weekdayNames[weekday], isToday: date === new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()), courts: [],
  }));
  if (activeCourtRows.length) {
    const courtIds = activeCourtRows.map(court => court.id);
    const [weeklyResult, overrideResult, calendarBookingResult] = await Promise.all([
      supabase.from("court_weekly_hours").select("court_id,weekday,opens_at,closes_at,is_closed").in("court_id", courtIds),
      supabase.from("court_weekly_overrides").select("court_id,weekday,opens_at,closes_at,is_closed").in("court_id", courtIds).eq("week_start", currentWeekStart),
      supabase.from("bookings").select("court_id,starts_at,ends_at,status").in("court_id", courtIds).in("status", ["awaiting_payment", "payment_reported", "confirmed"]).gte("starts_at", bookingQueryStart.toISOString()).lt("starts_at", bookingQueryEnd.toISOString()),
    ]);
    const weeklyRows = (weeklyResult.data ?? []) as ScheduleRow[];
    const overrides = (overrideResult.data ?? []) as ScheduleRow[];
    const calendarBookings = (calendarBookingResult.data ?? []) as CalendarBookingRow[];
    if (weeklyResult.error || overrideResult.error || calendarBookingResult.error) {
      console.error("Unable to load the current owner calendar.", weeklyResult.error ?? overrideResult.error ?? calendarBookingResult.error);
    }
    calendarDays = calendarDays.map(day => {
      const dayStart = new Date(`${day.date}T00:00:00+08:00`).getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      return {
        ...day,
        courts: activeCourtRows.map(court => {
          const override = overrides.find(row => row.court_id === court.id && row.weekday === day.weekday);
          const schedule = override ?? (court.schedule_repeats_weekly ? weeklyRows.find(row => row.court_id === court.id && row.weekday === day.weekday) : undefined);
          const isClosed = !!schedule?.is_closed;
          const startMinute = schedule && !isClosed && schedule.opens_at && schedule.closes_at ? minutesSinceMidnight(schedule.opens_at) : null;
          const rawEndMinute = schedule && !isClosed && schedule.opens_at && schedule.closes_at ? minutesSinceMidnight(schedule.closes_at) : null;
          const endMinute = startMinute !== null && rawEndMinute !== null ? Math.min(24 * 60, rawEndMinute <= startMinute ? rawEndMinute + 24 * 60 : rawEndMinute) : null;
          const scheduleState: OwnerCalendarDay["courts"][number]["scheduleState"] = isClosed ? "closed" : schedule ? "open" : "unpublished";
          const courtBookings = calendarBookings.filter(booking => {
            if (booking.court_id !== court.id) return false;
            return new Date(booking.starts_at).getTime() < dayEnd && new Date(booking.ends_at).getTime() > dayStart;
          }).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map(booking => {
            const startOffset = (new Date(booking.starts_at).getTime() - dayStart) / 60_000;
            const endOffset = (new Date(booking.ends_at).getTime() - dayStart) / 60_000;
            return { startMinute: Math.max(0, startOffset), endMinute: Math.min(24 * 60, endOffset), continues: startOffset < 0, status: booking.status };
          });
          return { id: court.id, name: court.name, startMinute, endMinute, scheduleState, bookings: courtBookings };
        }),
      };
    });
  }

  return <main className="min-h-screen bg-paper text-ink">
    <SiteHeader />
    <section className="pb-12 pt-5 sm:pt-8">
      <Container>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.16em] text-accent">Owner workspace</p>
            <h1 className="mt-2 text-4xl font-black tracking-[-.045em] sm:text-5xl">Dashboard</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted">A quick view of your venue, court schedule, and upcoming reservations.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button href="/owner/setup" variant="outline">Manage venue & schedule</Button>
            <Button href="/bookings?view=owner">Manage bookings</Button>
          </div>
        </div>

        {venue ? <>
          <section aria-label="Venue overview" className="mt-8 rounded-3xl border border-hellblau-border bg-hellblau-soft/70 p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[.13em] text-muted">Your venue</p>
                <h2 className="mt-2 text-2xl font-black">{venue.business_name}</h2>
              </div>
              <span className={`rounded-full px-3 py-1.5 text-xs font-bold capitalize ${venue.status === "published" ? "bg-white text-ink" : "bg-chocolate-soft text-ink"}`}>{venue.status}</span>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <StatCard label="Active courts" value={activeCourts} detail="Courts available to list" />
              <StatCard label="Upcoming bookings" value={upcomingBookings.length} detail="Future reservations" />
              <StatCard label="Needs attention" value={needsAttention} detail="Payment reports to review" />
            </div>
          </section>

          <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,.8fr)]">
            <WeeklyOwnerCalendar days={calendarDays} weekStart={weekDates[0]} weekEnd={weekDates[6]} />
            <aside className="space-y-6">
              <section className="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-7">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Next on the courts</p><h2 className="mt-2 text-2xl font-black">Upcoming reservations</h2></div>
                <a href="/bookings?view=owner" className="text-sm font-bold text-hellblau-deep hover:underline">See all bookings</a>
              </div>
              {bookingsError ? <p role="alert" className="mt-5 rounded-xl bg-danger-soft p-4 text-sm text-danger">Could not load reservations right now.</p> : upcomingBookings.length ? <div className="mt-5 divide-y divide-line">
                {upcomingBookings.slice(0, 4).map(booking => <article key={booking.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
                  <div><p className="font-extrabold">{booking.court_name}</p><p className="mt-1 text-sm text-muted">{booking.player_name} · {formatBookingDate(booking.starts_at)}</p></div>
                  <span className="rounded-full bg-hellblau-soft px-3 py-1.5 text-xs font-bold capitalize">{booking.status.replaceAll("_", " ")}</span>
                </article>)}
              </div> : <div className="mt-5 rounded-2xl bg-paper p-5"><p className="font-bold">No upcoming reservations</p><p className="mt-1 text-sm text-muted">New player bookings will show here.</p></div>}
              </section>

              <section className="rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-7">
              <p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Quick actions</p>
              <h2 className="mt-2 text-2xl font-black">Keep things up to date</h2>
              <div className="mt-5 space-y-3">
                <a href="/owner/setup" className="group flex items-center justify-between rounded-2xl border border-line p-4 transition hover:border-hellblau-border hover:bg-paper"><span><span className="block font-extrabold">Venue and court details</span><span className="mt-1 block text-sm text-muted">Edit court names, rates, and listing details</span></span><span aria-hidden="true" className="text-xl transition group-hover:translate-x-1">→</span></a>
                <a href="/owner/setup#court-schedules" className="group flex items-center justify-between rounded-2xl border border-line p-4 transition hover:border-hellblau-border hover:bg-paper"><span><span className="block font-extrabold">Court schedules</span><span className="mt-1 block text-sm text-muted">Set opening hours for each court by week</span></span><span aria-hidden="true" className="text-xl transition group-hover:translate-x-1">→</span></a>
                <a href="/bookings?view=owner" className="group flex items-center justify-between rounded-2xl border border-line p-4 transition hover:border-hellblau-border hover:bg-paper"><span><span className="block font-extrabold">Reservations</span><span className="mt-1 block text-sm text-muted">Review bookings and their current status</span></span><span aria-hidden="true" className="text-xl transition group-hover:translate-x-1">→</span></a>
              </div>
              </section>
            </aside>
          </div>
        </> : <section className="mt-8 rounded-3xl border border-line bg-surface p-7 shadow-card">
          <p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Get started</p>
          <h2 className="mt-2 text-2xl font-black">Set up your venue</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">Add your venue details, courts, and weekly schedules before publishing your availability to players.</p>
          <Button href="/owner/setup" className="mt-5">Set up venue</Button>
        </section>}
      </Container>
    </section>
  </main>;
}
