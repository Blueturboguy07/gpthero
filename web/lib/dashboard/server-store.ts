// File store for the dashboard. One JSON file: data/dashboard/db.json (git ignores data/).
// Writes are serialized and atomic (write a temp file, then rename).
// Hosted version: one folder per signed-in person, /tmp/gpthero/dashboard/<scope>/db.json (lib/dashboard/scope.ts).
// Each exported function reads its folder when it is called (in the route's scope), before it waits in the queue.
import { promises as fs } from "node:fs";
import path from "node:path";
import { isHosted } from "@/lib/publik/hosted";
import { dashboardScope } from "./scope";
import {
  DEFAULT_PROFILE,
  type AiClass,
  type Folder,
  type FeatureKey,
  type Profile,
  type ScanListItem,
  type ScanRecord,
  type ScanSummary,
  type StoredResult,
  type Summary,
  type Usage,
  type UsagePeriod,
} from "./types";

interface Db {
  scans: ScanRecord[];
  folders: Folder[];
  profile: Profile;
}

function dataDir() {
  if (isHosted()) {
    // Every person has a folder of their own. No scope means a route forgot the sign-in check: fail, never share.
    const scope = dashboardScope.getStore();
    if (!scope) throw new Error("The hosted dashboard store needs a signed-in person.");
    return path.join(process.env.LITMUS_DASHBOARD_DIR || "/tmp/gpthero/dashboard", scope);
  }
  // A hosted run (Vercel) has a read-only code folder: only /tmp is writable there.
  return (
    process.env.LITMUS_DASHBOARD_DIR ||
    (process.env.VERCEL ? "/tmp/gpthero/dashboard" : path.resolve(process.cwd(), "..", "data", "dashboard"))
  );
}
const fileIn = (dir: string) => path.join(dir, "db.json");

let chain: Promise<unknown> = Promise.resolve();
/** Run fn after all earlier store calls ended (no lost updates). The folder is read now, in the caller's scope. */
function serial<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  let dir: string;
  try {
    dir = dataDir();
  } catch (e) {
    return Promise.reject(e);
  }
  const run = () => fn(dir);
  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}

/** An old row can hold the scan type "hallucination" (removed): it reads as an AI scan. */
function normalizeScan(s: ScanRecord): ScanRecord {
  const raw = (s.selected ?? []) as string[];
  const known = new Set<string>(["ai", "plagiarism", "feedback"]);
  const selected = [...new Set(raw.map((k) => (known.has(k) ? k : "ai")))] as FeatureKey[];
  return { ...s, selected };
}

async function read(dir: string): Promise<Db> {
  try {
    const raw = await fs.readFile(fileIn(dir), "utf8");
    const db = JSON.parse(raw) as Partial<Db>;
    return { scans: (db.scans ?? []).map(normalizeScan), folders: db.folders ?? [], profile: { ...DEFAULT_PROFILE, ...(db.profile ?? {}) } };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { scans: [], folders: [], profile: { ...DEFAULT_PROFILE } };
    throw e;
  }
}

