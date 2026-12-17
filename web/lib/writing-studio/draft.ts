"use client";

// The current document of the writing studio, kept in localStorage so that it survives a reload and
// moves with the user between /grammar-check/editor, /ai-vocabulary, /expert-feedback/review and
// /writing-report. One draft per browser.

const KEY = "litmus:ws-draft";
export const HANDOFF_KEY = "litmus:handoff";

export interface Draft {
  title: string;
  text: string;
  replayId?: string | null;
  updatedAt: number;
}

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    return typeof d.text === "string" ? d : null;
  } catch {
    return null;
  }
}

export function saveDraft(d: Draft) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage full or blocked */
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Read and remove the text that another page handed over (sessionStorage "litmus:handoff"). */
export function takeHandoff(): { text: string; from: string; title?: string; template?: string } | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_KEY);
    const h = JSON.parse(raw);
    if (!h || typeof h.text !== "string") return null;
    if (h.at && Date.now() - h.at > 30 * 60_000) return null;
    return h;
  } catch {
    return null;
  }
}

/** Peek without removing (used by landing pages to decide where to go). */
export function peekHandoff(): { text: string; from: string } | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function handoff(text: string, from: string, extra: Record<string, string> = {}) {
  try {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ text, from, at: Date.now(), ...extra }));
  } catch {
    /* ignore */
  }
}

export function titleFrom(text: string): string {
  const first = text.trim().split(/\n/)[0] ?? "";
  const w = first.split(/\s+/).slice(0, 7).join(" ");
  if (!w) return "Untitled Document";
  return w.length > 60 ? w.slice(0, 57) + "..." : w;
}
