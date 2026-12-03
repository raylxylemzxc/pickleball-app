"use client";

import { useEffect, useState } from "react";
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

function announceUnreadCount(count: number) {
  window.dispatchEvent(new CustomEvent("rally-notifications-count", { detail: count }));
}

export function useNotificationCenter(initialNotifications: AppNotification[]) {
  const [notifications, setNotifications] = useState(initialNotifications);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const unreadCount = notifications.filter(notification => !notification.read_at).length;

  useEffect(() => {
    const supabase = createClient();
    const refresh = async () => {
      const { data, error: refreshError } = await supabase.from("notifications")
        .select("id,booking_id,type,title,message,read_at,created_at")
        .order("created_at", { ascending: false });
      if (!refreshError && data) {
        const next = data as AppNotification[];
        setNotifications(next);
        announceUnreadCount(next.filter(notification => !notification.read_at).length);
      }
    };
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function updateReadState(id?: string) {
    setSaving(true);
    setError("");
    const readAt = new Date().toISOString();
    const query = createClient().from("notifications").update({ read_at: readAt });
    const { error: updateError } = id ? await query.eq("id", id) : await query.is("read_at", null);
    setSaving(false);
    if (updateError) {
      setError(id ? "Could not update this notification. Please refresh and try again." : "Could not update notifications. Please refresh and try again.");
      return;
    }
    setNotifications(current => current.map(notification => !id || notification.id === id ? { ...notification, read_at: notification.read_at ?? readAt } : notification));
    announceUnreadCount(id ? notifications.filter(notification => !notification.read_at && notification.id !== id).length : 0);
  }

  return { notifications, error, saving, unreadCount, markRead: (id: string) => updateReadState(id), markAllRead: () => updateReadState() };
}
