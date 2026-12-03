"use client";

import { Button } from "@/components/ui/button";
import { useNotificationCenter, type AppNotification } from "@/hooks/use-notification-center";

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

export function NotificationCenter({ initialNotifications, compact = false }: { initialNotifications: AppNotification[]; compact?: boolean }) {
  const { notifications, error, saving, unreadCount, markRead, markAllRead } = useNotificationCenter(initialNotifications);

  return <div className={compact ? "space-y-2" : "space-y-4"}>
    {!compact && <div className="flex items-center justify-between gap-4 rounded-card border border-line bg-surface p-5 shadow-card"><p className="text-sm font-semibold text-muted">{unreadCount ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "You’re all caught up."}</p>{unreadCount > 0 && <Button type="button" variant="outline" size="sm" disabled={saving} onClick={markAllRead}>Mark all read</Button>}</div>}
    {error && <p role="alert" className="rounded-xl bg-danger-soft p-4 text-sm text-danger">{error}</p>}
    {!notifications.length ? <div className={`text-center ${compact ? "px-4 py-8" : "rounded-card border border-line bg-surface p-8 shadow-card"}`}><h2 className="text-lg font-extrabold">No notifications yet</h2><p className="mt-2 text-sm text-muted">Booking confirmations and cancellations will show up here.</p></div> : <div className={compact ? "space-y-2" : "space-y-3"}>{notifications.map(notification => <article key={notification.id} className={`${compact ? "rounded-xl p-3" : "rounded-2xl p-5 shadow-card"} border ${notification.read_at ? "border-line bg-surface" : "border-hellblau-border bg-hellblau-soft"}`}>
      <div className="flex items-start gap-3"><span aria-hidden="true" className={`mt-1.5 size-2.5 shrink-0 rounded-full ${notification.read_at ? "bg-transparent" : "bg-hellblau-deep"}`} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-extrabold">{notification.title}</h2><time className="text-xs text-muted">{formatCreatedAt(notification.created_at)}</time></div><p className="mt-2 text-sm leading-6 text-muted">{notification.message}</p><div className="mt-4 flex flex-wrap items-center gap-4"><a href="/bookings" className="text-sm font-bold text-hellblau-deep hover:underline">View bookings</a>{!notification.read_at && <button type="button" disabled={saving} onClick={() => markRead(notification.id)} className="text-sm font-semibold text-muted hover:text-ink disabled:opacity-50">Mark as read</button>}</div></div></div>
    </article>)}</div>}
  </div>;
}
