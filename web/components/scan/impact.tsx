"use client";

import { cn } from "@/lib/cn";
import { impactSegments } from "@/lib/scan/analysis";
import type { DetectResult } from "@/lib/scan/types";

/** Impact bar: sentences from high AI impact (left) to high human impact (right). */
export function ImpactBar({ result, className }: { result: DetectResult; className?: string }) {
  const { segments, marker } = impactSegments(result);
  return (
    <div className={className}>
      <div className="relative flex h-2 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`${Math.round(marker * 100)}% of words in AI-leaning sentences`}>
        {segments.map((s) => (
          <span key={s.index} className="h-full first:rounded-l-full last:rounded-r-full" style={{ flexGrow: s.share, flexBasis: 0, backgroundColor: s.color }} />
        ))}
        <span className="absolute top-[-2px] h-3 w-[2px] rounded bg-gray-700" style={{ left: `calc(${(marker * 100).toFixed(2)}% - 1px)` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[12px] leading-4 text-ink">
        <span>High AI impact</span>
        <span>High human impact</span>
      </div>
    </div>
  );
}

/** 3 dots, filled count = impact level. */
export function IntensityDots({ level, side }: { level: number; side: "ai" | "human" | "none" }) {
  const fill = side === "human" ? "#38966D" : "#E5B92F";
  const light = side === "human" ? "#DBECE5" : "#FAF2DA";
  return (
    <span className="flex shrink-0 items-center gap-1" aria-label={`impact ${level} of 3`}>
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn("size-2.5 rounded-full border")}
          style={{
            backgroundColor: i <= level ? fill : light,
            borderColor: i <= level ? fill : light,
          }}
        />
      ))}
    </span>
  );
}
