import { SiteHeader } from "@/components/site-header";
import { VenueWeekAvailability } from "@/components/courts/venue-week-availability";
import { VenuePhotoGallery } from "@/components/courts/venue-photo-gallery";
import { getCurrentVenueWeekStart, getVenueWeekAvailability } from "@/lib/database";
import { Badge } from "@/components/ui/badge";
import { Container } from "@/components/ui/container";

const steps = [
  { number: "01", title: "Find an opening", description: "Browse this week's available time ranges across the venue." },
  { number: "02", title: "Choose your court", description: "Select a time to see which court is free, then reserve your session." },
  { number: "03", title: "Get ready to play", description: "Keep track of your reservation and its status from your account." },
];

export const dynamic = "force-dynamic";

function shiftDays(date: string, amount: number) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + amount);
  return result.toISOString().slice(0, 10);
}

export default async function Home({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { week } = await searchParams;
  const requestedWeek = Array.isArray(week) ? week[0] : week;
  const currentWeek = getCurrentVenueWeekStart();
  const lastBookableWeek = shiftDays(currentWeek, 21);
  const requestedDate = requestedWeek && /^\d{4}-\d{2}-\d{2}$/.test(requestedWeek) ? new Date(`${requestedWeek}T12:00:00Z`) : null;
  const isSunday = requestedDate?.getUTCDay() === 0;
  const weekStart = requestedWeek && requestedWeek >= currentWeek && requestedWeek <= lastBookableWeek && isSunday ? requestedWeek : currentWeek;
  const schedule = await getVenueWeekAvailability(weekStart);

  return <main id="home" className="min-h-screen bg-paper text-ink">
    <SiteHeader />
    <section className="pb-8 pt-5 sm:pt-8 lg:pb-10 lg:pt-10">
      <Container>
        <div className="relative mb-6 isolate overflow-hidden rounded-[2rem] bg-ink px-6 py-8 text-white shadow-card sm:px-10 sm:py-10 lg:px-12 lg:py-12">
          <div aria-hidden="true" className="pointer-events-none absolute -right-6 -top-16 hidden h-[22rem] w-[40%] rotate-[-10deg] sm:block">
            <div className="absolute inset-8 rounded-[2rem] border-2 border-hellblau/35" />
            <div className="absolute inset-y-8 left-1/2 border-l-2 border-hellblau/35" />
            <div className="absolute inset-x-8 top-1/2 border-t-2 border-hellblau/35" />
            <div className="absolute left-[18%] top-[30%] h-[40%] w-[64%] rounded-[1.5rem] border-2 border-hellblau/35" />
            <div className="absolute right-[20%] top-[18%] grid size-28 place-items-center rounded-full bg-hellblau text-4xl font-black text-ink shadow-[0_12px_40px_rgb(0_0_0_/_30%)]">R</div>
            <span className="absolute right-[30%] top-[28%] size-2 rounded-full bg-ink/60"/><span className="absolute right-[22%] top-[40%] size-2 rounded-full bg-ink/60"/><span className="absolute right-[34%] top-[48%] size-2 rounded-full bg-ink/60"/>
          </div>
          <div className="relative max-w-3xl">
            <Badge tone="success" className="mb-4 gap-2 border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-bold uppercase tracking-[.13em] text-white"><span className="size-2 rounded-full bg-hellblau" />Cordova, Cebu</Badge>
            <h1 className="max-w-2xl text-4xl font-black leading-[1.02] tracking-[-.055em] text-white sm:text-5xl lg:text-6xl">Find a court.<br className="hidden sm:block" /> Book your next <span className="text-hellblau">game.</span></h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-white sm:text-lg">Check this week’s available times, choose a court, and reserve your game.</p>
          </div>
          <p className="relative mt-7 text-xs font-bold uppercase tracking-[.16em] text-white sm:mt-9">Weekly court availability in Cordova</p>
        </div>
        {schedule && <VenuePhotoGallery courtName={schedule.venueName} location={schedule.location} />}
        {schedule ? <div className="rounded-[2rem] border border-hellblau-border bg-hellblau-soft/65 p-4 sm:p-6 lg:p-8"><VenueWeekAvailability schedule={schedule} /></div> : <div id="availability" className="rounded-2xl border border-line bg-surface p-6 text-sm text-muted"><p className="font-semibold text-ink">The venue schedule is being prepared.</p><p className="mt-1">Availability will appear here once the owner publishes the venue and its opening hours.</p></div>}
      </Container>
    </section>

    <section id="how-it-works" className="py-10 lg:py-14">
      <Container>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Simple to plan</p><h2 className="mt-2 text-2xl font-black sm:text-3xl">From open hours to game time</h2></div><p className="max-w-sm text-sm leading-6 text-muted">A quick way to find a court and lock in a time for your next match.</p></div>
        <div className="grid gap-3 md:grid-cols-3">{steps.map(step => <article key={step.number} className="rounded-2xl border border-line bg-surface p-5 shadow-card transition-transform hover:-translate-y-1"><span className="grid size-10 place-items-center rounded-xl bg-hellblau text-sm font-black text-ink">{step.number}</span><h3 className="mt-4 text-lg font-extrabold">{step.title}</h3><p className="mt-2 max-w-xs text-sm leading-6 text-muted">{step.description}</p></article>)}</div>
      </Container>
    </section>

    <footer className="border-t border-line py-7"><Container className="flex flex-wrap items-center justify-between gap-4 text-sm text-muted"><a href="#home" className="font-black tracking-tight text-ink">rally<span className="text-hellblau">.</span></a><span>One venue. Multiple courts. Your next game.</span><span>© 2026 Rally</span></Container></footer>
  </main>;
}
