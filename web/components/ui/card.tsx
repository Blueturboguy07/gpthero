import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";

/** White card, radius 16px, 1px border, depth2 shadow (ui-spec.md (c)). */
export function Card({ className, ...rest }: ComponentPropsWithoutRef<"div">) {
  return <div className={cn("rounded-2xl border border-line bg-white shadow-depth2", className)} {...rest} />;
}

/** Feature card: media area on the dotted canvas, then a footer with title and one line. */
export function FeatureCard({
  media,
  title,
  text,
  className,
  mediaClassName,
}: {
  media: ReactNode;
  title: ReactNode;
  text: ReactNode;
  className?: string;
  mediaClassName?: string;
}) {
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl border border-line bg-white", className)}>
      <div className={cn("dot-grid relative h-[220px] overflow-hidden", mediaClassName)}>{media}</div>
      <div className="border-t border-line p-5">
        <h3 className="text-title-md text-ink">{title}</h3>
        <p className="mt-1 text-body-md text-muted">{text}</p>
      </div>
    </div>
  );
}
