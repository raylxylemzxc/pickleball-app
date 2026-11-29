import { AccountNav } from "@/components/account-nav";
import { Container } from "@/components/ui/container";
import Link from "next/link";

export function SiteHeader() {
  return <header className="py-5">
    <Container className="flex items-center justify-between gap-4">
      <Link href="/" className="flex items-center gap-2 text-xl font-black tracking-tight text-ink"><span className="grid size-9 place-items-center rounded-full bg-hellblau text-sm">R</span> rally<span className="text-hellblau">.</span></Link>
      <AccountNav />
    </Container>
  </header>;
}
