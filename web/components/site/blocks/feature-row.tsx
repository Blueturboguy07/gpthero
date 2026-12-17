import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ButtonLink } from "@/components/ui/button";

/** FeatureRow (shared): text column + media column; `reverse` puts the media on the left. */
export function FeatureRow({
  eyebrow,
  title,
  text,
  cta,
  media,
  reverse,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  text: ReactNode;
  cta?: { label: string; href: string };
  media: ReactNode;
  reverse?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-10 py-16 lg:grid-cols-2 lg:py-24", className)}>
      <div className={cn("max-w-[480px]", reverse && "lg:order-2")}>
        {eyebrow ? <p className="text-[14px] uppercase tracking-[1px] text-muted">{eyebrow}</p> : null}
        <h2 className="mt-2 text-title-xl text-ink md:text-[30px] md:leading-9">{title}</h2>
        <div className="mt-4 text-body-md text-muted md:text-body-lg">{text}</div>
        {cta ? (
          <ButtonLink href={cta.href} variant="dark" size="md" arrow className="mt-6">
            {cta.label}
          </ButtonLink>
        ) : null}
      </div>
      <div className={cn(reverse && "lg:order-1")}>{media}</div>
    </div>
  );
}
