"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeInternalRedirect } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/client";

export function useOwnerAuth(onAuthenticated?: (user: { id: string; email?: string; fullName?: string }) => void) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    if (searchParams.get("mode") === "signup") setMode("signup");
  }, [searchParams]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The submit button stays focusable while busy, so duplicates are blocked here.
    // A ref, not `busy`: a second submit can arrive before React re-renders.
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submit();
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError("");
    setNotice("");
    const supabase = createClient();
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email, password, options: { data: { full_name: name, role: "player" } } })
      : await supabase.auth.signInWithPassword({ email, password });
    if (result.error) return setError(result.error.message);
    if (!result.data.user) return setError("Supabase did not return a user. Please try again.");
    if (mode === "signup" && !result.data.session) {
      setNotice("Check your email to confirm the account, then return here and sign in.");
      setMode("signin");
      return;
    }
    if (mode === "signup") {
      const { error: profileError } = await supabase.from("profiles").update({ role: "player", full_name: name }).eq("id", result.data.user.id);
      if (profileError) return setError(`Account created, but the profile role could not be saved: ${profileError.message}`);
    }
    onAuthenticated?.({
      id: result.data.user.id,
      email: result.data.user.email,
      fullName: typeof result.data.user.user_metadata?.full_name === "string" ? result.data.user.user_metadata.full_name : undefined,
    });
    if (!onAuthenticated) router.replace(safeInternalRedirect(searchParams.get("next")));
  }

  function toggleMode() {
    setMode(current => current === "signup" ? "signin" : "signup");
    setError("");
    setNotice("");
  }

  return { mode, name, setName, email, setEmail, password, setPassword, notice, error, busy, handleSubmit, toggleMode };
}
