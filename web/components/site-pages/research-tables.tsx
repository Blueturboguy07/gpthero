"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import data from "@/lib/site-pages/research-data.json";

type Table = Record<string, (number | null)[]>;
const cols = data.order as string[];
const names = data.columns as Record<string, string>;
const TABS = [
  { key: "model", label: "By AI model", note: "Share of AI texts found at a 1% false-positive rate (pooled threshold).", t: data.tprByModel as Table, good: true },
  { key: "style", label: "By prompt style", note: "Share of AI texts found at 1% false positives, grouped by how the model was asked to write. The rewrite style paraphrases human text.", t: data.tprByStyle as Table, good: true },
  { key: "strict", label: "False alarms, strict", note: "Share of human texts flagged at the pooled 1% threshold, by text type.", t: data.fprByTypeStrict as Table, good: false },
  { key: "default", label: "False alarms, default", note: "Share of human texts flagged at each detector's own default threshold.", t: data.fprByTypeDefault as Table, good: false },
];

export function ResearchTables() {
  const [tab, setTab] = useState("model");
  const [det, setDet] = useState("vanguard");
  const cur = TABS.find((t) => t.key === tab)!;
  const idx = cols.indexOf(det);
  const rows = useMemo(() => Object.entries(cur.t).map(([k, v]) => [k, v[idx]] as const), [cur, idx]);
  const max = cur.good ? 100 : Math.max(10, ...rows.map((r) => r[1] ?? 0));
  return (
    <div>
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={cn("h-9 rounded-full px-4 text-[14px] focus-ring", tab === t.key ? "bg-ink font-medium text-white" : "bg-white text-ink ring-1 ring-line hover:bg-gray-50")}>{t.label}</button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label htmlFor="det" className="text-label-md text-ink">Detector</label>
        <select id="det" value={det} onChange={(e) => setDet(e.target.value)} className="h-9 rounded-lg border border-line bg-white px-3 text-[14px]">
          {cols.map((c) => <option key={c} value={c}>{names[c]}</option>)}
        </select>
        <p className="text-body-sm text-muted">{cur.note}</p>
      </div>
      <ul className="mt-4 divide-y divide-gray-75 rounded-2xl border border-line bg-white" data-testid="research-rows">
        {rows.map(([k, v]) => (
          <li key={k} className="grid grid-cols-[170px_1fr_56px] items-center gap-3 px-4 py-2.5 md:grid-cols-[260px_1fr_64px]">
            <span className="truncate text-body-md text-ink">{k}</span>
            <span className="h-2 overflow-hidden rounded-full bg-gray-75">
              <span className={cn("block h-full rounded-full", cur.good ? "bg-green-400" : "bg-ai-500")} style={{ width: `${((v ?? 0) / max) * 100}%` }} />
            </span>
            <span className="text-right font-mono text-[13px] text-ink">{v == null ? "-" : v.toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
