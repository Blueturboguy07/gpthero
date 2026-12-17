import { engineHeaders } from "@/lib/site-pages/engine-url";
// Data for /ai-vision: live summary from the engine sampler, static snapshot when offline.
import snapshot from "./ai-vision-snapshot.json";

export type Agg = { scanned: number; ai: number; rate: number | null };
export type SourceKey = "bluesky" | "hackernews";
export interface TopPost {
  source: SourceKey;
  day: string;
  p_ai: number;
  excerpt: string;
  url: string;
}
export interface Summary {
  generated: string;
  sources: Record<SourceKey, Agg & { today: Agg }>;
  total: Agg;
  today: Agg;
  windows: Record<"week" | "month" | "all", Agg>;
  top: Record<"week" | "month" | "all", TopPost[]>;
  series: ({ day: string } & Record<string, number | string | null>)[];
  enabled?: boolean;
  running?: boolean;
  age_seconds?: number | null;
}
export interface Loaded {
  summary: Summary;
  mode: "live" | "snapshot";
}

export const SOURCE_NAME: Record<SourceKey, string> = { bluesky: "Bluesky", hackernews: "Hacker News" };

export async function loadSummary(): Promise<Loaded> {
  const base = (process.env.LITMUS_ENGINE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
  try {
    const r = await fetch(`${base}/v1/site-interactive/ai-vision/summary`, { headers: engineHeaders(), cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      const s = (await r.json()) as Summary;
      if (s.total.scanned > 0) return { summary: s, mode: "live" };
    }
  } catch {
    /* engine offline: use the snapshot */
  }
  return { summary: snapshot as unknown as Summary, mode: "snapshot" };
}
