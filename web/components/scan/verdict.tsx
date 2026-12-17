"use client";

import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { cn } from "@/lib/cn";
import { RingGauge } from "@/components/ui/ring-gauge";
import { Tooltip } from "@/components/ui/tooltip";
import { GPTHeroMark } from "@/components/site/wordmark";
import { CLASS_COLOR, CLASS_WORD, classPercents, verdictFor } from "@/lib/scan/analysis";
import type { DetectResult, DocClass } from "@/lib/scan/types";
import Link from "next/link";

const RING_TEXT: Record<DocClass, string> = { ai: "text-ai-500", mixed: "text-mixed-500", human: "text-human-500" };
const UNDERLINE: Record<DocClass, string> = { ai: "decoration-ai-500", mixed: "decoration-mixed-500", human: "decoration-human-500" };

/** Ring gauge + engine line + verdict sentence (ui-spec.md (e), result panel item 3). */
export function VerdictBlock({ result }: { result: DetectResult }) {
  const d = result.document;
  const v = verdictFor(result);
  const cls = d.class;
  const p = d.class_probabilities[cls];
  const segments =
    cls === "mixed"
      ? [
          { value: d.ai_share, color: CLASS_COLOR.ai },
          { value: Math.max(0, 1 - d.ai_share), color: CLASS_COLOR.human },
        ]
      : undefined;
  return (
    <div className="flex items-center gap-4">
      <RingGauge value={p} color={CLASS_COLOR[cls]} segments={segments}>
        <span className={cn("text-[14px] font-medium", RING_TEXT[cls])}>{CLASS_WORD[cls]}</span>
      </RingGauge>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <GPTHeroMark className="size-4" />
          <span>GPTHero AI Detection</span>
          <span className="rounded bg-gray-75 px-1.5 py-px text-[12px] font-medium text-ink">Vanguard model</span>
        </div>
        <p className="mt-1 text-[18px] leading-7 text-ink">
          {v.confidence === "uncertain" ? (
            <span className="text-muted">{v.lead}</span>
          ) : (
            <>
              We are <span className="font-semibold">{v.lead}</span> {v.before}{" "}
              <span className={cn("underline decoration-2 underline-offset-4", UNDERLINE[cls])}>{v.phrase}</span>
            </>
          )}
          <Tooltip content={v.explanation} width={280}>
            <button type="button" aria-label="What this result means" className="ml-1.5 inline-flex align-[-3px] text-muted hover:text-ink">
              <Info className="size-4" strokeWidth={1.75} />
            </button>
          </Tooltip>
        </p>
      </div>
    </div>
  );
}

/** "Chance this entire text is..." chips with expandable sub-rows. */
export function ProbabilityChips({ result }: { result: DetectResult }) {
  const d = result.document;
  const pc = classPercents(d.class_probabilities);
  const [open, setOpen] = useState<DocClass | null>(null);
  const sents = result.sentences || [];
  const aiSents = sents.filter((s) => s.label === "ai").length;
  const chips: { key: DocClass; label: string; value: number; ring: string; text: string }[] = [
    { key: "ai", label: "AI", value: pc.ai, ring: "ring-ai-500", text: "text-ai-700" },
    { key: "mixed", label: "Mixed", value: pc.mixed, ring: "ring-mixed-500", text: "text-mixed-500" },
    { key: "human", label: "Human", value: pc.human, ring: "ring-human-500", text: "text-human-700" },
  ];
  return (
    <div>
      <p className="text-[14px] leading-5 text-ink">Chance this entire text is...</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {chips.map((c) => {
          const predicted = d.class === c.key;
          return (
            <button
              key={c.key}
              type="button"
              aria-expanded={open === c.key}
              onClick={() => setOpen(open === c.key ? null : c.key)}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-full bg-white px-3 text-[13px] ring-inset transition-colors hover:bg-gray-50 focus-ring",
                c.ring,
                predicted ? cn("font-semibold ring-2", c.text) : "font-medium text-muted ring-[1.5px]",
              )}
            >
              {c.label} {c.value}%
              <ChevronDown className={cn("size-3.5 transition-transform", open === c.key && "rotate-180")} strokeWidth={2} />
            </button>
          );
        })}
      </div>
      {open ? (
        <div className="mt-3 border-l-[3px] pl-3" style={{ borderColor: CLASS_COLOR[open] }}>
          <div className="flex flex-col gap-1.5">
            {open === "ai" ? (
              <SubRow checked label={`${pc.ai}% chance AI generated`} />
            ) : open === "mixed" ? (
              <>
                <SubRow checked label={`${pc.mixed}% chance of a mix of AI and human text`} />
                <SubRow label={`${aiSents}/${sents.length} sentences lean AI · ${Math.round(d.ai_share * 100)}% of words`} />
              </>
            ) : (
              <SubRow checked label={`${pc.human}% chance human written`} />
            )}
          </div>
          <p className="mt-2 text-[12px] font-medium leading-[18px] text-ink">
            This number is the model&apos;s confidence for the whole text. It is not the percentage of AI text.
          </p>
          <Link href="/how-it-works" className="mt-1 inline-block text-[12px] text-blue-500 underline underline-offset-2">
            How does AI detection work?
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function SubRow({ label, checked }: { label: string; checked?: boolean }) {
  return (
    <div className="flex items-center gap-2 rounded-full bg-sand px-3 py-1 text-[12px] leading-5 text-ink">
      <span
        className={cn(
          "flex size-3.5 shrink-0 items-center justify-center rounded-full border",
          checked ? "border-ink" : "border-gray-200",
        )}
        aria-hidden
      >
        {checked ? <span className="size-2 rounded-full bg-ink" /> : null}
      </span>
      <span>{label}</span>
    </div>
  );
}
