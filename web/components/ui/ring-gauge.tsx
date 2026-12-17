"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Ring gauge: 88px, 6px stroke, track #E9E9E9, arc in the class color,
 * label inside. The arc draws from 0 to the value (score-draw animation).
 */
export function RingGauge({
  value,
  color,
  size = 88,
  stroke = 6,
  track = "#E9E9E9",
  children,
  className,
  segments,
}: {
  /** 0..1 */
  value: number;
  color: string;
  size?: number;
  stroke?: number;
  track?: string;
  children?: ReactNode;
  className?: string;
  /** optional multi-color ring: list of {value, color} that sum to <= 1 */
  segments?: { value: number; color: string }[];
}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(1));
    return () => cancelAnimationFrame(t);
  }, []);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const segs = segments ?? [{ value: Math.max(0, Math.min(1, value)), color }];
  const lens = segs.map((s) => c * Math.max(0, Math.min(1, s.value)) * shown);
  const starts = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {segs.map((s, i) => {
          const len = lens[i];
          const offset = starts[i];
          return (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={stroke}
              strokeDasharray={`${len} ${c}`}
              strokeDashoffset={-offset}
              style={{ transition: "stroke-dasharray 1.2s ease-out, stroke-dashoffset 1.2s ease-out" }}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-center">{children}</div>
    </div>
  );
}
