import { redirect } from "next/navigation";
import { OwnerSetupForm } from "@/components/owner/owner-setup-form";
import { Container } from "@/components/ui/container";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Set up your venue | Rally",
  description: "Manage this venue, its pickleball courts, hours, and reservations.",
};

export default async function OwnerSetupPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin?next=%2Fowner%2Fsetup");
  const { data: profile } = await supabase.from("profiles").select("owner_enabled").eq("id", user.id).maybeSingle();
  if (!profile?.owner_enabled) redirect("/");
  return <main className="min-h-screen bg-paper text-ink">
    <header className="border-b border-line bg-surface/70 py-4">
      <Container className="flex items-center justify-between">
        <a href="/owner" className="flex items-center gap-2 text-lg font-black tracking-tight"><span className="grid size-8 place-items-center rounded-full bg-hellblau text-sm">R</span> rally<span className="text-hellblau">.</span></a>
        <a href="/owner" className="text-sm font-semibold text-muted transition hover:text-ink">Owner dashboard</a>
      </Container>
    </header>
    <section className="py-10 sm:py-14">
      <Container width="content">
        <div className="mb-8"><p className="text-xs font-bold uppercase tracking-[.16em] text-accent">Court owner setup</p><h1 className="mt-3 text-4xl font-black tracking-[-.045em] sm:text-5xl">Tell players about your place.</h1><p className="mt-4 max-w-2xl leading-7 text-muted">Add your owner contact, venue location, and the courts players can book. You can add availability after the listing details are ready.</p></div>
        <OwnerSetupForm initialUser={user ? { id: user.id, email: user.email ?? undefined, fullName: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : undefined } : null} />
      </Container>
    </section>
  </main>;
}
