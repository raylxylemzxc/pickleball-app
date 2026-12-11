import { redirect } from "next/navigation";
import Link from "next/link";
import { OwnerAuth } from "@/components/owner/owner-auth";
import { safeInternalRedirect } from "@/lib/safe-redirect";
import { Container } from "@/components/ui/container";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Sign in | Rally", description: "Sign in to reserve a court or manage this venue." };

export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const supabase = await createClient();
  const { next } = await searchParams;
  const destination = safeInternalRedirect(Array.isArray(next) ? next[0] : next);
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect(destination);

  return <main className="min-h-screen bg-paper py-10 text-ink sm:py-16"><Container width="content">
    <Link href="/" className="mb-10 inline-flex items-center gap-2 text-lg font-black"><span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-hellblau text-sm">R</span> rally<span className="text-hellblau">.</span></Link>
    <div className="mb-7"><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">Rally account</p><h1 className="mt-2 text-3xl font-black tracking-tight">Sign in</h1><p className="mt-2 text-sm leading-6 text-muted">Reserve a court or manage this venue.</p></div>
    <OwnerAuth />
  </Container></main>;
}
