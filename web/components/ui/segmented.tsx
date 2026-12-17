"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface SegmentItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

/**
 * Segmented control.
 * variant "track": sand track, white active thumb with depth1 (result panel).
 * variant "toggle": white track with 1px border.
 */
export function Segmented({
  items,
  value,
  onChange,
  variant = "track",
  className,
  ariaLabel,
}: {
  items: SegmentItem[];
  value: string;
  onChange: (key: string) => void;
  variant?: "track" | "toggle";
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "flex items-center gap-1 p-1",
        variant === "track" ? "h-11 rounded-full bg-sand" : "rounded-lg border border-line bg-white shadow-depth1",
        className,
      )}
    >
      {items.map((it) => {
        const active = it.key === value;
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(it.key)}
            className={cn(
              "flex h-full flex-1 items-center justify-center gap-2 whitespace-nowrap px-3 text-[13px] max-sm:gap-1.5 max-sm:px-2 leading-5 transition-[background-color,color,box-shadow] focus-ring",
              variant === "track" ? "rounded-full" : "h-[38px] rounded-md px-[18px] text-[14px]",
              active
                ? variant === "track"
                  ? "bg-white font-medium text-ink shadow-depth1"
                  : "bg-sand font-semibold text-ink"
                : "font-medium text-muted hover:text-ink",
            )}
          >
            {it.icon ? <span className={cn("flex [&_svg]:size-4", variant === "track" && "max-sm:hidden")}>{it.icon}</span> : null}
            {it.label}
            {it.badge}
          </button>
        );
      })}
    </div>
  );
}
