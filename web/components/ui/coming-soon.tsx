import type { ReactNode } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Neutral "coming soon" panel. Use it only for a feature that GPTHero does not
 * have yet (rule: never leave an unmarked placeholder).
 */
export function ComingSoon({
  title,
  children,
  className,
  compact,
}: {
  title: ReactNode;
  children?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-sand/60 text-center",
        compact ? "gap-1 px-4 py-6" : "gap-2 px-6 py-12",
        className,
      )}
      data-placeholder="coming-soon"
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-white text-muted shadow-depth0">
        <Clock className="size-4" />
      </span>
      <p className="text-label-md text-ink">{title}</p>
      {children ? <div className="max-w-[420px] text-body-sm text-muted">{children}</div> : null}
      <span className="mt-1 rounded-full bg-white px-2 py-0.5 text-label-xs uppercase tracking-[0.6px] text-muted ring-1 ring-inset ring-hairline">
        Coming soon
      </span>
    </div>
  );
}
