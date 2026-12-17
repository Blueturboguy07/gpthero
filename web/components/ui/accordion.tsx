"use client";

import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";

export interface FaqItem {
  q: string;
  a: ReactNode;
}

/**
 * FAQ list (FAQBlock right side): mono counter, question, 28px round icon
 * button; several items may be open at once.
 */
export function Accordion({ items, className }: { items: FaqItem[]; className?: string }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (i: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  return (
    <ul className={cn("border-t border-gray-75", className)}>
      {items.map((it, i) => {
        const isOpen = open.has(i);
        const id = `faq-${i}`;
        return (
          <li key={i} className="border-b border-gray-75">
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={id}
              onClick={() => toggle(i)}
              className="group flex min-h-16 w-full items-center gap-4 py-4 text-left focus-ring"
            >
              <span className="w-9 shrink-0 font-mono text-[12px] leading-4 text-muted">{String(i + 1).padStart(2, "0")}</span>
              <span className="flex-1 text-[16px] font-medium leading-[22px] tracking-[0.1px] text-strong group-hover:text-ink">
                {it.q}
              </span>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink">
                {isOpen ? <X className="size-4" strokeWidth={1.75} /> : <Plus className="size-4" strokeWidth={1.75} />}
              </span>
            </button>
            <div
              id={id}
              role="region"
              className={cn(
                "grid transition-[grid-template-rows] duration-200 ease-out",
                isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div className="overflow-hidden">
                <div className="pb-6 pl-[52px] pr-12 text-body-lg text-muted md:max-w-[75%]">{it.a}</div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
