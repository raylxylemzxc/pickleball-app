"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { safeInternalRedirect } from "@/lib/safe-redirect";
import { Button } from "@/components/ui/button";
import { FormField, TextInput } from "@/components/ui/form-field";

export function OwnerAuth({ onAuthenticated }: { onAuthenticated?: (user: { id: string; email?: string; fullName?: string }) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    if (searchParams.get("mode") === "signup") setMode("signup");
  }, [searchParams]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const supabase = createClient();
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email, password, options: { data: { full_name: name, role: "player" } } })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);

    if (result.error) {
      setError(result.error.message);
      return;
    }
    if (!result.data.user) {
      setError("Supabase did not return a user. Please try again.");
      return;
    }
    if (mode === "signup" && !result.data.session) {
      setNotice("Check your email to confirm the account, then return here and sign in.");
      setMode("signin");
      return;
    }
    if (mode === "signup") {
      const { error: profileError } = await supabase.from("profiles").update({ role: "player", full_name: name }).eq("id", result.data.user.id);
      if (profileError) {
        setBusy(false);
        setError(`Account created, but the profile role could not be saved: ${profileError.message}`);
        return;
      }
    }
    setBusy(false);
    onAuthenticated?.({ id: result.data.user.id, email: result.data.user.email, fullName: typeof result.data.user.user_metadata?.full_name === "string" ? result.data.user.user_metadata.full_name : undefined });
    if (!onAuthenticated) router.replace(safeInternalRedirect(searchParams.get("next")));
  }

  return <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
    <div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Rally account</p><h2 className="mt-2 text-xl font-extrabold">{mode === "signup" ? "Create a player account" : "Sign in to continue"}</h2><p className="mt-1 text-sm leading-6 text-muted">All accounts start as players. You can apply for court owner access later.</p></div>
    <form onSubmit={handleSubmit} className="space-y-4">
      {mode === "signup" && <FormField label="Your name" required><TextInput required autoComplete="name" value={name} onChange={event => setName(event.target.value)} /></FormField>}
      <FormField label="Email address" required><TextInput required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></FormField>
      <FormField label="Password" required hint="At least 8 characters"><TextInput required minLength={8} type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={event => setPassword(event.target.value)} /></FormField>
      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      {notice && <p role="status" className="text-sm font-medium text-hellblau-deep">{notice}</p>}
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}</Button><button type="button" onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setError(""); setNotice(""); }} className="text-sm font-semibold text-muted underline-offset-4 hover:underline">{mode === "signup" ? "Already have an account? Sign in" : "Need an account? Sign up"}</button></div>
    </form>
  </section>;
}
