"use client";

// Scroll story for /how-it-works: a canvas dot cloud of 2,000 real Vanguard scores.
// Data: lib/site-interactive/vanguard-sample.json (sample of ai-detector-eval/scores/vanguard.jsonl).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scaleLinear } from "d3";
import data from "@/lib/site-interactive/vanguard-sample.json";
import { cn } from "@/lib/cn";

const LG = (s: number) => Math.max(-6, Math.min(6, Math.log(Math.max(s, 1e-6) / Math.max(1 - s, 1e-6))));
const sig = (l: number) => 1 / (1 + Math.exp(-l));
const PTS = (data.points as [number, number][]).map(([s, a]) => [LG(s), a] as [number, number]); // [logit of score, isAi]
const ROC = data.roc as [number, number, number][]; // [logit threshold, fpr, tpr] over all texts
const HUMAN = "#38966d";
const AI = "#e5b92f";
const BINS = 36;

const STEPS = [
  { key: "data", label: "Data" },
  { key: "sample", label: "One sample" },
  { key: "curves", label: "Two curves" },
  { key: "line", label: "The line" },
  { key: "recap", label: "Put together" },
] as const;

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function rates(t: number) {
  const i = Math.min(ROC.length - 1, Math.max(0, Math.round((t + 6) * 10)));
  const [, fpr, tpr] = ROC[i];
  const accuracy = (data.totalHuman * (1 - fpr) + data.totalAi * tpr) / (data.totalHuman + data.totalAi);
  return { fpr, tpr, accuracy };
}

function pct(x: number, d = 1) {
  return (x * 100).toFixed(d) + "%";
}

