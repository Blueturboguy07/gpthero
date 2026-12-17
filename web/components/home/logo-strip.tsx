"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

// Open-source projects that GPTHero is built on, set as plain grey wordmarks
// (no third-party logos). Each slot swaps to its second name every few seconds.
const SLOTS: [string, string][] = [
  ["Vanguard", "ModernBERT"],
  ["FastAPI", "PyTorch"],
  ["Next.js", "React"],
  ["Ollama", "Qwen 2.5"],
  ["Tailwind", "Lucide"],
  ["pypdf", "python-docx"],
];

function Mark({ name }: { name: string }) {
  return <span className="whitespace-nowrap text-[22px] font-semibold tracking-[-0.6px] text-gray-300">{name}</span>;
}

/** LogoStrip: label + 6 swapping grey wordmarks (logo-swap animation). */
export function LogoStrip({ label = "Built on open work" }: { label?: string }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1300);
    return () => clearInterval(t);
  }, []);
  return (
    <section className="container-page py-10" aria-label={label}>
      <p className="text-center text-label-sm uppercase text-ink">{label}</p>
      <div className="mx-auto mt-8 grid max-w-[1180px] grid-cols-2 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
        {SLOTS.map((pair, i) => {
          // slot i flips every 6 ticks, staggered by its index
          const showSecond = Math.floor((tick + i) / 6) % 2 === 1;
          return (
            <div key={i} className="relative flex h-10 items-center justify-center overflow-hidden">
              {pair.map((name, k) => {
                const visible = (k === 1) === showSecond;
                return (
                  <span
                    key={name}
                    aria-hidden={!visible}
                    className={cn(
                      "absolute transition-all",
                      visible
                        ? "translate-y-0 opacity-100 duration-[400ms] ease-[cubic-bezier(.22,1,.36,1)]"
                        : k === 1
                          ? "translate-y-1.5 opacity-0 duration-200 ease-out"
                          : "-translate-y-1.5 opacity-0 duration-200 ease-out",
                    )}
                  >
                    <Mark name={name} />
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
