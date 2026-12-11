"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatPhp } from "@/lib/format";
import { CANCELLATION_CUTOFF_HOURS, cancellationDeadline, isPastCancellationCutoff } from "@/lib/cancellation";
import { useBookingDashboard, type ManagedBooking } from "@/hooks/use-booking-dashboard";

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function statusTone(status: string): "success" | "neutral" | "accent" {
  if (status === "confirmed") return "success";
  if (status === "cancelled" || status === "rejected") return "neutral";
  return "accent";
}

export type VenueContact = { name: string | null; phone: string | null };

const cancellableStatuses = ["awaiting_payment", "payment_reported", "confirmed"];

function CancellationClosed({ contact }: { contact?: VenueContact }) {
  const name = contact?.name || "the venue";
  return <div className="mt-4 rounded-xl bg-chocolate-wash p-4 text-sm text-chocolate-ink">
    <p className="font-bold">Cancellation closed</p>
    <p className="mt-1">Bookings can&apos;t be cancelled within {CANCELLATION_CUTOFF_HOURS} hours of the start time, so the venue has time to offer the slot to someone else.</p>
    <p className="mt-1">For emergencies, {contact?.phone ? <>contact {name} at <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="font-bold underline underline-offset-2">{contact.phone}</a>.</> : <>please contact {name}.</>}</p>
  </div>;
}

export function BookingDashboard({ initialBookings, ownerMode, venueContact }: { initialBookings: ManagedBooking[]; ownerMode: boolean; venueContact?: VenueContact }) {
  const { activeBookings, sortedBookings, pendingId, message, cancelBooking } = useBookingDashboard(initialBookings);

  return <div className="space-y-5">
    <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">{ownerMode ? "Venue reservations" : "Player bookings"}</p><h2 className="mt-2 text-2xl font-black">{ownerMode ? "Manage bookings" : "Your bookings"}</h2><p className="mt-2 text-sm text-muted">{ownerMode ? "Review upcoming reservations across your venue." : "Keep track of the courts and times you have reserved."}</p></div>
        <Badge tone="success">{activeBookings.length} active</Badge>
      </div>
    </section>

    {message && <p role="status" className="rounded-xl border border-line bg-surface p-4 text-sm text-ink">{message}</p>}

    {!sortedBookings.length ? <div className="rounded-card border border-line bg-surface p-8 text-center shadow-card"><h3 className="text-lg font-extrabold">{ownerMode ? "No reservations yet" : "Ready for your first game?"}</h3><p className="mt-2 text-sm text-muted">{ownerMode ? "Player reservations for your venue will appear here." : "You have no bookings yet. Pick an open time and your reservation will show up here."}</p>{!ownerMode && <Button href="/#availability" variant="accent" className="mt-5">Book a court</Button>}</div> : <div className="space-y-3">{sortedBookings.map(booking => {
      const startMs = new Date(booking.starts_at).getTime();
      const canCancel = cancellableStatuses.includes(booking.status) && startMs > Date.now();
      const cancellationClosed = canCancel && !ownerMode && isPastCancellationCutoff(startMs, Date.now());
      return <article key={booking.id} className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-extrabold">{booking.venue_name}</h3><Badge tone={statusTone(booking.status)}>{booking.status.replaceAll("_", " ")}</Badge></div><p className="mt-1 text-sm text-muted">{booking.court_name} · {booking.venue_address}</p></div>
          <p className="text-lg font-black">{formatPhp(booking.total_amount_php)}</p>
        </div>
        <div className="mt-5 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
          <div><p className="text-xs font-bold uppercase tracking-wide text-muted">Starts</p><p className="mt-1 font-semibold">{formatDateTime(booking.starts_at)}</p></div>
          <div><p className="text-xs font-bold uppercase tracking-wide text-muted">Ends</p><p className="mt-1 font-semibold">{formatDateTime(booking.ends_at)}</p></div>
          {ownerMode && <div><p className="text-xs font-bold uppercase tracking-wide text-muted">Booked by</p><p className="mt-1 font-semibold">{booking.player_name}</p></div>}
        </div>
        {cancellationClosed ? <CancellationClosed contact={venueContact} /> : canCancel && <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {!ownerMode && <p className="text-xs text-muted">You can cancel until {formatDateTime(new Date(cancellationDeadline(startMs)).toISOString())}.</p>}
          <Button type="button" variant="outline" size="sm" disabled={pendingId === booking.id} onClick={() => cancelBooking(booking.id)} className="text-danger">{pendingId === booking.id ? "Cancelling…" : "Cancel booking"}</Button>
        </div>}
      </article>;
    })}</div>}
  </div>;
}
