"use client";

// What the person has left (hosted version, signed in): one short link in every bar, and the card in the settings.
// The numbers come from GET /api/publik/left (lib/publik/client.ts), the words from lib/publik/balance.ts.
import Link from "next/link";
import { useEffect } from "react";
import { Wallet } from "lucide-react";
import { cn } from "@/lib/cn";
import { PUBLIK_URL } from "@/components/site/nav";
import { usePublik } from "./publik-provider";
import { balanceLevel, balanceNote, balanceWords } from "@/lib/publik/balance";
import { freshLeft } from "@/lib/publik/client";

export const BALANCE_HREF = "/dashboard/settings/subscription";
// publik's /billing sends a signed-in person to the plan page (Manage billing, Cancel plan)
// and a signed-out person to sign-in first, then to that page.
export const MANAGE_PLAN_URL = `${PUBLIK_URL}/billing?source=gpthero&intent=manage`;

function useBalance() {
  const { hosted, state, left, leftAt } = usePublik();
  const on = hosted && state === "claimed";
  useEffect(() => {
    if (!on) return;
    const look = () => document.visibilityState === "visible" && freshLeft();
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [on]);
  return { on, left, asked: leftAt > 0 };
}

/** "$3.12 left" or "74% of your plan left". With no answer from publik: "Balance", and the card says more. */
export function BalanceLink({ className }: { className?: string }) {
  const { on, left } = useBalance();
  if (!on) return null;
  return (
    <Link
      href={BALANCE_HREF}
      title="Your publik balance"
      data-testid="balance-link"
      className={cn(
        "no-print inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[12px] font-medium tabular-nums hover:bg-black/5 focus-ring",
        left && balanceLevel(left) !== "ok" && "bg-ai-100 px-3 text-ai-700 hover:bg-ai-100! hover:opacity-80", // the hover color of the dark bar hides these words
        className,
      )}
    >
      <Wallet className="size-3.5" strokeWidth={1.75} aria-hidden />
      {left ? balanceWords(left) : "Balance"}
    </Link>
  );
}

/** The card in the settings: what is left, what it means, and one link to publik. */
export function BalanceCard() {
  const { left, asked } = useBalance();
  const note = left && balanceNote(left);
  const low = left && balanceLevel(left) !== "ok";
  const [label, href] = !left
    ? ["See it on publik", `${PUBLIK_URL}/wallet`]
    : left.onPlan && !low
      ? ["See your plan", MANAGE_PLAN_URL]
      : ["Add credit", left.url ?? `${PUBLIK_URL}/wallet/add`];
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-100 bg-white p-4" data-testid="balance-card">
      <div className="max-w-[460px]" role="status">
        <p className={left ? "text-[22px] font-semibold text-ink" : "text-[14px] text-muted"} data-testid="balance-words">
          {left ? balanceWords(left) : asked ? "Your balance does not load right now. GPTHero works as before." : "Your balance loads."}
        </p>
        {note ? <p className={cn("mt-1 text-[13px] leading-5", low ? "text-ai-700" : "text-muted")}>{note}</p> : null}
      </div>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="balance-publik"
        className="inline-flex h-8 items-center rounded-full px-4 text-[13px] font-medium text-ink ring-1 ring-inset ring-gray-100 hover:bg-gray-50 focus-ring"
      >
        {label}
      </a>
    </div>
  );
}
