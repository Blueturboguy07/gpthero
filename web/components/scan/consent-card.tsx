"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Modal } from "@/components/ui/modal";

/**
 * F5 of the design notes section 4.5: the one-time consent card. It replaces the source row in
 * place after the first answer "I wrote it", "An AI tool wrote it" or "Part me, part AI". Two equal
 * buttons, no pre-focus on "Yes": focus goes to the heading. Close or Escape = "No". No focus trap.
 * Also used by Settings > Privacy (variant "settings") before the training switch turns on.
 */
export function ConsentCard({
  onChoice,
  busy,
  variant = "row",
  className,
}: {
  onChoice: (choice: "train" | "declined") => void;
  busy?: boolean;
  variant?: "row" | "settings";
  className?: string;
}) {
  const hid = useId();
  const headRef = useRef<HTMLHeadingElement>(null);
  const [stored, setStored] = useState(false);

  useEffect(() => {
    headRef.current?.focus();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && !stored) {
      e.preventDefault();
      onChoice("declined");
    }
  };

  // Same size and style for both answers (white pill, like the "white" button variant).
  const btn =
    "inline-flex min-h-11 w-full items-center justify-center rounded-full bg-white px-4 py-2 text-center text-[14px] font-medium leading-5 text-ink ring-1 ring-inset ring-gray-200 transition-colors hover:bg-gray-50 focus-ring disabled:opacity-60";

  return (
    <div
      role="group"
      aria-labelledby={hid}
      onKeyDown={onKeyDown}
      data-consent-card
      className={cn("rounded-xl border border-line bg-white p-4", variant === "row" && "mx-6 mb-3 sm:mx-8", className)}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 id={hid} ref={headRef} tabIndex={-1} className="rounded-sm text-[15px] font-semibold leading-6 text-ink outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
          Keep this text to train GPTHero?
        </h3>
        {variant === "row" ? (
          <button
            type="button"
            aria-label="Close"
            onClick={() => onChoice("declined")}
            className="-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-black/5 hover:text-ink focus-ring"
          >
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="mt-1 space-y-1 text-[13px] leading-5 text-ink">
        <p>If you say yes, GPTHero keeps the texts that you label and your answers in its training store.</p>
        <p>The store is on this computer. Nothing is sent to another computer.</p>
        <p>We use them only to train and test the detector.</p>
        <p>Only say yes for text that you wrote, or AI text that you made. Do not say yes for another person&apos;s work.</p>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={busy} className={btn} onClick={() => onChoice("train")}>
          Yes, keep my texts. I am 18 or older.
        </button>
        <button type="button" disabled={busy} className={btn} onClick={() => onChoice("declined")}>
          No, do not keep my texts
        </button>
      </div>
      <p className="mt-2 text-[12px] leading-4 text-muted">
        <button type="button" onClick={() => setStored(true)} className="rounded-sm text-ink underline underline-offset-2 hover:opacity-80 focus-ring">
          What is stored
        </button>
        {" · "}You can change this at any time in Settings &gt; Privacy.
      </p>
      <WhatIsStoredModal open={stored} onClose={() => setStored(false)} />
    </div>
  );
}

const STORED_ROWS: [string, string, string][] = [
  ["Your answers (who wrote it, tool, edits, rating, reason)", "Kept", "Kept"],
  ["The detector result (score, verdict, model version)", "Kept", "Kept"],
  ["A fingerprint of the text (SHA-256 hash and MinHash)", "Kept", "Kept"],
  ["Word and character counts", "Kept", "Kept"],
  ["The text you scanned", "Not kept", "Kept, only for scans that you labeled"],
  ["Your note on a wrong result", "Not kept", "Kept"],
  ["A random install id (stored as a hash)", "Kept", "Kept"],
  ["Your name, email, IP address", "Never", "Never"],
];

/** The "What is stored" table of the design notes section 4.6. */
export function WhatIsStoredTable({ className }: { className?: string }) {
  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[420px] border-collapse text-left text-[13px] leading-5 text-ink">
        <caption className="sr-only">What the training store keeps, with the switch off and on</caption>
        <thead>
          <tr className="border-b border-line text-[12px] text-muted">
            <th scope="col" className="py-2 pr-3 font-medium">What</th>
            <th scope="col" className="py-2 pr-3 font-medium">Switch off</th>
            <th scope="col" className="py-2 font-medium">Switch on</th>
          </tr>
        </thead>
        <tbody>
          {STORED_ROWS.map(([what, off, on]) => (
            <tr key={what} className="border-b border-line last:border-b-0">
              <th scope="row" className="py-2 pr-3 font-normal">{what}</th>
              <td className="py-2 pr-3">{off}</td>
              <td className="py-2">{on}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WhatIsStoredModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tid = useId();
  return (
    <Modal open={open} onClose={onClose} labelledBy={tid} width={600} showClose>
      <h2 id={tid} className="pr-8 text-[20px] font-semibold leading-7 text-ink">
        What is stored
      </h2>
      <p className="mt-1 text-[13px] leading-5 text-muted">Everything stays on this computer.</p>
      <WhatIsStoredTable className="mt-4" />
    </Modal>
  );
}
