"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

export type AppNotification = {
  id: string;
  booking_id: string;
  type: "booking_confirmed" | "booking_cancelled";
  title: string;
  message: string;
  read_at: string | null;
  created_at: string;
};

function formatCreatedAt(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function announceUnreadCount(count: number) {
  window.dispatchEvent(new CustomEvent("rally-notifications-count", { detail: count }));
}

export function NotificationCenter({ initialNotifications, compact = false }: { initialNotifications: AppNotification[]; compact?: boolean }) {
  const [notifications, setNotifications] = useState(initialNotifications);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const unreadCount = notifications.filter(notification => !notification.read_at).length;

  useEffect(() => {
    const supabase = createClient();
    const refresh = async () => {
      const { data, error } = await supabase.from("notifications")
        .select("id,booking_id,type,title,message,read_at,created_at")
        .order("created_at", { ascending: false });
      if (!error && data) {
        setNotifications(data as AppNotification[]);
        announceUnreadCount(data.filter(notification => !notification.read_at).length);
      }
    };
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function markRead(id: string) {
    setSaving(true);
    setError("");
    const readAt = new Date().toISOString();
    const { error: updateError } = await createClient().from("notifications").update({ read_at: readAt }).eq("id", id);
    setSaving(false);
    if (updateError) {
      setError("Could not update this notification. Please refresh and try again.");
      return;
    }
    const next = notifications.map(notification => notification.id === id ? { ...notification, read_at: readAt } : notification);
    setNotifications(next);
    announceUnreadCount(next.filter(notification => !notification.read_at).length);
  }

  async function markAllRead() {
    setSaving(true);
    setError("");
    const readAt = new Date().toISOString();
    const { error: updateError } = await createClient().from("notifications").update({ read_at: readAt }).is("read_at", null);
    setSaving(false);
    if (updateError) {
      setError("Could not update notifications. Please refresh and try again.");
      return;
    }
    setNotifications(current => current.map(notification => ({ ...notification, read_at: notification.read_at ?? readAt })));
    announceUnreadCount(0);
  }

  return <div className={compact ? "space-y-2" : "space-y-4"}>
    {!compact && <div className="flex items-center justify-between gap-4 rounded-card border border-line bg-surface p-5 shadow-card"><p className="text-sm font-semibold text-muted">{unreadCount ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "You’re all caught up."}</p>{unreadCount > 0 && <Button type="button" variant="outline" size="sm" disabled={saving} onClick={markAllRead}>Mark all read</Button>}</div>}
    {error && <p role="alert" className="rounded-xl bg-danger-soft p-4 text-sm text-danger">{error}</p>}
    {!notifications.length ? <div className={`text-center ${compact ? "px-4 py-8" : "rounded-card border border-line bg-surface p-8 shadow-card"}`}><h2 className="text-lg font-extrabold">No notifications yet</h2><p className="mt-2 text-sm text-muted">Booking confirmations and cancellations will show up here.</p></div> : <div className={compact ? "space-y-2" : "space-y-3"}>{notifications.map(notification => <article key={notification.id} className={`${compact ? "rounded-xl p-3" : "rounded-2xl p-5 shadow-card"} border ${notification.read_at ? "border-line bg-surface" : "border-hellblau-border bg-hellblau-soft"}`}>
      <div className="flex items-start gap-3"><span aria-hidden="true" className={`mt-1.5 size-2.5 shrink-0 rounded-full ${notification.read_at ? "bg-transparent" : "bg-hellblau-deep"}`} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-extrabold">{notification.title}</h2><time className="text-xs text-muted">{formatCreatedAt(notification.created_at)}</time></div><p className="mt-2 text-sm leading-6 text-muted">{notification.message}</p><div className="mt-4 flex flex-wrap items-center gap-4"><a href="/bookings" className="text-sm font-bold text-hellblau-deep hover:underline">View bookings</a>{!notification.read_at && <button type="button" disabled={saving} onClick={() => markRead(notification.id)} className="text-sm font-semibold text-muted hover:text-ink disabled:opacity-50">Mark as read</button>}</div></div></div>
    </article>)}</div>}
  </div>;
}
