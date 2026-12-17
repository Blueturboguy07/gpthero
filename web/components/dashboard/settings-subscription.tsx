import Link from "next/link";
import { SectionTitle, SettingsCard } from "./settings-shell";
import { isHostedClient } from "@/lib/publik/client";

/** GPTHero has no plans and no payments: this page says so in one note. */
export function SubscriptionSettings() {
  return (
    <div data-testid="subscription-settings">
      <SectionTitle>Free and open source</SectionTitle>
      <SettingsCard>
        <div className="rounded-xl border border-gray-100 bg-white p-4">
          <p className="text-[16px] font-semibold text-ink" data-testid="free-note">{isHostedClient() ? "GPTHero is billed through publik." : "GPTHero is free and runs on this computer."}</p>
          <p className="mt-1.5 text-[12px] text-muted">{isHostedClient() ? "Each scan is billed by compute seconds, and each language model feature by tokens, to your publik balance. The pricing page has the numbers." : "Every feature in this build is open to you. There is no account and no word limit."}</p>
          <Link
            href="/pricing"
            className="mt-4 inline-flex h-8 items-center rounded-full px-4 text-[13px] text-ink ring-1 ring-inset ring-gray-100 hover:bg-gray-50 focus-ring"
          >
            See what this build includes
          </Link>
        </div>
      </SettingsCard>
    </div>
  );
}
