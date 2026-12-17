"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface TabItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  /** small green dot after the label (unseen result) */
  dot?: boolean;
  disabled?: boolean;
}

/**
 * Card tab bar (scanner, result panel, pro-suite frame).
 * Active tab: white, label weight 600. Inactive: sand, 1px left and bottom border.
 */
export function Tabs({
  items,
  value,
  onChange,
  size = "md",
  className,
  ariaLabel,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("flex w-full items-stretch bg-sand", size === "md" ? "h-11" : "h-[43px]", className)}>
      {items.map((t, i) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={active}
            disabled={t.disabled}
            onClick={() => onChange(t.key)}
            className={cn(
              "relative flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1.5 transition-colors focus-ring",
              size === "md" ? "text-[14px] leading-5" : "text-label-sm",
              active ? "bg-white font-semibold text-ink" : "border-b border-line font-normal text-ink hover:bg-white/60",
              !active && i > 0 && "border-l border-line",
              active && i > 0 && "border-l border-line",
              "disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            {t.icon ? <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">{t.icon}</span> : null}
            <span className="truncate">{t.label}</span>
            {t.dot ? <span className="size-1.5 shrink-0 rounded-full bg-human-500" aria-label="new result" /> : null}
          </button>
        );
      })}
    </div>
  );
}
