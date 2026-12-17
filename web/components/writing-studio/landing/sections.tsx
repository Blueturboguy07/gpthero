"use client";

import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { ButtonLink } from "@/components/ui/button";

export interface ProcessStep {
  word: string;
  title: string;
  text: string;
  cta: { label: string; href: string };
  /** circle fill, ring and word colors */
  tone: { bg: string; ring: string; text: string };
}

/** Three big circles with text, on alternating sides, joined by dashed curves. */
export function ProcessCircles({ steps }: { steps: ProcessStep[] }) {
  return (
    <ol className="mx-auto mt-12 flex max-w-[860px] flex-col gap-12 md:gap-6">
      {steps.map((s, i) => {
        const right = i % 2 === 1;
        return (
          <li key={s.word} className="relative grid grid-cols-1 items-center gap-6 md:grid-cols-[1fr_1.4fr] md:gap-14">
            <div className={cn("relative flex justify-center", right && "md:order-2")}>
              {i > 0 ? (
                <svg
                  className={cn("absolute -top-12 hidden h-12 w-24 text-gray-300 md:block", right ? "left-1/2" : "right-1/2")}
                  viewBox="0 0 96 48"
                  fill="none"
                  aria-hidden
                >
                  <path d={right ? "M0 46 C 40 40, 70 30, 90 2" : "M96 46 C 56 40, 26 30, 6 2"} stroke="currentColor" strokeDasharray="4 4" />
                </svg>
              ) : null}
              <span
                className="flex size-[150px] items-center justify-center rounded-full border text-[26px] font-semibold md:size-[180px]"
                style={{ background: s.tone.bg, borderColor: s.tone.ring, color: s.tone.text }}
              >
                {s.word}
              </span>
            </div>
            <div className={cn(right && "md:order-1")}>
              <h3 className="text-[24px] font-medium leading-8 tracking-[-0.4px] text-ink">{s.title}</h3>
              <p className="mt-3 max-w-[460px] text-body-md text-muted">{s.text}</p>
              <ButtonLink href={s.cta.href} variant="small-outline" className="mt-4">
                {s.cta.label}
              </ButtonLink>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export interface UseCase {
  icon: ReactNode;
  who: string;
  role: string;
  text: string;
}

/** Card carousel: the middle card is larger; arrows and dots move it. */
export function UseCaseCarousel({ title, items }: { title: string; items: UseCase[] }) {
  const [i, setI] = useState(0);
  const n = items.length;
  const at = (k: number) => items[(k + n) % n];
  const card = (u: UseCase, main: boolean, extra?: string) => (
    <div
      className={cn(
        "flex flex-col items-center rounded-2xl border border-line bg-white px-6 text-center",
        main ? "z-10 w-full max-w-[300px] py-8 shadow-depth3" : "w-[260px] py-7 opacity-60 max-lg:hidden",
        extra,
      )}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-sand-dark text-ink [&_svg]:size-5">{u.icon}</span>
      <p className={cn("mt-3 font-medium text-ink", main ? "text-[14px]" : "text-[13px]")}>{u.who}</p>
      <p className="mt-1 text-[12px] leading-4 text-muted">{u.role}</p>
      <p className={cn("mt-4 text-left text-ink", main ? "text-[14px] leading-6" : "text-[13px] leading-5 text-muted")}>{u.text}</p>
    </div>
  );
  return (
    <section className="container-page py-14 md:py-16">
      <h2 className="text-center text-[24px] font-normal leading-8 text-ink md:text-[28px]">{title}</h2>
      <div className="mt-10 flex items-center justify-center gap-4">
        <button type="button" aria-label="Previous" onClick={() => setI((x) => (x - 1 + n) % n)} className="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-sand-dark focus-ring">
          <ArrowLeft className="size-5" />
        </button>
        <div className="flex items-center gap-3">
          {card(at(i - 1), false)}
          {card(at(i), true)}
          {card(at(i + 1), false)}
        </div>
        <button type="button" aria-label="Next" onClick={() => setI((x) => (x + 1) % n)} className="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-sand-dark focus-ring">
          <ArrowRight className="size-5" />
        </button>
      </div>
      <div className="mt-6 flex justify-center gap-3" role="tablist" aria-label="Choose a card">
        {items.map((u, k) => (
          <button
            key={u.who}
            type="button"
            role="tab"
            aria-selected={k === i}
            aria-label={u.who}
            onClick={() => setI(k)}
            className={cn("size-1.5 rounded-full", k === i ? "bg-ink" : "bg-gray-200")}
          />
        ))}
      </div>
    </section>
  );
}
