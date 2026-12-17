"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { FeatureCard } from "@/components/ui/card";

const DRAFT = "Ultimately, coastal living offers a unique blend of tranquility and opportunity.";

function DocMock() {
  return (
    <div className="absolute left-1/2 top-10 w-[440px] max-w-[88%] -translate-x-1/2 rounded-xl border-t-2 border-t-green-500 bg-white px-5 pb-4 pt-3 shadow-depth3">
      <div className="mb-3 flex items-center gap-2">
        <span className="size-3.5 rounded-full bg-blue-400" />
        <span className="h-1.5 w-24 rounded-full bg-gray-75" />
        <span className="h-1.5 w-10 rounded-full bg-gray-50" />
        <span className="ml-auto rounded-full bg-gray-50 px-2 py-0.5 text-[10px] font-medium text-muted">Example</span>
      </div>
      <p className="text-[12.5px] leading-5 text-ink">
        We moved to the coast the summer I turned nine.{" "}
        <span className="rounded-[2px] bg-ai-impact-dark/70 px-px">Ultimately, coastal living offers a unique blend of tranquility and opportunity.</span>{" "}
        <span className="rounded-[2px] bg-human-impact-light px-px">My father fixed boats in a shed that smelled like tar.</span>{" "}
        <span className="rounded-[2px] bg-ai-impact-light px-px">In essence, the ocean is a canvas of memory.</span>
      </p>
      <div className="absolute -bottom-6 right-[-14px] hidden w-[190px] rounded-lg bg-white p-2.5 shadow-depth3 sm:block">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.6px] text-ai-700">Most AI sentence</p>
        <p className="mt-1 text-[11px] leading-4 text-muted">Generic summary phrase, even rhythm. 97% AI in context.</p>
      </div>
    </div>
  );
}

function TypingMock() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((x) => (x >= DRAFT.length + 25 ? 0 : x + 1)), 70);
    return () => clearInterval(t);
  }, []);
  const shown = DRAFT.slice(0, Math.min(n, DRAFT.length));
  return (
    <div className="absolute left-1/2 top-10 w-[420px] max-w-[88%] -translate-x-1/2 rounded-xl bg-white px-5 pb-4 pt-3 shadow-depth3">
      <div className="mb-3 flex items-center gap-2">
        <span className="size-3.5 rounded-full bg-blue-400" />
        <span className="h-1.5 w-24 rounded-full bg-gray-75" />
        <span className="ml-auto font-mono text-[11px] text-muted">Draft 1</span>
        <span className="h-0.5 w-3 bg-ink" />
        <span className="h-0.5 w-2 bg-gray-100" />
      </div>
      <p className="min-h-10 text-[12.5px] leading-5 text-ink">
        {shown}
        <span className="ml-px inline-block h-3.5 w-px translate-y-0.5 bg-ink animate-blink" />
      </p>
      <p className="mt-3 text-[11px] text-muted">
        Writing
        <span className="inline-flex">
          {[0, 1, 2].map((i) => (
            <span key={i} className="animate-blink" style={{ animationDelay: `${i * 0.3}s`, animationDuration: "1.2s" }}>
              .
            </span>
          ))}
        </span>
      </p>
    </div>
  );
}

const COLUMNS: { label: string; items: string[]; dur: string; reverse?: boolean }[] = [
  { label: "Text types", items: ["Essays", "Emails", "Reviews", "News", "Poetry", "Recipes", "Speeches"], dur: "36s" },
  { label: "AI models", items: ["GPT", "Claude", "Gemini", "Llama", "Qwen", "Mistral", "Gemma"], dur: "40s", reverse: true },
  { label: "Prompts", items: ["Plain", "Casual", "Persona", "Rewrite", "Expand", "Formal"], dur: "44s" },
];

