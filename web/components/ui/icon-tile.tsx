import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** 38x38 icon tile: radius 8px, #F7F7F7 fill, #E9E9E9 border, blue 24px icon. */
export function IconTile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-[38px] shrink-0 items-center justify-center rounded-lg border border-gray-75 bg-gray-50 text-blue-400 [&_svg]:size-6",
        className,
      )}
    >
      {children}
    </span>
  );
}
