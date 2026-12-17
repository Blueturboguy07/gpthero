"use client";

// Writing Replay recorder: an ordered log of insert / delete / paste changes with time, position and
// session. The log is saved to the engine (SQLite) a few seconds after typing stops.

import { getReplay, saveReplay } from "./api";
import type { ReplayEvent, ReplayRecord } from "./types";

export type SaveState = "idle" | "pending" | "saving" | "saved" | "error";

/** A pause longer than this starts a new writing session. */
export const SESSION_GAP_MS = 10 * 60_000;
const SAVE_DELAY_MS = 2500;

export interface RecorderChange {
  at: number;
  pos: number;
  del: string;
  ins: string;
  via: string;
}

export class ReplayRecorder {
  id: string | null;
  title: string;
  startedAt: number;
  events: ReplayEvent[];
  sessions: { start: number; end: number }[];
  baseText: string;
  text: string;
  state: SaveState = "idle";
  error: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;
  private dirty = false;
  private listeners = new Set<() => void>();

  constructor(init: Partial<ReplayRecord> & { text?: string } = {}) {
    this.id = init.id ?? null;
    this.title = init.title ?? "Untitled Document";
    this.startedAt = init.started_at ?? Date.now();
    this.events = init.events ? [...init.events] : [];
    this.sessions = init.sessions ? init.sessions.map((s) => ({ ...s })) : [];
    this.baseText = init.base_text ?? init.text ?? "";
    this.text = init.text ?? this.baseText;
  }

  static async resume(id: string): Promise<ReplayRecorder> {
    const r = await getReplay(id);
    const rec = new ReplayRecorder(r);
    rec.state = "saved";
    return rec;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  /** Call when the editor opens (a new visit is a new session). */
  openSession(now = Date.now()) {
    const t = now - this.startedAt;
    const last = this.sessions[this.sessions.length - 1];
    if (!last || t - last.end > 1000) this.sessions.push({ start: t, end: t });
  }

  record(c: RecorderChange, textAfter: string) {
    if (c.via === "load" && !this.events.length && !this.id) {
      // the first load is the starting text, not a change
      this.baseText = textAfter;
      this.text = textAfter;
      return;
    }
    const t = Math.max(0, c.at - this.startedAt);
    let last = this.sessions[this.sessions.length - 1];
    if (!last || t - last.end > SESSION_GAP_MS) {
      this.sessions.push({ start: t, end: t });
      last = this.sessions[this.sessions.length - 1];
    }
    last.end = t;
    this.events.push({ t, p: c.pos, d: c.del, i: c.ins, v: c.via, s: this.sessions.length - 1 });
    this.text = textAfter;
    this.dirty = true;
    this.schedule();
  }

  setTitle(title: string) {
    this.title = title || "Untitled Document";
    this.dirty = true;
    this.schedule();
  }

  private schedule() {
    this.state = "pending";
    this.emit();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inflight) await this.inflight;
    if (!this.dirty) return;
    if (!this.events.length && !this.id) return;
    this.dirty = false;
    this.state = "saving";
    this.emit();
    const body = {
      id: this.id ?? undefined,
      title: this.title,
      started_at: this.startedAt,
      events: this.events,
      sessions: this.sessions,
      base_text: this.baseText,
      text: this.text,
    };
    this.inflight = saveReplay(body)
      .then((r) => {
        this.id = r.id;
        this.state = this.dirty ? "pending" : "saved";
        this.error = null;
      })
      .catch((e: Error) => {
        this.dirty = true;
        this.state = "error";
        this.error = e.message;
      })
      .finally(() => {
        this.inflight = null;
        this.emit();
      });
    await this.inflight;
  }

  /** Words typed vs pasted, for the status chip. */
  counts() {
    let pastes = 0;
    for (const e of this.events) if (e.v === "paste" || e.v === "drop") pastes++;
    return { edits: this.events.length, pastes };
  }
}
