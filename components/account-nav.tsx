"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { NotificationCenter, type AppNotification } from "@/components/bookings/notification-center";

type Account = { email?: string; role: "player" | "owner"; ownerEnabled: boolean };

export function AccountNav() {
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
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!alive) return;
      if (!data.user) {
        setAccount(null);
        setUnreadCount(0);
      }
      else {
        const [{ data: profile }, { count }] = await Promise.all([
          supabase.from("profiles").select("role,owner_enabled").eq("id", data.user.id).maybeSingle(),
          supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
        ]);
        if (alive) {
          setAccount({ email: data.user.email, role: profile?.role === "owner" ? "owner" : "player", ownerEnabled: !!profile?.owner_enabled });
          setUnreadCount(count ?? 0);
        }
      }
      if (alive) setLoaded(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setAccount(null);
        setUnreadCount(0);
        setLoaded(true);
        return;
      }
      queueMicrotask(() => {
        void Promise.all([
          supabase.from("profiles").select("role,owner_enabled").eq("id", session.user.id).maybeSingle(),
          supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
        ]).then(([{ data: profile }, { count }]) => {
          if (alive) {
            setAccount({ email: session.user.email, role: profile?.role === "owner" ? "owner" : "player", ownerEnabled: !!profile?.owner_enabled });
            setUnreadCount(count ?? 0);
            setLoaded(true);
          }
        });
      });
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
    return () => { alive = false; listener.subscription.unsubscribe(); window.clearInterval(refreshTimer); window.removeEventListener("rally-notifications-count", updateUnreadCount); };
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

  if (!loaded) return <div aria-label="Checking account" className="h-10 w-28 animate-pulse rounded-full bg-surface-soft" />;
  if (!account) return <div className="flex items-center gap-2"><Button href="/signin" variant="outline" size="sm">Sign in</Button></div>;
  return <div className="flex items-center gap-2">
    <div className="relative">
    <button type="button" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} aria-haspopup="dialog" aria-expanded={notificationsOpen} title="Notifications" onClick={toggleNotifications} className="relative grid size-10 place-items-center rounded-full border border-line bg-surface text-ink shadow-sm transition hover:border-hellblau-border hover:bg-paper">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
      {unreadCount > 0 && <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-hellblau px-1 text-[10px] font-black text-ink">{unreadCount > 9 ? "9+" : unreadCount}</span>}
    </button>
    {notificationsOpen && <><button aria-label="Close notifications" className="fixed inset-0 z-30 cursor-default" onClick={() => setNotificationsOpen(false)} /><section role="dialog" aria-label="Notifications" className="absolute right-0 z-40 mt-2 w-[min(92vw,24rem)] overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_12px_40px_rgb(61_48_52_/_18%)]"><div className="flex items-center justify-between border-b border-line px-4 py-3"><h2 className="font-extrabold">Notifications</h2>{unreadCount > 0 && <span className="text-xs font-semibold text-muted">{unreadCount} unread</span>}</div><div className="max-h-[min(70vh,32rem)] overflow-y-auto p-3">{notificationsLoading ? <p className="p-5 text-center text-sm text-muted">Loading notifications…</p> : <NotificationCenter initialNotifications={notifications} compact />}</div></section></>}
    </div>
    {account.ownerEnabled && <button type="button" onClick={() => setSwitchModalOpen(true)} aria-label={`Switch to ${account.role === "owner" ? "player" : "owner"} mode`} title={`Switch to ${account.role === "owner" ? "player" : "owner"} mode`} className="grid size-10 place-items-center rounded-full border border-line bg-surface text-lg font-bold text-ink shadow-sm transition hover:border-hellblau-border hover:bg-paper">⇄</button>}
    <div className="relative">
    <button type="button" aria-label="Open profile menu" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => { setMenuOpen(value => !value); setNotice(""); }} className="grid size-10 place-items-center rounded-full border border-line bg-hellblau text-sm font-black text-ink shadow-sm transition hover:border-hellblau-border">
      {account.role === "owner" ? "O" : "P"}
    </button>
    {menuOpen && <><button aria-label="Close account menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenuOpen(false)} /><div role="menu" className="absolute right-0 z-40 mt-2 w-60 rounded-2xl border border-line bg-surface p-2 shadow-[0_12px_40px_rgb(61_48_52_/_16%)]">
      <div className="border-b border-line px-3 py-2"><p className="text-[10px] font-bold uppercase tracking-wide text-muted">Signed in as</p><p className="truncate text-sm font-semibold text-ink">{account.email}</p><p className="mt-1 text-xs font-bold text-accent">{account.role === "owner" ? "Court owner mode" : "Player mode"}</p></div>
      {account.ownerEnabled && <a role="menuitem" href="/owner" onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-ink hover:bg-paper">Owner dashboard</a>}
      {account.role === "owner" && <a role="menuitem" href="/owner/setup" onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-ink hover:bg-paper">Manage venue</a>}
      <a role="menuitem" href="/bookings" onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-ink hover:bg-paper">{account.role === "owner" ? "Manage bookings" : "My bookings"}</a>
      <Link role="menuitem" href="/" onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-ink hover:bg-paper">Home</Link>
      {notice && <p role="alert" className="px-3 py-2 text-xs text-danger">{notice}</p>}
      <button role="menuitem" type="button" onClick={signOut} className="block w-full rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-danger hover:bg-danger-soft">Sign out</button>
    </div></>}
    {switchModalOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onMouseDown={event => { if (event.target === event.currentTarget && !switching) setSwitchModalOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="switch-mode-title" className="w-full max-w-sm rounded-3xl border border-line bg-surface p-6 shadow-2xl">
        <p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Account mode</p>
        <h2 id="switch-mode-title" className="mt-2 text-xl font-extrabold">Switch to {account.role === "owner" ? "player" : "court owner"} mode?</h2>
        <p className="mt-2 text-sm leading-6 text-muted">Your account stays the same. This changes which Rally tools and actions are shown.</p>
        {notice && <p role="alert" className="mt-3 text-sm text-danger">{notice}</p>}
        <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={switching} onClick={() => { setSwitchModalOpen(false); setNotice(""); }} className="rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-50">Cancel</button><button type="button" disabled={switching} onClick={switchMode} className="rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{switching ? "Switching…" : "Switch mode"}</button></div>
      </section>
    </div>}
    </div>
  </div>;
}
