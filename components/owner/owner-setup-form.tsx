"use client";

import { OwnerAuth } from "@/components/owner/owner-auth";
import { FutureWeekScheduler } from "@/components/owner/future-week-scheduler";
import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput } from "@/components/ui/form-field";
import { useOwnerSetupForm } from "@/hooks/use-owner-setup-form";

type AuthenticatedUser = { id: string; email?: string; fullName?: string };

export function OwnerSetupForm({ initialUser = null }: { initialUser?: AuthenticatedUser | null }) {
  const { draft, activeCourtIndex, setActiveCourtIndex, user, setUser, saving, saveError, venueId, courtIds, venueStatus, loadingVenue, update, updateCourt, handleSubmit, togglePublish, hasUnsavedDetails, signOut, newCourt } = useOwnerSetupForm({ initialUser });  return <div className="space-y-6">
    {!user ? <OwnerAuth onAuthenticated={setUser} /> : <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4"><p className="text-sm text-muted">Signed in as <strong className="text-ink">{user.email}</strong></p><button type="button" onClick={signOut} className="text-sm font-semibold text-muted underline-offset-4 hover:underline">Sign out</button></div>}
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
