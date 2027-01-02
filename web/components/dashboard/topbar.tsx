"use client";

import Link from "next/link";
import { BugButton } from "@/components/report/bug-button";
import { BalanceLink } from "@/components/publik/balance";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { PanelLeft } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/dashboard/client";
import { fmtNum } from "@/lib/dashboard/format";
import { cn } from "@/lib/cn";
import { Tooltip } from "@/components/ui/tooltip";
import { useDashboard } from "./context";

export function Avatar({ className }: { className?: string }) {
  return (
    <span className={cn("inline-block size-8 shrink-0 rounded-full bg-[#cfd3d8]", className)} aria-hidden>
      <svg viewBox="0 0 32 32" className="size-full" fill="#f6f5f1">
        <circle cx="16" cy="13" r="5" />
        <path d="M6 28c1-6 5-8 10-8s9 2 10 8z" />
      </svg>
    </span>
  );
}

/** Words of the scans saved this month. A count only: GPTHero has no word limit. */
export function WordsScanned({ className }: { className?: string }) {
  const { summary } = useDashboard();
  return (
    <Link
      href="/dashboard/settings/usage"
      className={cn("whitespace-nowrap rounded-md px-1 text-[11px] font-medium leading-4 text-gray-400 hover:text-ink focus-ring", className)}
      data-testid="words-scanned"
    >
      {fmtNum(summary.wordsUsed)} <span className="font-normal">words scanned this month</span>
    </Link>
  );
}

export function TopBar() {
  const path = usePathname();
  const { railOpen, setRailOpen, docTitle, setDocTitle } = useDashboard();
  const editor = path === "/dashboard";
  const detail = /^\/dashboard\/scans\/[^/]+$/.test(path);
  const savedTitle = useRef("");
  const { toast } = useToast();
  return (
    <div className="relative z-[60] flex h-16 w-full shrink-0 items-center justify-between gap-4 border-b border-gray-100 bg-cream px-5 md:px-8">
      <div className="flex min-w-0 items-center gap-4">
        <button
          type="button"
          data-sidebar-toggle="true"
          aria-label="Toggle sidebar"
          aria-expanded={railOpen}
          onClick={() => setRailOpen((v) => !v)}
          className="flex size-8 items-center justify-center rounded-full text-gray-400 hover:bg-black/5 focus-ring"
        >
          <PanelLeft className="size-4" />
        </button>
        {(editor || detail) && (
          <input
            name="editable-title"
            aria-label="Document title"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            // On a stored scan the new title is saved when the field loses focus (or on Enter).
            onFocus={() => (savedTitle.current = docTitle)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setDocTitle(savedTitle.current);
                requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
              }
            }}
            onBlur={() => {
              if (!detail) return;
              const t = docTitle.trim();
              if (!t) return setDocTitle(savedTitle.current);
              if (t === savedTitle.current) return;
              const id = path.split("/")[3];
              api
                .patchScan(id, { title: t })
                .then(() => {
                  savedTitle.current = t;
                  setDocTitle(t);
                  toast({ kind: "success", message: "Title saved." });
                })
                .catch((err: Error) => {
                  setDocTitle(savedTitle.current);
                  toast({ kind: "error", message: err.message });
                });
            }}
            placeholder="Untitled Document"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 max-w-[420px] rounded-md border-2 border-transparent bg-transparent px-2 py-1 text-[16px] font-medium leading-6 text-ink outline-none transition-colors placeholder:text-ink hover:border-gray-100 focus:border-blue-200 focus:bg-white"
          />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        <WordsScanned className="hidden sm:block" />
        <BalanceLink className="max-sm:hidden" />
        <BugButton />
        <Tooltip content="Settings" side="bottom" width={84}>
          <Link href="/dashboard/settings/account" aria-label="Settings" data-testid="settings-button" className="block rounded-full focus-ring">
            <Avatar />
          </Link>
        </Tooltip>
      </div>
    </div>
  );
}
