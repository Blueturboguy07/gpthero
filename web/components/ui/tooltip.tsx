"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Hover and focus tooltip (dark bubble, 12px). */
export function Tooltip({
  content,
  children,
  side = "top",
  className,
  width = 260,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom";
  className?: string;
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span
      className={cn("relative inline-flex", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
    >
      <span aria-describedby={open ? id : undefined} className="inline-flex">
        {children}
      </span>
      {open ? (
        <span
          role="tooltip"
          id={id}
          style={{ width }}
          className={cn(
            "pointer-events-none absolute left-1/2 z-[120] -translate-x-1/2 rounded-lg bg-gray-700 px-3 py-2 text-left text-[12px] font-normal leading-[18px] tracking-[0.2px] text-gray-50 shadow-depth3 animate-overlay-in",
            side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
