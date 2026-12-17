import type { AiSegment, ResultTab } from "./types";
import { scanExtensions as sourceCheck } from "@/components/source-check/scan-extensions";
import { scanExtensions as writingStudio } from "@/components/writing-studio/scan-extensions";

/** Package slots, in order. A later entry wins when two use the same key. */
const SLOTS = [sourceCheck, writingStudio];

export const PACKAGE_TABS: ResultTab[] = SLOTS.flatMap((s) => s.tabs ?? []);
export const PACKAGE_AI_SEGMENTS: AiSegment[] = SLOTS.flatMap((s) => s.aiSegments ?? []);

/** Built-in items, each replaced by the last override with the same key, then new keys appended. */
export function mergeByKey<T extends { key: string }>(builtIn: T[], overrides: T[]): T[] {
  const last = new Map<string, T>();
  for (const o of overrides) last.set(o.key, o);
  const out = builtIn.map((b) => last.get(b.key) ?? b);
  for (const [k, o] of last) if (!builtIn.some((b) => b.key === k)) out.push(o);
  return out;
}
