import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rally — Live pickleball availability",
  description: "See the earliest available court time and reserve a session at this venue.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
