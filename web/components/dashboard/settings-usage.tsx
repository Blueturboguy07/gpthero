"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/dashboard/client";
import { fmtNum } from "@/lib/dashboard/format";
import type { Usage, UsagePeriod } from "@/lib/dashboard/types";
import { cn } from "@/lib/cn";
import { SectionTitle, SettingsCard } from "./settings-shell";
import { OwnKeyLine } from "./own-key-line";
import { isHostedClient } from "@/lib/publik/client";

function Switch<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-gray-50 p-1">
      {items.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} type="button" onClick={() => onChange(k)} className={cn("rounded-md px-3 py-1 text-[12px] text-muted focus-ring", value === k && "bg-white font-semibold text-ink shadow-depth1")}>
          {l}
        </button>
      ))}
    </div>
  );
}

const SEG = [
  { key: "ai", label: "AI generated", color: "#E5B92F" },
  { key: "mixed", label: "Mixed", color: "#685DAE" },
  { key: "human", label: "Human", color: "#38966D" },
] as const;

function Donut({ comp }: { comp: Usage["composition"] }) {
  const total = comp.ai + comp.mixed + comp.human;
  const r = 52;
  const c = 2 * Math.PI * r;
  const offsets = SEG.reduce<number[]>((acc, s, i) => {
    const prev = i === 0 ? 0 : acc[i - 1] + (total ? (comp[SEG[i - 1].key] / total) * c : 0);
    acc.push(prev);
    return acc;
  }, []);
  return (
    <svg viewBox="0 0 140 140" className="size-[140px] -rotate-90" role="img" aria-label="AI scan composition">
      <circle cx="70" cy="70" r={r} fill="none" stroke="#E9E9E9" strokeWidth="16" />
      {SEG.map((s, i) => {
        const len = total ? (comp[s.key] / total) * c : 0;
        return <circle key={s.key} cx="70" cy="70" r={r} fill="none" stroke={s.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offsets[i]} />;
      })}
    </svg>
  );
}

export function UsageSettings() {
  const [scope, setScope] = useState<"month" | "all">("month");
  const [period, setPeriod] = useState<UsagePeriod>("month");
  const [data, setData] = useState<Usage | null>(null);
  useEffect(() => {
    let alive = true;
    api.usage(period, scope).then((u) => alive && setData(u));
    return () => {
      alive = false;
    };
  }, [period, scope]);

  const used = data?.wordsUsed ?? 0;
  const comp = data?.composition ?? { ai: 0, mixed: 0, human: 0 };
  const total = comp.ai + comp.mixed + comp.human;

  return (
    <div data-testid="usage-settings">
      <SectionTitle>Your usage</SectionTitle>
      <SettingsCard className="p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-ink">Scans saved in the dashboard</h3>
          <Switch label="Usage period" value={scope} onChange={setScope} items={[["month", "This month"], ["all", "All time"]]} />
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-gray-100 p-4">
            <p className="text-[12px] text-muted">Words scanned {scope === "month" ? "this month" : "in total"}</p>
            <p className="mt-1 text-[22px] font-semibold text-ink" data-testid="words-used">{fmtNum(used)}</p>
          </div>
          <div className="rounded-xl border border-gray-100 p-4">
            <p className="text-[12px] text-muted">Scans {scope === "month" ? "this month" : "in total"}</p>
            <p className="mt-1 text-[22px] font-semibold text-ink" data-testid="scans-count">{data?.scans ?? 0}</p>
          </div>
        </div>
        <p className="mt-3 text-[12px] text-muted">{isHostedClient() ? "These numbers count the scans saved in the dashboard. publik bills each scan to your publik balance." : "These numbers count the scans saved in the dashboard on this computer. GPTHero has no word limit."}</p>
        {isHostedClient() ? <OwnKeyLine /> : null}
      </SettingsCard>

      <SectionTitle className="mt-12">Scan results</SectionTitle>
      <SettingsCard className="p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-ink">AI scan composition</h3>
          <Switch label="Scan results period" value={period} onChange={setPeriod} items={[["month", "This month"], ["30d", "Last 30 days"], ["90d", "Last 90 days"]]} />
        </div>
        <div className="mt-4 rounded-xl border border-gray-100 p-6" data-testid="composition">
          {total === 0 ? (
            <div className="py-6 text-center">
              <p className="text-[14px] font-semibold text-ink">No scans in this period</p>
              <p className="mt-3 text-[12px] text-muted">Your scan results will be listed here.</p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-10">
              <Donut comp={comp} />
              <ul className="space-y-2 text-[14px]">
                {SEG.map((s) => (
                  <li key={s.key} className="flex items-center gap-3" data-testid={`comp-${s.key}`}>
                    <span className="size-3 rounded-full" style={{ background: s.color }} />
                    <span className="w-28 text-ink">{s.label}</span>
                    <span className="font-semibold text-ink">{comp[s.key]}</span>
                    <span className="text-muted">({Math.round((comp[s.key] / total) * 100)}%)</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SettingsCard>
    </div>
  );
}
