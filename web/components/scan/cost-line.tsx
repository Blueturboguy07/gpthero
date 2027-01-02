"use client";

import { useEffect, useMemo } from "react";
import { cn } from "@/lib/cn";
import { usePublik } from "@/components/publik/publik-provider";
import { readLeft } from "@/lib/publik/client";
import { costLine } from "@/lib/scan/humanizer-cost";
import { humanizerWords } from "@/lib/scan/humanizer-parts";

/** The line about the cost, before a rewrite of `text` starts (`on`). Null: a small share, the local version, or not known. */
export function useCostLine(text: string, on = true): string | null {
  const { hosted, state, left } = usePublik();
  const ask = on && hosted && state === "claimed";
  useEffect(() => {
    if (ask) void readLeft();
  }, [ask]);
  return useMemo(() => (ask ? costLine(humanizerWords(text), left) : null), [ask, text, left]);
}

export function CostLine({ children, className = "mt-2" }: { children: string | null; className?: string }) {
  return children ? (
    <p className={cn("text-[13px] leading-5 text-muted", className)} data-testid="humanize-cost">
      {children}
    </p>
  ) : null;
}
