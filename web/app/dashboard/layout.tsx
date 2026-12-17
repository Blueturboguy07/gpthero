import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/shell";
import { PublikGate } from "@/components/publik/publik-provider";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

// Hosted version: the dashboard shows a "Sign in with publik" card until the person signed in (local version: no card).
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <PublikGate>
      <DashboardShell>{children}</DashboardShell>
    </PublikGate>
  );
}
