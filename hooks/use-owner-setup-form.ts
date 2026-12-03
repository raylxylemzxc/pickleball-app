"use client";

import { useEffect, useState, type FormEvent } from "react";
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

export function useOwnerSetupForm({ initialUser = null }: { initialUser?: AuthenticatedUser | null }) {  const [draft, setDraft] = useState<OwnerDraft>(emptyDraft);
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
  async function signOut() {
    await createClient().auth.signOut();
    setUser(null);
  }

  return { draft, setDraft, activeCourtIndex, setActiveCourtIndex, user, setUser, saving, savedSnapshot, saveError, setSaveError, venueId, courtIds, venueStatus, loadingVenue, update, updateCourt, handleSubmit, togglePublish, hasUnsavedDetails, signOut, newCourt };
}