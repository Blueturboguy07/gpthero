"use client";

import { useRef, useState } from "react";
import { CheckCircle2, ListChecks, Play, Type, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { Tabs } from "@/components/ui/tabs";
import { TextLink } from "@/components/ui/text-link";
import { DetectorRingIcon, FeedbackPenIcon, SourceSpiralIcon } from "@/components/scan/icons";

const STAGE = "bg-[linear-gradient(120deg,#7FB39A_0%,#9CBF86_30%,#8FB9C9_65%,#5AA2E0_100%)]";

function AdvancedMock() {
  const lines: [string, number][] = [
    ["Remote work has reshaped how teams", 3],
    ["communicate, collaborate and measure", 3],
    ["success across industries. Companies", 2],
    ["now rely on digital tools to keep", 2],
    ["projects moving. My manager still", 0],
    ["prints every agenda and brings a", 0],
    ["red pen to video calls. Moreover,", 1],
    ["flexible schedules foster a healthier", 3],
    ["balance between work and life.", 3],
  ];
  const shade = ["", "bg-ai-impact-light", "bg-ai-impact-medium", "bg-ai-impact-dark/80"];
  return (
    <div className={cn("relative h-[370px] overflow-hidden rounded-t-xl", STAGE)}>
      <div className="absolute left-[18%] top-[22px] flex h-7 items-center gap-1 rounded-full bg-white/70 p-0.5 text-[11px]">
        <span className="flex h-6 items-center gap-1 rounded-full bg-white px-3 shadow-depth1">
          <ListChecks className="size-3 text-ai-500" /> AI Sentences
        </span>
        <span className="flex items-center gap-1 px-3 text-ink">
          <Type className="size-3" /> AI Vocab
        </span>
      </div>
      <div className="absolute bottom-0 left-[9%] top-[70px] w-[48%] rounded-t-lg bg-white/90 px-6 pt-6 font-mono text-[11.5px] leading-5 text-ink">
        {lines.map(([t, l], i) => (
          <div key={i}>
            <span className={cn("px-0.5", shade[l])}>{t}</span>
          </div>
        ))}
      </div>
      <div className="absolute right-[7%] top-[36px] w-[42%] rounded-xl bg-white p-4 shadow-depth3">
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full">
          {["#E5B92F", "#E9C94F", "#ECCD69", "#F1DB93", "#2A2A2A", "#BBDBCD", "#98C8B3", "#38966D"].map((c, i) => (
            <span key={i} className={cn("h-full flex-1", i === 4 && "max-w-[3px]")} style={{ background: c }} />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px]">
          <span className="text-ai-500">AI</span>
          <span className="text-human-500">Human</span>
        </div>
        <p className="mt-3 text-[11px] font-medium text-ink">Top sentences driving the AI score</p>
        {["Remote work has reshaped how teams...", "Moreover, flexible schedules foster..."].map((t, i) => (
          <div key={t} className="mt-2 flex items-center gap-2 border-t border-gray-75 pt-2 text-[10.5px] text-muted">
            <span className="flex gap-0.5">
              {[0, 1, 2].map((k) => (
                <span key={k} className={cn("size-2 rounded-full", k <= 2 - i ? "bg-ai-500" : "border border-gray-100")} />
              ))}
            </span>
            <span className="truncate">{t}</span>
          </div>
        ))}
        <p className="mt-3 text-[11px] font-medium text-ink">Top sentences driving the human score</p>
        <div className="mt-2 flex items-center gap-2 border-t border-gray-75 pt-2 text-[10.5px] text-muted">
          <span className="flex gap-0.5">
            {[0, 1, 2].map((k) => (
              <span key={k} className="size-2 rounded-full bg-human-500" />
            ))}
          </span>
          <span className="truncate">My manager still prints every agenda...</span>
        </div>
      </div>
    </div>
  );
}

function FeedbackMock() {
  const rows: [string, number][] = [
    ["Thesis and focus", 0.9],
    ["Use of evidence", 0.72],
    ["Organization", 0.84],
    ["Style and voice", 0.6],
  ];
  return (
    <div className={cn("relative h-[370px] overflow-hidden rounded-t-xl", STAGE)}>
      <div className="absolute left-1/2 top-[34px] w-[88%] -translate-x-1/2 rounded-t-xl bg-white p-4 shadow-depth3 sm:w-[64%] sm:p-6">
        <div className="flex items-center gap-4">
          <div className="flex size-12 shrink-0 items-center sm:size-16 justify-center rounded-full border-[5px] border-blue-400 text-[16px] font-semibold text-ink">B+</div>
          <div>
            <p className="text-[14px] font-semibold text-ink">History essay rubric</p>
            <p className="text-[12px] text-muted">4 criteria · grade 11 · supportive tone</p>
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-3">
          {rows.map(([n, v]) => (
            <div key={n}>
              <div className="flex justify-between text-[12px] text-ink">
                <span>{n}</span>
                <span className="text-muted">{Math.round(v * 10)}/10</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-gray-75">
                <div className="h-full rounded-full bg-blue-400" style={{ width: `${v * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 rounded-lg bg-blue-50 p-2.5 text-[11.5px] leading-4 text-ink">
          Your second paragraph makes a claim without a source. Add the date of the treaty to support it.
        </p>
      </div>
    </div>
  );
}

function ReplayMock() {
  return (
    <div className={cn("relative h-[370px] overflow-hidden rounded-t-xl", STAGE)}>
      <div className="absolute left-[8%] top-[34px] w-[52%] rounded-t-xl bg-white p-5 shadow-depth3">
        <p className="text-[12px] leading-5 text-ink">
          The museum opened late, so we waited on the steps and argued about the map.{" "}
          <span className="bg-human-impact-light">Our guide said the east wing was rebuilt twice after the fire.</span> I wrote down three
          dates and lost the page by lunch
          <span className="ml-px inline-block h-3 w-px bg-ink animate-blink" />
        </p>
        <div className="mt-5 space-y-2 text-[10px] text-muted">
          {[
            ["Pastes", [0.62]],
            ["Sessions", [0.05, 0.4]],
            ["Edits", [0.1, 0.22, 0.35, 0.5, 0.71, 0.86]],
          ].map(([label, marks]) => (
            <div key={label as string} className="flex items-center gap-2">
              <span className="w-12">{label as string}</span>
              <div className="relative h-2 flex-1 rounded-full bg-gray-75">
                {(marks as number[]).map((m, i) => (
                  <span
                    key={i}
                    className={cn("absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full", label === "Pastes" ? "bg-ai-400" : "bg-blue-300")}
                    style={{ left: `${m * 100}%` }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="absolute right-[7%] top-[60px] w-[30%] rounded-xl bg-white p-4 text-center shadow-depth3">
        <p className="text-[11px] font-medium text-ink">Typing pattern</p>
        <svg viewBox="0 0 100 56" className="mx-auto mt-2 w-[120px]" aria-hidden>
          <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke="#E9E9E9" strokeWidth="8" strokeLinecap="round" />
          <path d="M8 50 A42 42 0 0 1 80 22" fill="none" stroke="#38966D" strokeWidth="8" strokeLinecap="round" />
        </svg>
        <p className="text-[18px] font-semibold text-ink">72% natural</p>
        <p className="text-[10px] text-muted">heuristic, not a verdict</p>
      </div>
    </div>
  );
}

function SourcesMock() {
  const refs: [string, boolean][] = [
    ["Vaswani et al. (2017) Attention is all you need", true],
    ["Devlin et al. (2019) BERT: Pre-training of deep...", true],
    ["Thompson & Alvarez (2021) Neural signatures of...", false],
    ["Mitchell et al. (2023) DetectGPT: Zero-shot...", true],
  ];
  return (
    <div className={cn("relative h-[370px] overflow-hidden rounded-t-xl", STAGE)}>
      <div className="absolute left-1/2 top-[34px] w-[62%] -translate-x-1/2 rounded-t-xl bg-white p-5 shadow-depth3">
        <div className="flex items-center gap-4">
          <div className="relative size-14">
            <svg viewBox="0 0 36 36" className="size-14 -rotate-90" aria-hidden>
              <circle cx="18" cy="18" r="15" fill="none" stroke="#E9E9E9" strokeWidth="4" />
              <circle cx="18" cy="18" r="15" fill="none" stroke="#38966D" strokeWidth="4" strokeDasharray={`${0.75 * 94.2} 94.2`} />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[12px] font-semibold">3/4</span>
          </div>
          <div>
            <p className="text-[14px] font-semibold text-ink">Bibliography scan</p>
            <p className="text-[12px] text-muted">3 of 4 citations verified</p>
          </div>
        </div>
        <ul className="mt-4 divide-y divide-gray-75 rounded-lg border border-gray-75">
          {refs.map(([t, ok]) => (
            <li key={t} className="flex items-center gap-2 px-3 py-2.5 text-[11.5px] text-ink">
              {ok ? <CheckCircle2 className="size-4 shrink-0 text-human-500" /> : <XCircle className="size-4 shrink-0 text-red-500" />}
              <span className="truncate">{t}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const PANELS = [
  {
    key: "feedback",
    label: "Expert Feedback",
    icon: <FeedbackPenIcon />,
    title: ["Feedback that follows your rubric.", " Scores and comments."],
    text: "Pick a reviewer template or describe your own, and get scores per criterion with notes tied to sentences.",
    mock: <FeedbackMock />,
  },
  {
    key: "advanced",
    label: "Advanced Scan",
    icon: <DetectorRingIcon />,
    title: ["Sentence-level insight.", " More than one number."],
    text: "Advanced scan shows how each sentence pushes the result toward AI or toward human writing.",
    mock: <AdvancedMock />,
  },
  {
    key: "replay",
    label: "Writing Replay",
    icon: <Play className="size-4 text-ink" />,
    title: ["Watch a draft come together.", " Pastes included."],
    text: "Replay the writing process in sixty seconds, with every large paste and edit on the timeline.",
    mock: <ReplayMock />,
  },
  {
    key: "sources",
    label: "Source Check",
    icon: <SourceSpiralIcon />,
    title: ["Citations that exist.", " Claims with sources."],
    text: "Each reference is checked against open scholarly indexes, and each claim against retrieved evidence.",
    mock: <SourcesMock />,
  },
];

function Panel({ p }: { p: (typeof PANELS)[number] }) {
  return (
    <div className="flex flex-col bg-[#F0EFEB]">
      <div className="flex gap-2 px-5 pt-4" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-3 rounded-full bg-gray-100" />
        ))}
      </div>
      <h3 className="mt-4 px-6 text-center text-title-xl text-ink">
        {p.title[0]}
        <span className="text-muted">{p.title[1]}</span>
      </h3>
      <p className="mt-3 px-6 text-center text-body-md text-muted">{p.text}</p>
      <div className="relative mx-auto mt-8 w-full max-w-[790px] px-6">
        <span className="absolute left-9 top-3 z-10 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-muted shadow-depth1">
          Example
        </span>
        {p.mock}
      </div>
    </div>
  );
}

/** "Pro suite" showcase: tabbed frame on desktop, swipe carousel on mobile (home section 8). */
export function ProSuite() {
  const [tab, setTab] = useState("advanced");
  const [slide, setSlide] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const active = PANELS.find((p) => p.key === tab)!;
  return (
    <section className="container-page py-16 md:py-20">
      <h2 className="text-center text-headline text-ink md:text-display">Go further with the full GPTHero toolkit</h2>
      <div className="mx-auto mt-8 hidden w-[938px] max-w-full overflow-hidden rounded-2xl shadow-depth2 lg:block 2xl:w-[1096px]">
        <Tabs size="sm" ariaLabel="Toolkit features" value={tab} onChange={setTab} items={PANELS.map((p) => ({ key: p.key, label: p.label, icon: p.icon }))} />
        <Panel p={active} />
      </div>
      <div className="mt-8 lg:hidden">
        <div className="flex justify-center">
          <span className="rounded-full bg-green-75 px-3 py-1 text-label-xs text-green-600">Full toolkit</span>
        </div>
        <div
          ref={track}
          className="scrollbar-none -mx-6 mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-6"
          onScroll={(e) => {
            const el = e.currentTarget;
            setSlide(Math.round(el.scrollLeft / (el.clientWidth * 0.9)));
          }}
        >
          {PANELS.map((p) => (
            <div key={p.key} className="w-[90%] shrink-0 snap-center overflow-hidden rounded-2xl shadow-depth2">
              <Panel p={p} />
            </div>
          ))}
        </div>
        <div className="mt-4 flex justify-center gap-2">
          {PANELS.map((p, i) => (
            <button
              key={p.key}
              type="button"
              aria-label={`Show ${p.label}`}
              onClick={() => {
                const el = track.current;
                if (el) el.scrollTo({ left: i * el.clientWidth * 0.9, behavior: "smooth" });
              }}
              className={cn("size-2 rounded-full", i === Math.min(slide, PANELS.length - 1) ? "bg-ink" : "bg-gray-100")}
            />
          ))}
        </div>
      </div>
      <div className="mt-6 flex justify-center">
        <TextLink href="/dashboard">Open the dashboard</TextLink>
      </div>
    </section>
  );
}
