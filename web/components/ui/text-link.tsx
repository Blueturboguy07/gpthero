import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";

/** Text link with a trailing arrow; the arrow moves 2px right on hover. */
export function TextLink({
  href,
  children,
  className,
  tone = "ink",
  external,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  tone?: "ink" | "green" | "blue";
  external?: boolean;
}) {
  const toneClass = tone === "green" ? "text-green-500" : tone === "blue" ? "text-blue-500" : "text-ink";
  const cls = cn(
    "group inline-flex items-center gap-1 text-label-md hover:underline underline-offset-2 focus-ring rounded-sm",
    toneClass,
    className,
  );
  const inner = (
    <>
      {children}
      <ArrowRight className="ml-1 size-[18px] transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={1.75} aria-hidden />
    </>
  );
  return external ? (
    <a href={href} className={cls} target="_blank" rel="noreferrer">
      {inner}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  );
}
