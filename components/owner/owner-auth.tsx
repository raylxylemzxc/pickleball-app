"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { FormField, TextInput } from "@/components/ui/form-field";
import { useOwnerAuth } from "@/hooks/use-owner-auth";

export function OwnerAuth({ onAuthenticated }: { onAuthenticated?: (user: { id: string; email?: string; fullName?: string }) => void }) {
  const { mode, name, setName, email, setEmail, password, setPassword, notice, error, busy, handleSubmit, toggleMode } = useOwnerAuth(onAuthenticated);
  const passwordHintId = useId();

  return <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
    <div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Rally account</p><h2 className="mt-2 text-xl font-extrabold">{mode === "signup" ? "Create a player account" : "Sign in to continue"}</h2><p className="mt-1 text-sm leading-6 text-muted">All accounts start as players. You can apply for court owner access later.</p></div>
    <form onSubmit={handleSubmit} className="space-y-4">
      {mode === "signup" && <FormField label="Your name" required><TextInput required autoComplete="name" value={name} onChange={event => setName(event.target.value)} /></FormField>}
      <FormField label="Email address" required><TextInput required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></FormField>
      <FormField label="Password" required hint="At least 8 characters" hintId={passwordHintId}><TextInput aria-describedby={passwordHintId} required minLength={8} type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={event => setPassword(event.target.value)} /></FormField>
      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      {/* Always mounted so screen readers announce the text when it arrives. */}
      <p role="status" className="text-sm font-medium text-hellblau-deep empty:my-0">{notice}</p>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" aria-disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}</Button><button type="button" onClick={toggleMode} className="text-sm font-semibold text-muted underline-offset-4 hover:underline">{mode === "signup" ? "Already have an account? Sign in" : "Need an account? Sign up"}</button></div>
    </form>
  </section>;
}
