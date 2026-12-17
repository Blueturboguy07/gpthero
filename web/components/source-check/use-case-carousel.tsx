"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, BookMarked, GraduationCap, Newspaper } from "lucide-react";
import { cn } from "@/lib/cn";

// Use cases in the layout of a testimonial carousel. These are statements about the product
// for each audience, not quotes from real people.
const ITEMS = [
  {
    who: "Writing teachers",
    ctx: "Grading research essays",
    text: "Open the reference list of each essay and see at once which entries exist, which ones were changed, and which ones no index knows. Talk with the student about the three that need it, not all thirty.",
    icon: GraduationCap,
  },
  {
    who: "Graduate researchers",
    ctx: "Writing a literature review",
    text: "Check a draft that a writing assistant helped with before you send it to your advisor. GPTHero marks the citations that do not match a real paper and suggests published work for the claims that have no source.",
    icon: BookMarked,
  },
  {
    who: "Editors and fact checkers",
    ctx: "Reviewing submitted articles",
    text: "Look up every DOI and title in a submitted piece, see each field that differs from the published record, and copy a correct citation in the house style.",
    icon: Newspaper,
  },
];

export function UseCaseCarousel() {
  const [center, setCenter] = useState(0);
  const n = ITEMS.length;
  const at = (k: number) => ITEMS[(k + n) % n];
  const go = (d: number) => setCenter((c) => (c + d + n) % n);

  return (
    <section className="bg-white/60" aria-roledescription="carousel" aria-label="Who uses the hallucination detector">
      <div className="container-page py-16 md:py-[90px]">
        <h2 className="text-center text-[24px] font-medium leading-7 text-ink md:text-[26px]">Made for careful readers.</h2>
        <div className="relative mx-auto mt-10 max-w-[1150px] md:mt-12">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous use case"
            className="absolute left-0 top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-ink hover:bg-white focus-ring md:-left-2"
          >
            <ArrowLeft className="size-6" strokeWidth={1.6} />
          </button>
          <div className="grid grid-cols-1 items-center gap-5 px-12 md:grid-cols-[1fr_1.1fr_1fr] md:px-10">
            {[-1, 0, 1].map((d) => {
              const it = at(center + d);
              const main = d === 0;
              return (
                <figure
                  key={`${it.who}-${d}`}
                  aria-hidden={!main}
                  className={cn(
                    "flex flex-col items-center rounded-xl border border-hairline bg-white text-center transition-all duration-300",
                    main ? "px-8 py-12 shadow-depth2 md:min-h-[424px]" : "hidden px-10 py-11 md:flex md:min-h-[296px]",
                  )}
                >
                  <span
                    className={cn(
                      "flex items-center justify-center rounded-full bg-sand-dark text-ink",
                      main ? "size-14" : "size-[50px] opacity-70",
                    )}
                  >
                    <it.icon className={main ? "size-6" : "size-5"} strokeWidth={1.5} aria-hidden />
                  </span>
                  <figcaption className={cn("mt-5", !main && "opacity-60")}>
                    <span className="block text-[14px] font-medium text-ink">{it.who}</span>
                    <span className="mt-1.5 block text-[12px] text-ink">{it.ctx}</span>
                  </figcaption>
                  <p
                    className={cn(
                      "mt-6 text-left",
                      main ? "text-[14px] leading-6 text-ink" : "line-clamp-4 text-[12px] leading-[22px] text-muted",
                    )}
                  >
                    {it.text}
                  </p>
                </figure>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next use case"
            className="absolute right-0 top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-ink hover:bg-white focus-ring md:-right-2"
          >
            <ArrowRight className="size-6" strokeWidth={1.6} />
          </button>
        </div>
        <div className="mt-9 flex justify-center gap-5">
          {ITEMS.map((it, i) => (
            <button
              key={it.who}
              type="button"
              onClick={() => setCenter(i)}
              aria-label={`Show use case ${i + 1}: ${it.who}`}
              aria-current={i === center}
              className={cn("size-2 rounded-full transition-colors focus-ring", i === center ? "bg-ink" : "bg-gray-200 hover:bg-gray-300")}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
