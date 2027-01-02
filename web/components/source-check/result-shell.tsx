"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BugButton } from "@/components/report/bug-button";
import { BalanceLink } from "@/components/publik/balance";
import { LayoutDashboard, Plus } from "lucide-react";
import { Wordmark } from "@/components/site/wordmark";
import { buttonClass } from "@/components/ui/button";

/** Top bar of the source-check result pages (same pattern as /scan). */
export function ResultTopBar({ title, newHref, newLabel }: { title: string; newHref: string; newLabel: string }) {
  return (
    <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b border-line bg-white px-4 sm:gap-4 sm:px-6">
      <Wordmark size="sm" />
      <span className="hidden h-5 w-px bg-line sm:block" />
      <h1 className="min-w-0 flex-1 truncate text-[16px] font-medium text-ink">{title}</h1>
      <span className="hidden rounded-full bg-gray-75 px-2.5 py-1 text-label-xs text-muted md:inline" title="This scan stays in this browser tab only.">Not saved to the dashboard</span>
      <BalanceLink className="max-lg:hidden" />
      <BugButton />
      <Link href="/dashboard" className={buttonClass("ghost", "sm", "hidden sm:inline-flex")}>
        <LayoutDashboard className="size-4" strokeWidth={1.75} /> <span className="max-sm:sr-only">Dashboard</span>
      </Link>
      <Link href={newHref} className={buttonClass("dark", "sm")}>
        <Plus className="size-4" strokeWidth={2} /> <span className="max-sm:sr-only">{newLabel}</span>
      </Link>
    </header>
  );
}

/** Empty state: a heading, a line and a scanner. */
export function StartPanel({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 items-start justify-center overflow-y-auto bg-sand px-6 py-16">
      <div className="w-full max-w-[630px]">
        <h2 className="mb-2 text-headline text-ink">{title}</h2>
        <p className="mb-6 text-body-md text-muted">{lead}</p>
        {children}
      </div>
    </div>
  );
}
