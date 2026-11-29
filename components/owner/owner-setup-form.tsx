"use client";

import { useEffect, useState, type FormEvent } from "react";
import { OwnerAuth } from "@/components/owner/owner-auth";
import { FutureWeekScheduler } from "@/components/owner/future-week-scheduler";
import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput } from "@/components/ui/form-field";
import { createClient } from "@/lib/supabase/client";

type CourtEntry = { id: string; name: string; surface: string; covered: string; price: string };
type OwnerDraft = { ownerName: string; businessName: string; email: string; phone: string; address: string; barangay: string; description: string; courts: CourtEntry[] };
type AuthenticatedUser = { id: string; email?: string; fullName?: string };

const emptyDraft: OwnerDraft = { ownerName: "", businessName: "", email: "", phone: "", address: "", barangay: "", description: "", courts: [{ id: "court-1", name: "Court 1", surface: "Acrylic", covered: "Outdoor", price: "" }] };

function currentWeekStartKey() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value ?? 0);
  const date = new Date(Date.UTC(value("year"), value("month") - 1, value("day"), 12));
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
}

function newCourt(index: number): CourtEntry {
  return { id: `court-${Date.now()}-${index}`, name: `Court ${index + 1}`, surface: "Acrylic", covered: "Outdoor", price: "" };
}

