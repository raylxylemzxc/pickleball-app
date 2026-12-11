import { redirect } from "next/navigation";
import Link from "next/link";
import { BookingDashboard, type VenueContact } from "@/components/bookings/booking-dashboard";
import type { ManagedBooking } from "@/hooks/use-booking-dashboard";
import { AccountNav } from "@/components/account-nav";
import { Container } from "@/components/ui/container";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Bookings | Rally",
  description: "View and manage your Rally court bookings.",
};

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const params = await searchParams;
  const requestedView = Array.isArray(params.view) ? params.view[0] : params.view;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin?next=%2Fbookings");

  const { data: profile } = await supabase.from("profiles").select("role,owner_enabled").eq("id", user.id).maybeSingle();
  const ownerMode = !!profile?.owner_enabled && (profile.role === "owner" || requestedView === "owner");
  const { data, error } = await supabase.rpc("get_my_bookings", { p_owner_view: ownerMode });
  const bookings = (data ?? []) as ManagedBooking[];

  // Players need someone to call once online cancellation closes. There is one venue.
  let venueContact: VenueContact | undefined;
  if (!ownerMode && bookings.length) {
    const { data: contactRows, error: contactError } = await supabase.rpc("get_published_venue_owner_contact", { p_venue_id: bookings[0].venue_id });
    if (contactError) console.error("Unable to load the venue contact for cancellations.", contactError);
    const contact = (contactRows as { owner_name: string | null; owner_phone: string | null }[] | null)?.[0];
    if (contact) venueContact = { name: contact.owner_name, phone: contact.owner_phone };
  }

  return <main className="min-h-screen bg-paper text-ink">
    <header className="border-b border-line bg-surface/70 py-4"><Container className="flex items-center justify-between"><Link href="/" className="flex items-center gap-2 text-lg font-black"><span className="grid size-8 place-items-center rounded-full bg-hellblau text-sm">R</span> rally<span className="text-hellblau">.</span></Link><div className="flex items-center gap-3"><span className="hidden text-xs font-bold uppercase tracking-wide text-muted sm:inline">{ownerMode ? "Owner mode" : "Player mode"}</span>{ownerMode && <a href="/owner" className="text-sm font-semibold text-muted hover:text-ink">Owner dashboard</a>}<AccountNav /><Link href="/" className="text-sm font-semibold text-muted hover:text-ink">Venue schedule</Link></div></Container></header>
    <section className="py-9 sm:py-12"><Container width="content">
      <Link href="/" className="text-sm font-semibold text-muted hover:text-ink">← Back to venue schedule</Link>
      <div className="mb-8 mt-7"><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Rally reservations</p><h1 className="mt-2 text-4xl font-black tracking-[-.045em]">{ownerMode ? "Your venue bookings" : "Your bookings"}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted">{ownerMode ? "See the players, courts, and times reserved at your venue." : "Review your upcoming and past court reservations."}</p></div>
      {error ? <div role="alert" className="rounded-2xl border border-chocolate-soft bg-surface p-5 text-sm leading-6 text-danger">Could not load bookings. Run <code>202611280011_booking_management.sql</code> in your Supabase SQL Editor, then refresh this page. <span className="block pt-1 text-xs">{error.message}</span></div> : <BookingDashboard initialBookings={bookings} ownerMode={ownerMode} venueContact={venueContact} />}
    </Container></section>
  </main>;
}
