import type { ReactNode } from "react";
import { BugButton } from "@/components/report/bug-button";
import { Wordmark } from "@/components/site/wordmark";
import { HostedText } from "@/components/publik/publik-provider";

/**
 * Centered status page (404, 500). Layout from ui-spec.md "Error page":
 * wordmark, 28px title, two lines of text, two 50px buttons (filled + outlined), small footer lines.
 * Pass `statusButton` classes to the two actions for the same button shape.
 */
export const statusButton = "h-[50px]! rounded-lg! px-6! text-[15px]!";

export function StatusPage({ title, text, actions }: { title: string; text: string; actions: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-gray-50 px-6 py-16 text-center">
      <BugButton floating />
      <Wordmark />
      <h1 className="mt-7 text-[28px] font-semibold leading-9 tracking-[-0.5px] text-ink">{title}</h1>
      <p className="mt-3 max-w-[380px] text-[16px] leading-[26px] text-muted">{text}</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">{actions}</div>
      <p className="mt-14 text-[13px] leading-[30px] text-muted"><HostedText local="GPTHero, an open AI detector that runs locally" hosted="GPTHero, an open AI detector" /></p>
      <p className="text-[13px] leading-[30px] text-muted"><HostedText local="Your text stays on this machine" hosted="Sign in with publik to scan a text" /></p>
    </div>
  );
}
