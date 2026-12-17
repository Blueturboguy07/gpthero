"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { Tooltip } from "@/components/ui/tooltip";

export interface RadioChipItem<T extends string> {
  value: T;
  label: string;
  tooltip?: string;
}

export interface RadioChipsHandle {
  /** Focus the selected chip, or the first one. */
  focus: () => void;
}

interface RadioChipsProps<T extends string> {
  items: RadioChipItem<T>[];
  value: T | null;
  onPick: (value: T) => void;
  /** id of the element with the question */
  labelledBy: string;
  onEscape?: () => void;
  className?: string;
  /** Below 640px each chip fills its grid cell and is 44px high. */
  stretch?: boolean;
}

/**
 * Neutral gray answer chips as a radio group (feedback row, follow-ups, reason list).
 * Keyboard: one tab stop (roving tabindex); arrow keys move; Space or Enter picks; Home and End; Tab leaves.
 * The selected chip shows a check icon and bold text, never a verdict color. Nothing is pre-selected.
 */
function RadioChipsInner<T extends string>(
  { items, value, onPick, labelledBy, onEscape, className, stretch }: RadioChipsProps<T>,
  ref: React.ForwardedRef<RadioChipsHandle>,
) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = items.findIndex((i) => i.value === value);
  const [focusIdx, setFocusIdx] = useState(Math.max(0, selected));
  const tabIdx = focusIdx < items.length ? focusIdx : 0;

  useImperativeHandle(ref, () => ({
    focus: () => refs.current[selected >= 0 ? selected : 0]?.focus(),
  }));

  const move = (to: number) => {
    const n = items.length;
    const i = ((to % n) + n) % n;
    setFocusIdx(i);
    refs.current[i]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = refs.current.findIndex((r) => r === document.activeElement);
    if (e.key === "Escape" && onEscape) {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
      return;
    }
    if (i < 0) return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") move(i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(i - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(items.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} onKeyDown={onKeyDown} className={className}>
      {items.map((it, i) => {
        const on = it.value === value;
        const chip = (
          <button
            key={it.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === tabIdx ? 0 : -1}
            onFocus={() => setFocusIdx(i)}
            onClick={() => {
              setFocusIdx(i);
              onPick(it.value);
            }}
            data-value={it.value}
            className={cn(
              "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg bg-gray-50 px-2.5 py-1 text-left text-[13px] leading-5 text-ink ring-1 ring-inset ring-gray-75 transition-colors hover:bg-gray-75/60 focus-visible:outline-none focus-visible:shadow-[0_0_0_1px_#fff,0_0_0_3px_#3b82f6]",
              on && "font-semibold ring-gray-300",
              stretch && "max-sm:min-h-11 max-sm:w-full max-sm:text-center",
            )}
          >
            {on ? <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden /> : null}
            {it.label}
          </button>
        );
        return it.tooltip ? (
          <Tooltip key={it.value} content={it.tooltip} width={220} className={stretch ? "max-sm:w-full max-sm:[&>span]:w-full" : undefined}>
            {chip}
          </Tooltip>
        ) : (
          chip
        );
      })}
    </div>
  );
}

export const RadioChips = forwardRef(RadioChipsInner) as <T extends string>(
  props: RadioChipsProps<T> & { ref?: React.Ref<RadioChipsHandle> },
) => ReturnType<typeof RadioChipsInner>;
