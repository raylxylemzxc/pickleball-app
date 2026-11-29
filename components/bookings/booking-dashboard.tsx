"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatPhp } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

export type ManagedBooking = {
  id: string;
  court_name: string;
  venue_id: string;
  venue_name: string;
  venue_address: string;
  player_name: string;
  starts_at: string;
  ends_at: string;
  total_amount_php: number;
  status: string;
  created_at: string;
};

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

export function BookingDashboard({ initialBookings, ownerMode }: { initialBookings: ManagedBooking[]; ownerMode: boolean }) {
  const router = useRouter();
  const [bookings, setBookings] = useState(initialBookings);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const activeBookings = bookings.filter(booking => booking.status !== "cancelled" && booking.status !== "rejected");
  const now = Date.now();
  const sortedBookings = [...bookings].sort((a, b) => {
    const aTime = new Date(a.starts_at).getTime();
    const bTime = new Date(b.starts_at).getTime();
    const aUpcoming = aTime >= now && a.status !== "cancelled" && a.status !== "rejected";
    const bUpcoming = bTime >= now && b.status !== "cancelled" && b.status !== "rejected";
    return Number(bUpcoming) - Number(aUpcoming) || aTime - bTime;
  });

  async function cancelBooking(id: string) {
    setPendingId(id);
    setMessage("");
    const { error } = await createClient().rpc("cancel_booking", { p_booking_id: id });
    setPendingId(null);
    if (error) {
      setMessage(error.message || "Could not cancel this booking. Please try again.");
      return;
    }
    setBookings(current => current.map(booking => booking.id === id ? { ...booking, status: "cancelled" } : booking));
    setMessage("Booking cancelled. Its time is available again, and both parties were notified in Rally.");
    const { count } = await createClient().from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    window.dispatchEvent(new CustomEvent("rally-notifications-count", { detail: count ?? 0 }));
    router.refresh();
  }

  return <div className="space-y-5">
    <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">{ownerMode ? "Venue reservations" : "Player bookings"}</p><h2 className="mt-2 text-2xl font-black">{ownerMode ? "Manage bookings" : "Your bookings"}</h2><p className="mt-2 text-sm text-muted">{ownerMode ? "Review upcoming reservations across your venue." : "Keep track of the courts and times you have reserved."}</p></div>
        <Badge tone="success">{activeBookings.length} active</Badge>
      </div>
    </section>

    {message && <p role="status" className="rounded-xl border border-line bg-surface p-4 text-sm text-ink">{message}</p>}

    {!sortedBookings.length ? <div className="rounded-card border border-line bg-surface p-8 text-center shadow-card"><h3 className="text-lg font-extrabold">{ownerMode ? "No reservations yet" : "No bookings yet"}</h3><p className="mt-2 text-sm text-muted">{ownerMode ? "Player reservations for your venue will appear here." : "When you reserve a court, it will appear here."}</p>{!ownerMode && <Button href="/" variant="accent" className="mt-5">View venue schedule</Button>}</div> : <div className="space-y-3">{sortedBookings.map(booking => {
      const canCancel = booking.status !== "cancelled" && booking.status !== "rejected" && new Date(booking.starts_at).getTime() > Date.now();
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
        {canCancel && <div className="mt-4 flex justify-end"><Button type="button" variant="outline" size="sm" disabled={pendingId === booking.id} onClick={() => cancelBooking(booking.id)} className="text-danger">{pendingId === booking.id ? "Cancelling…" : "Cancel booking"}</Button></div>}
      </article>;
    })}</div>}
  </div>;
}
