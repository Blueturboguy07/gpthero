import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Badges: 11px/12px 500. Variants from ui-spec.md (d). */
export function Badge({
  children,
  variant = "yellow",
  className,
}: {
  children: ReactNode;
  variant?: "yellow" | "green" | "white" | "purple" | "blue" | "gray" | "red";
  className?: string;
}) {
  const v = {
    yellow: "bg-ai-100 text-ai-700",
    green: "bg-green-500 text-white uppercase",
    white: "bg-white text-ink ring-1 ring-inset ring-hairline",
    purple: "bg-mixed-100 text-mixed-500",
    blue: "bg-blue-100 text-blue-500",
    gray: "bg-gray-75 text-ink",
    red: "bg-red-100 text-red-500",
  }[variant];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-label-xs", v, className)}>{children}</span>
  );
}