export function OwnerSetupForm({ initialUser = null }: { initialUser?: AuthenticatedUser | null }) {
  const [draft, setDraft] = useState<OwnerDraft>(emptyDraft);
  const [activeCourtIndex, setActiveCourtIndex] = useState(0);
  const [user, setUser] = useState<AuthenticatedUser | null>(initialUser);
  const [saving, setSaving] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [saveError, setSaveError] = useState("");
  const [venueId, setVenueId] = useState<string | null>(null);
  const [courtIds, setCourtIds] = useState<string[]>([]);
  const [venueStatus, setVenueStatus] = useState<"draft" | "published" | "suspended" | null>(null);
  const [loadingVenue, setLoadingVenue] = useState(false);

  useEffect(() => {
    if (initialUser) return;
    const supabase = createClient();
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) setUser({ id: data.user.id, email: data.user.email });
    });
  }, [initialUser]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoadingVenue(true);
    void (async () => {
      const supabase = createClient();
      const [{ data: profile }, { data: venue, error }] = await Promise.all([
        supabase.from("profiles").select("full_name,phone").eq("id", user.id).maybeSingle(),
        supabase.from("venues").select("id,business_name,description,street_address,barangay,status,courts(id,name,surface,setting,hourly_rate_php,is_active)").eq("owner_id", user.id).limit(1).maybeSingle(),
      ]);
      if (cancelled) return;
      if (error) {
        setSaveError(`Could not load your venue: ${error.message}`);
      }
      const loadedOwnerName = profile?.full_name || user.fullName || "";
      setDraft(current => ({ ...current, ownerName: loadedOwnerName, phone: profile?.phone ?? "", email: user.email ?? "" }));
      if (!error && venue) {
        const activeCourts = venue.courts.filter(court => court.is_active);
        setVenueId(venue.id);
        setCourtIds(activeCourts.map(court => court.id));
        setVenueStatus(venue.status as "draft" | "published" | "suspended");
        const loadedDraft: OwnerDraft = {
          ...emptyDraft,
          ownerName: loadedOwnerName,
          phone: profile?.phone ?? emptyDraft.phone,
          email: user.email ?? emptyDraft.email,
          businessName: venue.business_name,
          description: venue.description,
          address: venue.street_address,
          barangay: venue.barangay,
          courts: activeCourts.length ? activeCourts.map(court => ({ id: court.id, name: court.name, surface: court.surface, covered: court.setting === "covered_outdoor" ? "Covered outdoor" : court.setting[0].toUpperCase() + court.setting.slice(1), price: String(court.hourly_rate_php) })) : emptyDraft.courts,
        };
        setDraft(loadedDraft);
        setSavedSnapshot(JSON.stringify({ draft: loadedDraft }));
      }
      setLoadingVenue(false);
    })();
    return () => { cancelled = true; };
  }, [user]);

  function update<K extends keyof OwnerDraft>(key: K, value: OwnerDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  function updateCourt(id: string, key: keyof Omit<CourtEntry, "id">, value: string) {
    setDraft(current => ({ ...current, courts: current.courts.map(court => court.id === id ? { ...court, [key]: value } : court) }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setSaving(true);
    setSaveError("");
    const supabase = createClient();
    try {
      const { data: existing, error: lookupError } = await supabase.from("venues").select("id").eq("owner_id", user.id).limit(1).maybeSingle();
      if (lookupError) throw lookupError;

      const venuePayload = { owner_id: user.id, business_name: draft.businessName, description: draft.description, street_address: draft.address, barangay: draft.barangay };
      const venueResult = existing
        ? await supabase.from("venues").update(venuePayload).eq("id", existing.id).select("id").single()
        : await supabase.from("venues").insert({ ...venuePayload, status: "draft" as const }).select("id").single();
      if (venueResult.error) throw venueResult.error;
      const venueId = venueResult.data.id;

      const { error: profileError } = await supabase.from("profiles").update({ full_name: draft.ownerName, phone: draft.phone }).eq("id", user.id);
      if (profileError) throw new Error(`Venue saved; profile update failed: ${profileError.message}`);

      // Avoid deleting court rows with reservations; rename/update existing rows and insert new ones.
      const { data: oldCourts, error: oldCourtsError } = await supabase.from("courts").select("id,name").eq("venue_id", venueId);
      if (oldCourtsError) throw oldCourtsError;
      const retainedIds = new Set<string>();
      const savedCourts: CourtEntry[] = [];
      for (const court of draft.courts) {
        const old = oldCourts?.find(row => row.name === court.name);
        const values = { venue_id: venueId, name: court.name, surface: court.surface, setting: court.covered === "Covered outdoor" ? "covered_outdoor" : court.covered.toLowerCase(), hourly_rate_php: Number(court.price), is_active: true };
        if (old) {
          const { error } = await supabase.from("courts").update(values).eq("id", old.id);
          if (error) throw error;
          retainedIds.add(old.id);
          savedCourts.push({ ...court, id: old.id });
        } else {
          const { data, error } = await supabase.from("courts").insert(values).select("id").single();
          if (error) throw error;
          retainedIds.add(data.id);
          savedCourts.push({ ...court, id: data.id });
        }
      }
      const removedIds = oldCourts?.filter(row => !retainedIds.has(row.id)).map(row => row.id) ?? [];
      if (removedIds.length) {
        const { error } = await supabase.from("courts").update({ is_active: false }).in("id", removedIds);
        if (error) throw error;
      }

      setVenueId(venueId);
      setCourtIds([...retainedIds]);
      setDraft(current => ({ ...current, courts: savedCourts }));
      const { data: updatedVenue } = await supabase.from("venues").select("status").eq("id", venueId).single();
      if (updatedVenue) setVenueStatus(updatedVenue.status as "draft" | "published" | "suspended");
      setSavedSnapshot(JSON.stringify({ draft: { ...draft, courts: savedCourts } }));
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save your venue. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish() {
    if (!user || !venueId) return;
    setSaving(true);
    setSaveError("");
    const supabase = createClient();
    try {
      if (venueStatus === "published") {
        const { error } = await supabase.from("venues").update({ status: "draft" }).eq("id", venueId).eq("owner_id", user.id);
        if (error) throw error;
        setVenueStatus("draft");
        return;
      }
      const { count, error: courtsError } = await supabase.from("courts").select("id", { count: "exact", head: true }).eq("venue_id", venueId).eq("is_active", true);
      if (courtsError) throw courtsError;
      if (!count) throw new Error("Add at least one active court before publishing.");
      const weekStart = currentWeekStartKey();
      const { data: scheduleRows, error: scheduleError } = await supabase.from("court_weekly_overrides").select("court_id,is_closed").in("court_id", courtIds).eq("week_start", weekStart);
      if (scheduleError) throw scheduleError;
      if (!scheduleRows?.some(row => !row.is_closed)) throw new Error("Save at least one open day for a court this week before publishing.");
      const { error } = await supabase.from("venues").update({ status: "published" }).eq("id", venueId).eq("owner_id", user.id);
      if (error) throw error;
      setVenueStatus("published");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not update publishing status.");
    } finally {
      setSaving(false);
    }
  }

  const hasUnsavedDetails = !venueId || (savedSnapshot !== null && savedSnapshot !== JSON.stringify({ draft }));

  return <div className="space-y-6">
    {!user ? <OwnerAuth onAuthenticated={setUser} /> : <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4"><p className="text-sm text-muted">Signed in as <strong className="text-ink">{user.email}</strong></p><button type="button" onClick={async () => { await createClient().auth.signOut(); setUser(null); }} className="text-sm font-semibold text-muted underline-offset-4 hover:underline">Sign out</button></div>}
    {user && <form onSubmit={handleSubmit} className="space-y-6">
      {loadingVenue && <p role="status" className="rounded-xl bg-surface p-4 text-sm text-muted">Loading your saved venueâ€¦</p>}
      <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
        <div className="mb-6 flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-hellblau text-lg font-black">01</span><div><h2 className="text-xl font-extrabold">Owner profile</h2><p className="mt-1 text-sm leading-6 text-muted">The person responsible for this venue and its bookings.</p></div></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Your name" required><TextInput required autoComplete="name" value={draft.ownerName} onChange={event => update("ownerName", event.target.value)} placeholder="e.g. Alex Santos" /></FormField>
          <FormField label="Venue or business name" required><TextInput required value={draft.businessName} onChange={event => update("businessName", event.target.value)} placeholder="e.g. Rally Sports Club" /></FormField>
          <FormField label="Email address" required><TextInput required type="email" autoComplete="email" value={draft.email || user.email || ""} onChange={event => update("email", event.target.value)} placeholder="you@example.com" /></FormField>
          <FormField label="Phone number" required><TextInput required type="tel" autoComplete="tel" value={draft.phone} onChange={event => update("phone", event.target.value)} placeholder="+63 9XX XXX XXXX" /></FormField>
        </div>
      </section>

      <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
        <div className="mb-6 flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-chocolate-soft text-lg font-black">02</span><div><h2 className="text-xl font-extrabold">Venue details</h2><p className="mt-1 text-sm leading-6 text-muted">Help players find the right place in Cordova.</p></div></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Street address" required><TextInput required autoComplete="street-address" value={draft.address} onChange={event => update("address", event.target.value)} placeholder="Street, building, or landmark" /></FormField>
          <FormField label="Barangay" required><TextInput required autoComplete="address-level3" value={draft.barangay} onChange={event => update("barangay", event.target.value)} placeholder="Barangay in Cordova" /></FormField>
          <div className="sm:col-span-2"><FormField label="About your venue" hint="Optional"><TextArea maxLength={500} value={draft.description} onChange={event => update("description", event.target.value)} placeholder="Tell players what to expect, where to park, or what amenities are available." /></FormField></div>
        </div>
      </section>

      <section id="court-schedules" className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4"><div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-hellblau-soft text-lg font-black">03</span><div><h2 className="text-xl font-extrabold">Court details</h2><p className="mt-1 text-sm leading-6 text-muted">Add each bookable court and its hourly rate.</p></div></div><span className="rounded-full bg-surface-soft px-3 py-1.5 text-xs font-bold text-muted">{draft.courts.length} {draft.courts.length === 1 ? "court" : "courts"}</span></div>
        {draft.courts.length > 1 && <nav aria-label="Choose court" className="mb-4 flex flex-wrap gap-2 rounded-2xl bg-paper p-3">
          {draft.courts.map((court, index) => <button key={court.id} type="button" aria-current={activeCourtIndex === index ? "page" : undefined} onClick={() => setActiveCourtIndex(index)} className={`rounded-full px-4 py-2 text-xs font-bold transition ${activeCourtIndex === index ? "bg-ink text-white" : "border border-line bg-surface text-ink hover:border-hellblau-border"}`}>{court.name || `Court ${index + 1}`}</button>)}
        </nav>}
        <div className="space-y-4">{draft.courts.slice(activeCourtIndex, activeCourtIndex + 1).map(court => <div key={court.id} className="rounded-2xl border border-line bg-paper/70 p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><h3 className="font-bold">Court {activeCourtIndex + 1}</h3>{draft.courts.length > 1 && <button type="button" onClick={() => { setActiveCourtIndex(index => Math.min(index, draft.courts.length - 2)); update("courts", draft.courts.filter(item => item.id !== court.id)); }} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger-soft">Remove</button>}</div><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><FormField label="Court name"><TextInput required value={court.name} onChange={event => updateCourt(court.id, "name", event.target.value)} /></FormField><FormField label="Surface"><SelectInput value={court.surface} onChange={event => updateCourt(court.id, "surface", event.target.value)}><option>Acrylic</option><option>Concrete</option><option>Sport court tiles</option><option>Other</option></SelectInput></FormField><FormField label="Court setting"><SelectInput value={court.covered} onChange={event => updateCourt(court.id, "covered", event.target.value)}><option>Outdoor</option><option>Indoor</option><option>Covered outdoor</option></SelectInput></FormField><FormField label="Hourly rate" hint="₱"><TextInput required min="0" step="50" type="number" value={court.price} onChange={event => updateCourt(court.id, "price", event.target.value)} placeholder="e.g. 300" /></FormField></div><div className="mt-5 border-t border-line pt-5">{courtIds.includes(court.id) ? <FutureWeekScheduler key={court.id} courtId={court.id} courtName={court.name} /> : <p className="text-sm text-muted">Save venue details to create this court before setting its schedule.</p>}</div></div>)}</div>
        <button type="button" onClick={() => { setActiveCourtIndex(draft.courts.length); update("courts", [...draft.courts, newCourt(draft.courts.length)]); }} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-dashed border-hellblau-border px-4 py-3 text-sm font-bold text-hellblau-deep transition hover:border-accent hover:bg-chocolate-wash"><span className="text-lg">+</span> Add another court</button>
      </section>

      {(hasUnsavedDetails || (venueId && venueStatus !== "published")) && !loadingVenue && <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface/95 p-4 shadow-[0_8px_30px_rgb(61_48_52_/_12%)] backdrop-blur"><div className="max-w-md">{saveError && <p role="alert" className="mb-1 text-xs font-semibold leading-5 text-danger">{saveError}</p>}<p className="text-xs leading-5 text-muted">Venue status: <strong className="text-ink">{venueStatus ?? "unsaved draft"}</strong>. Save hours from each court card above.</p></div><div className="flex flex-wrap items-center gap-3">{venueId && <Button type="button" variant="outline" size="md" disabled={saving} onClick={togglePublish}>{venueStatus === "published" ? "Unpublish venue" : "Publish venue"}</Button>}{hasUnsavedDetails && <Button type="submit" size="md" disabled={saving}>{saving ? "Savingâ€¦" : "Save venue details"}</Button>}</div></div>}
    </form>}
  </div>;
}
