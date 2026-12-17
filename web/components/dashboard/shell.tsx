"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { DashboardProvider } from "./context";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";

export function DashboardShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  // Same as the reference: the rail starts collapsed in the editor and open elsewhere.
  return (
    <DashboardProvider initialRailOpen={path !== "/dashboard"}>
      <div className="flex min-h-svh bg-paper font-sans text-ink" data-testid="dashboard-layout-grid">
        <Sidebar />
        <div className="flex h-svh min-w-0 flex-1 flex-col overflow-hidden bg-paper">
          <TopBar />
          <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{children}</main>
        </div>
      </div>
    </DashboardProvider>
  );
}
