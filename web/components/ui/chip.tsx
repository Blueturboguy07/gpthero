import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";

export type ChipTone = "ai" | "human" | "mixed" | "neutral";

const tones: Record<ChipTone, string> = {
  ai: "bg-ai-75",
  human: "bg-green-75",
  mixed: "bg-mixed-75",
  neutral: "bg-gray-50 ring-1 ring-inset ring-gray-75",
};

/** Example chip: 28px, radius 8px, 14px text; hover opacity .8; blue focus ring. */
export function Chip({
  tone = "neutral",
  className,
  ...rest
}: { tone?: ChipTone } & ComponentPropsWithoutRef<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-7 items-center rounded-lg px-2 text-[14px] leading-5 text-ink transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:shadow-[0_0_0_1px_#fff,0_0_0_3px_#3b82f6] disabled:opacity-50",
        tones[tone],
        className,
      )}
      {...rest}
    />
  );
}
