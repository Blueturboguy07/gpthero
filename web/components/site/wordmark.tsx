import Link from "next/link";
import { cn } from "@/lib/cn";

/** GPTHero mark: a dark tile with a test strip, half green. Own design. */
export function GPTHeroMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect x="1" y="1" width="22" height="22" rx="6.5" fill="#3B3A3B" />
      <rect x="8.5" y="4.5" width="7" height="15" rx="2" fill="#FFFFFF" />
      <path d="M8.5 12h7v5.5a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V12Z" fill="#7AB59A" />
    </svg>
  );
}

/** Wordmark: mark + "GPTHero". `size` = rendered height of the text line. */
export function Wordmark({
  className,
  href = "/",
  size = "md",
}: {
  className?: string;
  href?: string | null;
  size?: "sm" | "md";
}) {
  const inner = (
    <span className={cn("inline-flex items-center gap-2 text-ink", className)}>
      <GPTHeroMark className={size === "sm" ? "size-5" : "size-[26px]"} />
      <span className={cn("font-semibold tracking-[-0.6px]", size === "sm" ? "text-[17px] leading-5" : "text-[22px] leading-7")}>
        GPTHero
      </span>
    </span>
  );
  if (href === null) return inner;
  return (
    <Link href={href} aria-label="GPTHero home" className="inline-flex rounded-md focus-ring">
      {inner}
    </Link>
  );
}
