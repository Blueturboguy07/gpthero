"use client";

import Link from "next/link";
import { BalanceCard } from "@/components/publik/balance";
import { useHosted } from "@/components/publik/publik-provider";
import { OwnKeyLine } from "./own-key-line";
import { SectionTitle, SettingsCard } from "./settings-shell";

/** GPTHero has no plans and no payments of its own. Hosted version: what is left on publik. Local version: one note. */
export function SubscriptionSettings() {
  const hosted = useHosted();
  return (
    <div data-testid="subscription-settings">
      <SectionTitle>{hosted ? "Balance and plan" : "Free and open source"}</SectionTitle>
      <SettingsCard className={hosted ? "space-y-4" : undefined}>
        {hosted ? <BalanceCard /> : null}
        <div className="rounded-xl border border-gray-100 bg-white p-4">
          <p className="text-[16px] font-semibold text-ink" data-testid="free-note">{hosted ? "GPTHero is billed through publik." : "GPTHero is free and runs on this computer."}</p>
          <p className="mt-1.5 text-[12px] text-muted">{hosted ? "Each scan is billed by compute seconds, and each language model feature by tokens, to your publik balance. The pricing page has the numbers." : "Every feature in this build is open to you. There is no account and no word limit."}</p>
          {hosted ? <OwnKeyLine /> : null}
          <Link
            href="/pricing"
            className="mt-4 inline-flex h-8 items-center rounded-full px-4 text-[13px] text-ink ring-1 ring-inset ring-gray-100 hover:bg-gray-50 focus-ring"
          >
            {hosted ? "See the prices" : "See what this build includes"}
          </Link>
        </div>
      </SettingsCard>
    </div>
  );
}
