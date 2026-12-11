import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { CourtSchedulePicker } from "@/components/courts/court-schedule-picker";
import { SiteHeader } from "@/components/site-header";
import { Badge } from "@/components/ui/badge";
import { Container } from "@/components/ui/container";
import { getCourtDetails } from "@/lib/database";
import { formatPhp } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata({ params }: { params: Promise<{ courtId: string }> }) {
  const { courtId } = await params;
  const listing = await getCourtDetails(courtId);
  return { title: listing ? `${listing.court.name} | Rally` : "Court not found | Rally" };
}

export default async function CourtDetailPage({ params, searchParams }: { params: Promise<{ courtId: string }>; searchParams: Promise<{ date?: string | string[]; court?: string | string[]; start?: string | string[] }> }) {
  const { courtId } = await params;
  const { date: dateParam, court: courtParam, start: startParam } = await searchParams;
  const date = Array.isArray(dateParam) ? dateParam[0] : dateParam;
  const initialDateKey = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
  const requestedCourtId = Array.isArray(courtParam) ? courtParam[0] : courtParam;
  const initialCourtId = requestedCourtId && /^[0-9a-f-]{36}$/i.test(requestedCourtId) ? requestedCourtId : undefined;
  const requestedStartHour = Array.isArray(startParam) ? startParam[0] : startParam;
  const parsedStartHour = requestedStartHour && /^\d{1,2}$/.test(requestedStartHour) ? Number(requestedStartHour) : undefined;
  const initialStartHour = parsedStartHour !== undefined && parsedStartHour >= 0 && parsedStartHour <= 47 ? parsedStartHour : undefined;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    const nextQuery = new URLSearchParams();
    if (initialDateKey) nextQuery.set("date", initialDateKey);
    if (initialCourtId) nextQuery.set("court", initialCourtId);
    if (initialStartHour !== undefined) nextQuery.set("start", String(initialStartHour));
    const queryString = nextQuery.toString();
    const nextPath = `/courts/${courtId}${queryString ? `?${queryString}` : ""}`;
    redirect(`/signin?next=${encodeURIComponent(nextPath)}`);
  }
  const listing = await getCourtDetails(courtId);
  if (!listing) notFound();
  const { court, owner } = listing;

  return <main className="min-h-screen bg-paper text-ink">
    <SiteHeader />
    <section className="py-7 sm:py-10"><Container width="content">
      <Link href="/" className="text-sm font-semibold text-muted hover:text-ink">Back to venue availability</Link>
      <div className="mt-6 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] lg:items-start">
        <CourtSchedulePicker key={`${initialDateKey}-${initialCourtId}-${initialStartHour}`} court={court} serverNow={Date.now()} schedules={"schedules" in listing ? listing.schedules : {}} liveBookings={"liveBookings" in listing ? listing.liveBookings : undefined} weeklyOverrides={"weeklyOverrides" in listing ? listing.weeklyOverrides : undefined} scheduleRepeatsWeekly={"scheduleRepeatsWeekly" in listing ? listing.scheduleRepeatsWeekly : {}} initialDateKey={initialDateKey} initialCourtId={initialCourtId} initialStartHour={initialStartHour} />
        <aside className="min-w-0 rounded-card border border-line bg-surface p-5 shadow-card lg:sticky lg:top-6">
          <div className="flex items-start justify-between gap-3"><div><Badge tone="success" className="mb-3">{court.setting} / {court.surface}</Badge><h1 className="text-2xl font-black tracking-tight">{court.name}</h1></div><div className="shrink-0 rounded-xl bg-hellblau-soft px-3 py-2 text-right"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Per hour</p><p className="text-lg font-black">{formatPhp(court.hourlyRatePhp)}</p></div></div>
          <div className="mt-5 border-t border-line pt-4"><h2 className="text-xs font-bold uppercase tracking-[.12em] text-muted">Full address</h2><p className="mt-2 text-sm leading-6">{court.streetAddress}, {court.barangay}, {court.distance}</p></div>
          <div className="mt-5 border-t border-line pt-4"><h2 className="text-xs font-bold uppercase tracking-[.12em] text-muted">Court details</h2><dl className="mt-2 space-y-2 text-sm"><div className="flex justify-between gap-3"><dt className="text-muted">Setting</dt><dd className="text-right font-semibold">{court.setting}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Surface</dt><dd className="text-right font-semibold">{court.surface}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Venue courts</dt><dd className="text-right font-semibold">{court.courtCount}</dd></div></dl>{court.description && <p className="mt-3 text-sm leading-6 text-muted">{court.description}</p>}</div>
          <div className="mt-5 border-t border-line pt-4"><h2 className="text-xs font-bold uppercase tracking-[.12em] text-muted">Venue & owner</h2><p className="mt-2 font-extrabold">{owner.businessName}</p><p className="mt-1 text-sm text-muted">Managed by {owner.fullName}</p>{owner.phone ? <a href={`tel:${owner.phone}`} className="mt-3 inline-flex rounded-full border border-line px-4 py-2 text-sm font-bold transition hover:border-hellblau hover:bg-hellblau-soft">Call {owner.phone}</a> : <p className="mt-3 text-xs leading-5 text-muted">Owner contact details are not available yet.</p>}</div>
        </aside>
      </div>
    </Container></section>
  </main>;
}



