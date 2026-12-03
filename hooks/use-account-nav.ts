"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { AppNotification } from "@/hooks/use-notification-center";

type Account = { email?: string; role: "player" | "owner"; ownerEnabled: boolean };

export function useAccountNav() {
  const [account, setAccount] = useState<Account | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    const loadAccount = async (user: { id: string; email?: string }) => {
      const [{ data: profile }, { count }] = await Promise.all([
        supabase.from("profiles").select("role,owner_enabled").eq("id", user.id).maybeSingle(),
        supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      ]);
      if (!alive) return;
      setAccount({ email: user.email, role: profile?.role === "owner" ? "owner" : "player", ownerEnabled: !!profile?.owner_enabled });
      setUnreadCount(count ?? 0);
      setLoaded(true);
    };
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        setAccount(null);
        setUnreadCount(0);
        setLoaded(true);
      } else void loadAccount(data.user);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setAccount(null);
        setUnreadCount(0);
        setLoaded(true);
      } else queueMicrotask(() => { void loadAccount(session.user); });
    });
    const updateUnreadCount = (event: Event) => setUnreadCount((event as CustomEvent<number>).detail);
    window.addEventListener("rally-notifications-count", updateUnreadCount);
    const refreshTimer = window.setInterval(() => {
      void supabase.auth.getUser().then(async ({ data }) => {
        if (!data.user) return;
        const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
        if (alive) setUnreadCount(count ?? 0);
      });
    }, 30_000);
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
      window.clearInterval(refreshTimer);
      window.removeEventListener("rally-notifications-count", updateUnreadCount);
    };
  }, []);

  async function switchMode() {
    if (!account) return;
    setSwitching(true);
    const next = account.role === "owner" ? "player" : "owner";
    const { error } = await createClient().rpc("set_active_profile_role", { next_role: next });
    if (error) {
      setNotice(error.message);
      setSwitching(false);
      return;
    }
    setAccount({ ...account, role: next });
    setMenuOpen(false);
    setSwitchModalOpen(false);
    setSwitching(false);
  }

  async function signOut() {
    await createClient().auth.signOut();
    setAccount(null);
    setMenuOpen(false);
  }

  async function toggleNotifications() {
    const nextOpen = !notificationsOpen;
    setNotificationsOpen(nextOpen);
    if (!nextOpen) return;
    setNotificationsLoading(true);
    const { data, error } = await createClient().from("notifications")
      .select("id,booking_id,type,title,message,read_at,created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    setNotificationsLoading(false);
    if (!error && data) setNotifications(data as AppNotification[]);
  }

  return {
    account, unreadCount, loaded, menuOpen, setMenuOpen, notice, setNotice,
    switchModalOpen, setSwitchModalOpen, switching, notificationsOpen, setNotificationsOpen,
    notifications, notificationsLoading, switchMode, signOut, toggleNotifications,
  };
}