function ChecklistMock() {
  return (
    <div className="absolute inset-x-6 top-6 grid grid-cols-3 gap-6">
      {COLUMNS.map((c) => (
        <div key={c.label} className="min-w-0">
          <p className="font-mono text-[11px] uppercase tracking-[0.6px] text-muted">{c.label}</p>
          <div className="relative mt-3 h-[150px] overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_18%,black_82%,transparent)]">
            <div
              className="flex flex-col gap-2 motion-reduce:animate-none"
              style={{ animation: `marquee-y ${c.dur} linear infinite`, animationDirection: c.reverse ? "reverse" : "normal" }}
            >
              {[...c.items, ...c.items].map((it, i) => (
                <span key={i} className="flex h-9 items-center gap-2 rounded-md border border-line bg-white px-3 text-[12.5px] text-ink shadow-depth1">
                  <Check className="size-3.5 text-green-500" strokeWidth={2} /> {it}
                </span>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ModelsMock() {
  const rows = [
    { name: "Vanguard detector", tag: "ModernBERT-large", ok: false, fade: false },
    { name: "Calibration", tag: "isotonic map", ok: true, fade: false },
    { name: "Sentence model", tag: "context window", ok: true, fade: true },
  ];
  return (
    <div className="absolute left-1/2 top-7 flex w-[440px] max-w-[88%] -translate-x-1/2 flex-col">
      {rows.map((r, i) => (
        <div
          key={r.name}
          className="flex h-[60px] items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-depth2"
          style={{ marginTop: i ? -2 : 0, marginInline: i * 8, opacity: r.fade ? 0.55 : 1 }}
        >
          <span className="flex size-9 items-center justify-center rounded-lg border border-gray-75 bg-gray-50 font-mono text-[11px] text-blue-500">
            {r.name.slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{r.name}</span>
          <span className="hidden whitespace-nowrap rounded border border-blue-200 bg-blue-50 px-1.5 font-mono text-[11px] text-blue-600 sm:inline">{r.tag}</span>
          {r.ok ? (
            <span className="flex size-5 items-center justify-center rounded-full bg-green-75 text-green-500">
              <Check className="size-3" strokeWidth={2.5} />
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** "AI detection you can check" bento (home section 4). */
export function HomeBento() {
  return (
    <section className="container-page py-16 md:py-20">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="max-w-[420px] text-headline text-black md:text-display">AI detection you can check yourself</h2>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-hairline bg-white py-1 pl-1 pr-3">
            <span className="rounded-full bg-ai-100 px-2 py-0.5 text-label-xs text-ai-700">Open data</span>
            <span className="text-caption text-muted">Every number on this site is measured</span>
          </p>
        </div>
        <p className="max-w-[580px] text-body-lg text-muted md:text-body-xl">
          GPTHero runs the open Vanguard detector with calibrated thresholds. In our benchmark, a high-confidence AI verdict fired on
          fewer than 1% of human texts (on our benchmark, not held out: the thresholds were set on the same texts). Read the{" "}
          <Link href="/research" className="text-ink underline underline-offset-2 hover:opacity-80">
            full benchmark results
          </Link>{" "}
          for every model and text type we tested.
        </p>
      </div>
      <div className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <FeatureCard
          className="lg:col-span-7"
          media={<DocMock />}
          title="Each verdict explained"
          text="Every sentence gets a score in context, with the strongest signals listed first."
        />
        <FeatureCard
          className="lg:col-span-5"
          media={<TypingMock />}
          title="Finds AI inside human writing"
          text="Mixed drafts get a mixed verdict, paragraph by paragraph."
        />
        <FeatureCard
          className="lg:col-span-5"
          media={<ChecklistMock />}
          title="Tested on 14 kinds of writing"
          text="False alarms measured for essays, emails, poetry and more."
        />
        <FeatureCard
          className="lg:col-span-7"
          media={<ModelsMock />}
          title="Open model, open numbers"
          text="The research page lists the scores of every detector we ran on the same texts."
        />
      </div>
    </section>
  );
}
