"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { TextLink } from "@/components/ui/text-link";

/* Illustration data: seeded dots (not benchmark data; /research has the real numbers). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function normal(r: () => number) {
  const u = Math.max(1e-9, r());
  const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const W = 700;
const H = 470;
const BASE = 400; // baseline of the curves
const CURVE_H = 270;
const SD = 0.075;
const MEAN = { human: 0.29, ai: 0.71 };

interface Dot {
  kind: "human" | "ai";
  score: number;
  sx: number;
  sy: number;
  h: number;
}

function makeDots(): Dot[] {
  const r = rng(7);
  const dots: Dot[] = [];
  for (const kind of ["human", "ai"] as const) {
    for (let i = 0; i < 42; i++) {
      const score = Math.min(0.97, Math.max(0.03, MEAN[kind] + normal(r) * SD));
      dots.push({ kind, score, sx: 0.08 + r() * 0.84, sy: 0.12 + r() * 0.76, h: r() });
    }
  }
  return dots;
}

const pdf = (x: number, m: number) => Math.exp(-((x - m) ** 2) / (2 * SD * SD));

function curvePath(m: number) {
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const x = i / 120;
    pts.push(`${(40 + x * (W - 80)).toFixed(1)},${(BASE - pdf(x, m) * CURVE_H).toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
}

const STEPS = [
  {
    title: "The raw data",
    body: [
      "Each dot is one piece of writing: an essay, an email, a product review. People wrote some of them; language models wrote the rest.",
      "Mixed together, nothing stands out. A detector has to find what separates the two groups below the surface.",
    ],
  },
  {
    title: "Similar styles group together",
    body: [
      "Score every text with the model and a pattern appears: texts with similar style get similar scores and pile up into two bell-shaped distributions.",
      "The two shapes still overlap in a thin band in the middle. That band is where detection gets hard.",
    ],
  },
  {
    title: "Draw the line",
    body: [
      "Everything left of the boundary counts as human, everything right as AI. Drag the line and watch the two kinds of error trade places.",
      "GPTHero places its line so that wrongly flagging a person stays rare, even if that means missing some AI text.",
    ],
  },
];

function Visual({ step, boundary, setBoundary, dots }: { step: number; boundary: number; setBoundary: (b: number) => void; dots: Dot[] }) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const toX = (s: number) => 40 + s * (W - 80);

  const pos = (d: Dot) => {
    if (step === 0) return { x: d.sx * W, y: 30 + d.sy * (H - 80) };
    const top = BASE - pdf(d.score, MEAN[d.kind]) * CURVE_H;
    return { x: toX(d.score), y: BASE - 10 - d.h * Math.max(0, BASE - 10 - top - 6) };
  };

  const setFromEvent = (e: React.PointerEvent) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((e.clientX - r.left) / r.width) * W;
    setBoundary(Math.min(0.85, Math.max(0.15, (x - 40) / (W - 80))));
  };

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      className={cn("h-auto w-full touch-none select-none", step === 2 && "cursor-ew-resize")}
      onPointerDown={(e) => {
        if (step !== 2) return;
        dragging.current = true;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        setFromEvent(e);
      }}
      onPointerMove={(e) => dragging.current && setFromEvent(e)}
      onPointerUp={() => (dragging.current = false)}
      role="img"
      aria-label={["Scattered writing samples", "Two score distributions", "Decision boundary between human and AI"][step]}
    >
      <defs>
        <pattern id="story-grid" width="36" height="36" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.3" fill="rgba(0,0,0,0.08)" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#story-grid)" />
      <g style={{ opacity: step ? 1 : 0, transition: "opacity 500ms ease" }}>
        <path d={`${curvePath(MEAN.human)} L${W - 40},${BASE} L40,${BASE} Z`} fill="#E9F3EF" opacity="0.8" />
        <path d={`${curvePath(MEAN.ai)} L${W - 40},${BASE} L40,${BASE} Z`} fill="#FCF7E8" opacity="0.8" />
        <path d={curvePath(MEAN.human)} fill="none" stroke="#38966D" strokeWidth="4" />
        <path d={curvePath(MEAN.ai)} fill="none" stroke="#E5B92F" strokeWidth="4" />
        <line x1="30" x2={W - 30} y1={BASE} y2={BASE} stroke="#DCDCDC" strokeWidth="2" />
        <text x={toX(MEAN.human)} y={BASE + 42} textAnchor="middle" fill="#38966D" fontSize="24" fontWeight="600">
          Human
        </text>
        <text x={toX(MEAN.ai)} y={BASE + 42} textAnchor="middle" fill="#E5B92F" fontSize="24" fontWeight="600">
          AI
        </text>
      </g>
      {dots.map((d, i) => {
        // Two decimals: the server and the browser can differ in the last digit of exp, log and cos.
        const p = pos(d);
        return (
          <circle
            key={i}
            r="9"
            fill={d.kind === "human" ? "#38966D" : "#E5B92F"}
            opacity="0.85"
            style={{ transform: `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px)`, transition: `transform 650ms cubic-bezier(.4,0,.2,1) ${(i % 12) * 12}ms` }}
          />
        );
      })}
      {step === 2 ? (
        <g>
          <line x1={toX(boundary)} x2={toX(boundary)} y1="40" y2={BASE} stroke="#3B3A3B" strokeWidth="3" />
          <g transform={`translate(${toX(boundary)}, 26)`}>
            <rect x="-30" y="-16" width="60" height="32" rx="16" fill="#fff" stroke="#DCDCDC" />
            <path d="M-12 -6 L-18 0 L-12 6 M12 -6 L18 0 L12 6" stroke="#3B3A3B" strokeWidth="2.5" fill="none" strokeLinecap="round" />
            <text x="-44" y="7" textAnchor="end" fill="#38966D" fontSize="20" fontWeight="600">
              Human ←
            </text>
            <text x="44" y="7" fill="#E5B92F" fontSize="20" fontWeight="600">
              → AI
            </text>
          </g>
        </g>
      ) : null}
    </svg>
  );
}

function SampleCards({ show }: { show: boolean }) {
  return (
    <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-500", show ? "opacity-100" : "opacity-0")} aria-hidden>
      <div className="absolute left-[18%] top-[30%] w-[130px] rounded-md sm:left-[32%] sm:top-[38%] sm:w-[150px] border border-line bg-white p-2.5 shadow-depth2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.5px] text-human-500">Human-written</p>
        <p className="mt-1 text-[11px] leading-4 text-muted">The bus was late again, so I read the whole menu twice...</p>
      </div>
      <div className="absolute right-[2%] top-[58%] w-[130px] rounded-md sm:left-[64%] sm:right-auto sm:top-[52%] sm:w-[150px] border border-line bg-white p-2.5 shadow-depth2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.5px] text-ai-500">AI-generated</p>
        <p className="mt-1 text-[11px] leading-4 text-muted">In an ever-evolving digital landscape, it is crucial to...</p>
      </div>
    </div>
  );
}

function Stats({ dots, boundary }: { dots: Dot[]; boundary: number }) {
  const humans = dots.filter((d) => d.kind === "human");
  const ais = dots.filter((d) => d.kind === "ai");
  const fp = humans.filter((d) => d.score >= boundary).length;
  const fn = ais.filter((d) => d.score < boundary).length;
  const acc = ((dots.length - fp - fn) / dots.length) * 100;
  const items = [
    { v: `${acc.toFixed(1)}%`, l: "Accuracy" },
    { v: String(fp), l: "Humans flagged as AI" },
    { v: String(fn), l: "AI missed" },
  ];
  return (
    <div className="mt-2">
      <div className="flex justify-center gap-12">
        {items.map((s) => (
          <div key={s.l} className="text-center">
            <p className="text-stat text-ink">{s.v}</p>
            <p className="text-[12px] text-muted">{s.l}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] text-muted">
        Illustration with sample dots, not test results. Measured numbers are on the{" "}
        <a href="/research" className="underline">Research page</a>.
      </p>
    </div>
  );
}

function StepText({ i, boundary, setBoundary }: { i: number; boundary?: number; setBoundary?: (b: number) => void }) {
  const s = STEPS[i];
  return (
    <div className="max-w-[380px]">
      <p className="text-[12px] font-semibold text-green-500">Step {i + 1}</p>
      <h3 className="mt-3 text-title-xl text-ink">{s.title}</h3>
      <p className="mt-4 text-[14px] leading-6 text-muted">{s.body[0]}</p>
      {i === 0 ? (
        <p className="mt-3 flex gap-4 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-human-500" /> Human-written
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-ai-500" /> AI-generated
          </span>
        </p>
      ) : null}
      <p className="mt-3 text-[14px] leading-6 text-muted">{s.body[1]}</p>
      {i === 2 && setBoundary && boundary !== undefined ? (
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            aria-label="Move the line left"
            onClick={() => setBoundary(Math.max(0.15, boundary - 0.03))}
            className="flex size-8 items-center justify-center rounded-full border border-line bg-white hover:bg-gray-50 focus-ring"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Move the line right"
            onClick={() => setBoundary(Math.min(0.85, boundary + 0.03))}
            className="flex size-8 items-center justify-center rounded-full border border-line bg-white hover:bg-gray-50 focus-ring"
          >
            <ChevronRight className="size-4" />
          </button>
          <span className="text-[12px] text-muted">or drag the line</span>
        </div>
      ) : null}
    </div>
  );
}

/** Home "How AI detection works" scroll story (sticky card, 3 steps). */
export function DetectionStory() {
  const dots = useMemo(() => makeDots(), []);
  const wrap = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [boundary, setBoundary] = useState(0.5);

  const onScroll = useCallback(() => {
    const el = wrap.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const sticky = el.firstElementChild as HTMLElement | null;
    const total = r.height - (sticky?.offsetHeight ?? 0);
    const p = total > 0 ? (72 - r.top) / total : 0;
    setProgress(Math.min(1, Math.max(0, p)));
  }, []);
  useEffect(() => {
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [onScroll]);

  const step = progress < 1 / 3 ? 0 : progress < 2 / 3 ? 1 : 2;

  return (
    <section className="container-page pb-16 pt-8 md:pb-20 md:pt-8" aria-labelledby="story-title">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <h2 id="story-title" className="text-headline text-ink md:text-display">
          How AI detection works
        </h2>
        <p className="max-w-[580px] text-body-lg text-muted md:text-body-xl">
          The ideas behind the GPTHero detector in three steps, from raw writing samples to the line that separates human from AI.
        </p>
      </div>

      {/* Desktop: sticky card driven by scroll */}
      <div ref={wrap} className="relative mt-8 hidden lg:block" style={{ height: "240vh" }}>
        <div className="sticky top-[72px]">
          <div className="w-full rounded-2xl bg-white p-10 shadow-depth2">
            <div className="flex gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-gray-75">
                  <div className="h-full bg-green-500" style={{ width: `${Math.min(1, Math.max(0, progress * 3 - i)) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-6 flex items-center gap-10">
              <div className="relative w-[60%]">
                <Visual step={step} boundary={boundary} setBoundary={setBoundary} dots={dots} />
                <SampleCards show={step === 0} />
                <div className={cn("transition-opacity duration-300", step === 2 ? "opacity-100" : "invisible opacity-0")}>
                  <Stats dots={dots} boundary={boundary} />
                </div>
              </div>
              <div className="flex-1" aria-live="polite">
                <StepText i={step} boundary={boundary} setBoundary={setBoundary} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile and tablet: three stacked cards */}
      <div className="mt-8 flex flex-col gap-4 lg:hidden">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-2xl bg-white p-5 shadow-depth2">
            <div className="relative">
              <Visual step={i} boundary={boundary} setBoundary={setBoundary} dots={dots} />
              <SampleCards show={i === 0} />
            </div>
            {i === 2 ? <Stats dots={dots} boundary={boundary} /> : null}
            <div className="mt-4">
              <StepText i={i} boundary={boundary} setBoundary={setBoundary} />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 flex justify-center">
        <TextLink href="/how-it-works">Learn more about AI detection</TextLink>
      </div>
    </section>
  );
}
