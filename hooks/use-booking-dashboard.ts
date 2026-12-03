"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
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

export function useBookingDashboard(initialBookings: ManagedBooking[]) {
  const router = useRouter();
  const [bookings, setBookings] = useState(initialBookings);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const activeBookings = bookings.filter(booking => booking.status !== "cancelled" && booking.status !== "rejected");
  const sortedBookings = useMemo(() => {
    const now = Date.now();
    return [...bookings].sort((a, b) => {
      const aTime = new Date(a.starts_at).getTime();
      const bTime = new Date(b.starts_at).getTime();
      const aUpcoming = aTime >= now && a.status !== "cancelled" && a.status !== "rejected";
      const bUpcoming = bTime >= now && b.status !== "cancelled" && b.status !== "rejected";
      return Number(bUpcoming) - Number(aUpcoming) || aTime - bTime;
    });
  }, [bookings]);

  async function cancelBooking(id: string) {
    setPendingId(id);
    setMessage("");
    const supabase = createClient();
    const { error } = await supabase.rpc("cancel_booking", { p_booking_id: id });
    setPendingId(null);
    if (error) {
      setMessage(error.message || "Could not cancel this booking. Please try again.");
      return;
    }
    setBookings(current => current.map(booking => booking.id === id ? { ...booking, status: "cancelled" } : booking));
    setMessage("Booking cancelled. Its time is available again, and both parties were notified in Rally.");
    const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    window.dispatchEvent(new CustomEvent("rally-notifications-count", { detail: count ?? 0 }));
    router.refresh();
  }

  return { activeBookings, sortedBookings, pendingId, message, cancelBooking };
}