async function write(dir: string, db: Db) {
  await fs.mkdir(dir, { recursive: true });
  const tmp = fileIn(dir) + `.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db));
  await fs.rename(tmp, fileIn(dir));
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function summarize(result: StoredResult): ScanSummary {
  const doc = result.ai?.document;
  const sim = result.plagiarism?.similarity;
  const pct = (v: number) => Math.round(v <= 1 ? v * 100 : v);
  return {
    aiClass: (doc?.class as AiClass | undefined) ?? null,
    aiProbability: doc ? Math.round(doc.ai_probability * 100) : null,
    plagiarism: typeof sim === "number" ? pct(sim) : null,
    reviewer: typeof result.feedback?.score === "number" ? Math.round(result.feedback.score) : null,
  };
}

function toItem(s: ScanRecord): ScanListItem {
  const { text: _text, result: _result, ...item } = s;
  void _text;
  void _result;
  return item;
}

export const listScans = () => serial(async (dir) => (await read(dir)).scans.map(toItem));

export const getScan = (id: string) => serial(async (dir) => (await read(dir)).scans.find((s) => s.id === id) ?? null);

export interface NewScan {
  title: string;
  text: string;
  words: number;
  credits: number;
  selected: FeatureKey[];
  result: StoredResult;
  folder?: string | null;
}

export const createScan = (input: NewScan) =>
  serial(async (dir) => {
    const db = await read(dir);
    const rec: ScanRecord = {
      id: uid(),
      title: input.title.trim() || "Untitled Document",
      author: [db.profile.firstName, db.profile.lastName].filter(Boolean).join(" ") || "You",
      created: new Date().toISOString(),
      folder: input.folder && db.folders.some((f) => f.id === input.folder) ? input.folder : null,
      words: input.words,
      credits: input.credits,
      selected: input.selected,
      summary: summarize(input.result),
      text: input.text,
      result: input.result,
    };
    db.scans.unshift(rec);
    await write(dir, db);
    return rec;
  });

export const patchScan = (id: string, patch: { title?: string; folder?: string | null }) =>
  serial(async (dir) => {
    const db = await read(dir);
    const s = db.scans.find((x) => x.id === id);
    if (!s) return null;
    if (typeof patch.title === "string" && patch.title.trim()) s.title = patch.title.trim().slice(0, 200);
    if (patch.folder !== undefined) s.folder = patch.folder && db.folders.some((f) => f.id === patch.folder) ? patch.folder : null;
    await write(dir, db);
    return toItem(s);
  });

/** Re-scan of an edited document: the same record gets the new text and result. The credits of the new scan are added. */
export const rescanScan = (id: string, input: { text: string; words: number; credits: number; selected: FeatureKey[]; result: StoredResult }) =>
  serial(async (dir) => {
    const db = await read(dir);
    const s = db.scans.find((x) => x.id === id);
    if (!s) return null;
    s.text = input.text;
    s.words = input.words;
    s.credits += input.credits;
    s.selected = input.selected;
    s.result = input.result;
    s.summary = summarize(input.result);
    await write(dir, db);
    return s;
  });

export const deleteScans = (ids: string[]) =>
  serial(async (dir) => {
    const db = await read(dir);
    const set = new Set(ids);
    const before = db.scans.length;
    db.scans = db.scans.filter((s) => !set.has(s.id));
    await write(dir, db);
    return before - db.scans.length;
  });

export const listFolders = () => serial(async (dir) => (await read(dir)).folders);

export const createFolder = (name: string) =>
  serial(async (dir) => {
    const db = await read(dir);
    const f: Folder = { id: uid(), name: name.trim().slice(0, 80) || "New folder", created: new Date().toISOString() };
    db.folders.push(f);
    await write(dir, db);
    return f;
  });

export const renameFolder = (id: string, name: string) =>
  serial(async (dir) => {
    const db = await read(dir);
    const f = db.folders.find((x) => x.id === id);
    if (!f || !name.trim()) return null;
    f.name = name.trim().slice(0, 80);
    await write(dir, db);
    return f;
  });

/** Deleting a folder moves its scans back to the top level. */
export const deleteFolder = (id: string) =>
  serial(async (dir) => {
    const db = await read(dir);
    const n = db.folders.length;
    db.folders = db.folders.filter((f) => f.id !== id);
    for (const s of db.scans) if (s.folder === id) s.folder = null;
    await write(dir, db);
    return n !== db.folders.length;
  });

export const getProfile = () => serial(async (dir) => (await read(dir)).profile);

export const saveProfile = (p: Partial<Profile>) =>
  serial(async (dir) => {
    const db = await read(dir);
    const clean = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
    const next = { ...db.profile };
    for (const k of ["firstName", "lastName", "role", "level", "email"] as const) {
      const v = clean(p[k]);
      if (v !== undefined) next[k] = v;
    }
    db.profile = next;
    await write(dir, db);
    return next;
  });

export const wipeAll = () =>
  serial(async (dir) => {
    await write(dir, { scans: [], folders: [], profile: { ...DEFAULT_PROFILE } });
  });

function monthStart(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export const getSummary = () =>
  serial(async (dir): Promise<Summary> => {
    const db = await read(dir);
    const from = monthStart().getTime();
    const month = db.scans.filter((s) => new Date(s.created).getTime() >= from);
    return {
      wordsUsed: month.reduce((a, s) => a + s.words, 0),
      scans: month.length,
      profile: db.profile,
      folders: db.folders,
    };
  });

export const getUsage = (period: UsagePeriod, scope: "month" | "all" = "month") =>
  serial(async (dir): Promise<Usage> => {
    const db = await read(dir);
    const now = new Date();
    const mStart = monthStart(now).getTime();
    const month = db.scans.filter((s) => new Date(s.created).getTime() >= mStart);
    const pool = scope === "all" ? db.scans : month;
    const days = period === "30d" ? 30 : period === "90d" ? 90 : null;
    const from = days ? now.getTime() - days * 86_400_000 : mStart;
    const inPeriod = db.scans.filter((s) => new Date(s.created).getTime() >= from && s.summary.aiClass);
    const comp = { ai: 0, mixed: 0, human: 0 };
    for (const s of inPeriod) comp[s.summary.aiClass as AiClass]++;
    return {
      wordsUsed: pool.reduce((a, s) => a + s.words, 0),
      scans: pool.length,
      composition: comp,
      period,
    };
  });