export function DotStory() {
  const [step, setStep] = useState(0);
  const [threshold, setThreshold] = useState(0);
  const stepRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    stepRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const r = rates(threshold);

  return (
    <section className="relative mx-auto max-w-[1376px] px-4 lg:px-8">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
        <div className="sticky top-14 z-10 h-[46vh] bg-[#030712] lg:h-[calc(100vh-3.5rem)]">
          <DotCanvas step={step} threshold={threshold} onThreshold={setThreshold} />
          <ol className="pointer-events-none absolute left-0 top-1/2 hidden -translate-y-1/2 flex-col gap-3 lg:flex" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s.key} className={cn("flex items-center gap-2 text-[13px] transition-colors", i === step ? "text-white" : "text-gray-400")}>
                <span className={cn("size-2.5 rounded-full", i === step ? "bg-indigo-400" : "bg-gray-600")} />
                {s.label}
              </li>
            ))}
          </ol>
          {step === 1 && <SampleCard />}
        </div>
        <div>
          {STEPS.map((s, i) => (
            <article
              key={s.key}
              data-step={i}
              ref={(el) => {
                stepRefs.current[i] = el;
              }}
              className="flex min-h-[70vh] flex-col justify-center py-10 lg:min-h-screen"
            >
              <StepText i={i} threshold={threshold} setThreshold={setThreshold} r={r} />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function StepText({
  i,
  threshold,
  setThreshold,
  r,
}: {
  i: number;
  threshold: number;
  setThreshold: (t: number) => void;
  r: ReturnType<typeof rates>;
}) {
  const h = "mt-2 text-[30px] font-bold leading-9 text-white";
  const p = "mt-4 text-[15px] leading-6 text-gray-400";
  const eyebrow = (
    <p className="text-xs font-medium uppercase tracking-wider text-indigo-300">Step {i + 1}</p>
  );
  if (i === 0)
    return (
      <>
        {eyebrow}
        <h2 className={h}>Start with a pile of texts</h2>
        <p className={p}>
          Every dot is one text. We took <b className="text-gray-200">{data.totalHuman.toLocaleString()} human</b> texts and{" "}
          <b className="text-gray-200">{data.totalAi.toLocaleString()} AI</b> texts from 20 language models, and ran each through the Vanguard detector.
        </p>
        <p className={p}>The picture shows a random sample of 2,000 of them. Right now they look the same. The detector has to tell them apart.</p>
      </>
    );
  if (i === 1)
    return (
      <>
        {eyebrow}
        <h2 className={h}>One text becomes one number</h2>
        <p className={p}>
          The detector reads a text as <b className="text-gray-200">tokens</b>, small pieces of words. For each token it looks at how predictable the word was given the words before it.
        </p>
        <p className={p}>
          AI text tends to pick the likely next word. Human text surprises more. A trained model turns these patterns into one score between 0 and 1. A higher score means the text looks more like AI.
        </p>
      </>
    );
  if (i === 2)
    return (
      <>
        {eyebrow}
        <h2 className={h}>Scores form two groups</h2>
        <p className={p}>
          Now each dot sits at its real score. <span className="text-human-500">Green</span> dots are human texts. <span className="text-ai-500">Yellow</span> dots are AI texts.
        </p>
        <p className={p}>
          Most human texts land near 0 and most AI texts land near 1. The two groups overlap in the middle and at the edges. This overlap is why no detector is perfect.
        </p>
      </>
    );
  if (i === 3)
    return (
      <>
        {eyebrow}
        <h2 className={h}>Draw a line, accept the trade</h2>
        <p className={p}>
          A detector needs a decision point. Texts above the line count as AI. Texts below count as human. Drag the line in the picture, or use the slider.
        </p>
        <div className="mt-5 rounded-xl border border-gray-700 bg-gray-900/60 p-4">
          <label className="flex items-center justify-between text-[13px] text-gray-300" htmlFor="thr">
            Threshold <span className="font-mono text-white">{sig(threshold).toFixed(4)}</span>
          </label>
          <input
            id="thr"
            type="range"
            min={-6}
            max={6}
            step={0.1}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="mt-2 w-full accent-indigo-400"
          />
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-red-500/10 p-3 ring-1 ring-red-500/40">
              <div className="font-mono text-2xl font-semibold text-red-300" data-testid="fpr">{pct(r.fpr)}</div>
              <div className="mt-1 text-xs text-gray-400">of human texts wrongly flagged as AI (false positives)</div>
            </div>
            <div className="rounded-lg bg-emerald-500/10 p-3 ring-1 ring-emerald-500/40">
              <div className="font-mono text-2xl font-semibold text-emerald-300" data-testid="tpr">{pct(r.tpr)}</div>
              <div className="mt-1 text-xs text-gray-400">of AI texts caught (detection rate)</div>
            </div>
          </div>
          <p className="mt-3 text-xs text-gray-500">Rates use all {(data.totalHuman + data.totalAi).toLocaleString()} scored texts, not only the dots shown.</p>
        </div>
      </>
    );
  return (
    <>
      {eyebrow}
      <h2 className={h}>Putting it together</h2>
      <p className={p}>
        A low line catches almost all AI text but flags many humans. A high line protects humans but lets AI text pass. GPTHero shows a probability and a confidence level instead of a hard yes or no, so you can judge the result.
      </p>
      <div className="mt-5 rounded-xl border border-gray-700 bg-gray-900/60 p-4">
        <div className="text-xs text-gray-400">Accuracy at threshold {sig(threshold).toFixed(4)}</div>
        <div className="font-mono text-4xl font-semibold text-white">{pct(r.accuracy)}</div>
        <div className="mt-2 flex gap-4 text-xs text-gray-400">
          <span>False positives {pct(r.fpr)}</span>
          <span>Detection {pct(r.tpr)}</span>
        </div>
        <button className="mt-3 text-xs text-indigo-300 underline" onClick={() => setThreshold(0)}>Reset to 0.5000</button>
      </div>
      <a href="#quiz" className="mt-6 inline-flex h-11 w-fit items-center rounded-full bg-blue-500 px-6 text-sm font-medium text-white hover:bg-blue-400">
        Take the quiz
      </a>
    </>
  );
}

function SampleCard() {
  const tokens = ["The", " committee", " will", " review", " the", " proposal", " next", " week", "."];
  const surprise = [0.2, 0.7, 0.35, 0.5, 0.15, 0.6, 0.45, 0.4, 0.1];
  return (
    <div className="absolute inset-x-4 top-[18%] mx-auto max-w-[520px] rounded-xl border border-gray-700 bg-gray-900/95 p-5 shadow-2xl lg:left-24 lg:right-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-gray-500">Illustration: one text, split into tokens</div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {tokens.map((t, i) => (
          <span key={i} className="rounded bg-gray-800 px-1.5 py-1 font-mono text-[13px] text-gray-100" style={{ boxShadow: `inset 0 -3px 0 rgba(129,140,248,${surprise[i]})` }}>
            {t.replace(" ", "·")}
          </span>
        ))}
      </div>
      <div className="mt-3 text-xs text-gray-400">The bar under each token shows how surprising the word was. Features like these feed the classifier.</div>
      <div className="mt-3 flex items-center gap-2 text-sm text-gray-200">
        <span>9 tokens</span><span className="text-gray-600">→</span><span>features</span><span className="text-gray-600">→</span>
        <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-indigo-200">score</span>
      </div>
    </div>
  );
}

function DotCanvas({ step, threshold, onThreshold }: { step: number; threshold: number; onThreshold: (t: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 600, h: 500 });
  const cur = useRef<Float32Array>(new Float32Array(PTS.length * 3)); // x, y, alpha
  const anim = useRef({ from: new Float32Array(PTS.length * 3), to: new Float32Array(PTS.length * 3), t0: 0, raf: 0 });
  const live = useRef({ step, threshold, size });
  useEffect(() => {
    live.current = { step, threshold, size };
  });

  const pad = useMemo(() => ({ l: size.w < 500 ? 12 : 130, r: 24, t: 24, b: 44 }), [size.w]);
  const xs = useMemo(() => scaleLinear().domain([-6, 6]).range([pad.l, size.w - pad.r]), [pad, size.w]);

  // bin heights (relative to the tallest bin)
  const binFrac = useMemo(() => {
    const c = [new Array(BINS).fill(0), new Array(BINS).fill(0)];
    for (const [s, a] of PTS) c[a][Math.min(BINS - 1, Math.floor(((s + 6) / 12) * BINS))]++;
    const mx = Math.max(...c[0], ...c[1]);
    return c.map((arr) => arr.map((v) => Math.sqrt(v / mx)));
  }, []);

  const targets = useCallback(
    (st: number) => {
      const out = new Float32Array(PTS.length * 3);
      const { w, h } = size;
      const base = h - pad.b;
      const plotH = h - pad.b - pad.t;
      PTS.forEach(([s, a], i) => {
        let x: number, y: number, al: number;
        if (st === 0) {
          x = pad.l + hash(i + 1) * (w - pad.l - pad.r);
          y = pad.t + hash(i + 9000) * plotH;
          al = 0.75;
        } else if (st === 1) {
          x = pad.l + hash(i + 1) * (w - pad.l - pad.r);
          y = pad.t + hash(i + 9000) * plotH;
          al = i === 0 ? 1 : 0.18;
        } else {
          const jit = Math.abs(s) >= 5.99 ? (hash(i + 77) - 0.5) * (12 / BINS) * (s > 0 ? -1 : 1) - (s > 0 ? 0.2 : -0.2) : 0;
          x = xs(s + jit);
          const b = Math.min(BINS - 1, Math.floor(((s + 6) / 12) * BINS));
          y = base - hash(i + 5) * (binFrac[a][b] * plotH * 0.95 + 3) - 3;
          al = 0.85;
        }
        out[i * 3] = x;
        out[i * 3 + 1] = y;
        out[i * 3 + 2] = al;
      });
      return out;
    },
    [size, pad, xs, binFrac],
  );

  const draw = useCallback(() => {
    const c = cv.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const { step: st, threshold: t, size: sz } = live.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sz.w, sz.h);
    const base = sz.h - pad.b;
    if (st >= 2) {
      ctx.strokeStyle = "#374151";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.l, base);
      ctx.lineTo(sz.w - pad.r, base);
      ctx.stroke();
      ctx.fillStyle = "#9ca3af";
      ctx.font = "11px Inter, sans-serif";
      ctx.textAlign = "center";
      for (const v of [-6, -3, 0, 3, 6]) ctx.fillText(sig(v).toFixed(3), xs(v), base + 16);
      ctx.fillText("Detector score (stretched scale, higher = more AI-like)", (pad.l + sz.w - pad.r) / 2, base + 34);
      ctx.textAlign = "left";
      ctx.fillStyle = HUMAN;
      ctx.fillText("Human", pad.l + 4, pad.t + 12);
      ctx.fillStyle = AI;
      ctx.textAlign = "right";
      ctx.fillText("AI", sz.w - pad.r - 4, pad.t + 12);
    }
    const p = cur.current;
    const line = st >= 3;
    const tx = xs(t);
    if (line) {
      ctx.fillStyle = "rgba(229,185,47,0.06)";
      ctx.fillRect(tx, pad.t, sz.w - pad.r - tx, base - pad.t);
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < PTS.length; i++) {
        const [s, a] = PTS[i];
        const wrong = line && ((a === 0 && s >= t) || (a === 1 && s < t));
        if ((pass === 1) !== wrong) continue;
        ctx.globalAlpha = p[i * 3 + 2];
        ctx.fillStyle = st < 2 ? (st === 1 && i === 0 ? "#818cf8" : "#9ca3af") : a ? AI : HUMAN;
        ctx.beginPath();
        ctx.arc(p[i * 3], p[i * 3 + 1], wrong ? 3 : st === 1 && i === 0 ? 6 : 2.2, 0, 6.2832);
        ctx.fill();
        if (wrong) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = a ? "#a78bfa" : "#f87171";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    if (line) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, pad.t);
      ctx.lineTo(tx, base);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(tx, pad.t + 6, 7, 0, 6.2832);
      ctx.fill();
      ctx.font = "600 11px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("drag", tx, pad.t - 6 < 8 ? 10 : pad.t - 10);
    }
  }, [pad, xs]);

  // retarget on step / size change, tween 700 ms
  useEffect(() => {
    const a = anim.current;
    const next = targets(step);
    if (cur.current[0] === 0 && cur.current[1] === 0) cur.current.set(next);
    a.from.set(cur.current);
    a.to = next;
    a.t0 = performance.now();
    cancelAnimationFrame(a.raf);
    const tick = (now: number) => {
      const k = Math.min(1, (now - a.t0) / 700);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      for (let i = 0; i < cur.current.length; i++) cur.current[i] = a.from[i] + (a.to[i] - a.from[i]) * e;
      draw();
      if (k < 1) a.raf = requestAnimationFrame(tick);
    };
    a.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(a.raf);
  }, [step, targets, draw]);

  useEffect(() => {
    draw();
  }, [threshold, draw]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = Math.max(280, el.clientWidth);
      const h = Math.max(240, el.clientHeight);
      const c = cv.current;
      if (c) {
        const dpr = window.devicePixelRatio || 1;
        c.width = w * dpr;
        c.height = h * dpr;
      }
      setSize({ w, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dragging = useRef(false);
  const move = (e: React.PointerEvent) => {
    if (!dragging.current || step < 3) return;
    const rect = cv.current!.getBoundingClientRect();
    const v = xs.invert(e.clientX - rect.left);
    onThreshold(Math.min(6, Math.max(-6, Math.round(v * 10) / 10)));
  };

  return (
    <div ref={wrap} className="absolute inset-0">
      <canvas
        ref={cv}
        aria-label="Dot plot of 2,000 sample texts by detector score"
        role="img"
        style={{ width: size.w, height: size.h, touchAction: step >= 3 ? "none" : "auto", cursor: step >= 3 ? "ew-resize" : "default" }}
        onPointerDown={(e) => {
          if (step < 3) return;
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={() => (dragging.current = false)}
      />
    </div>
  );
}
