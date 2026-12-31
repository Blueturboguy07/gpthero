"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { AiTab } from "@/components/scan/ai-tab";
import { PACKAGE_AI_SEGMENTS } from "@/components/scan/extensions";
import { DetectorRingIcon } from "@/components/scan/icons";
import type { Mark, ResultTabContext } from "@/components/scan/types";
import { detect, errorMessage } from "@/lib/scan/engine";
import { NO_HIGHLIGHT, mayScroll } from "@/lib/scan/focus-scroll";
import { codePointToUtf16 } from "@/lib/scan/offsets";
import type { DetectResult } from "@/lib/scan/types";
import { MIN_CHARS, useStudio } from "../studio/context";
import { isHostedClient } from "@/lib/publik/client";

const LAYER = "ai";
const MIN_WORDS = 40;

/** The AI scan of the current document, with the shared result components of the scan page. */
export function AiScanPanel({ active }: { active: boolean }) {
  const { api, text, setTab, onLayerClick, options } = useStudio();
  const { toast } = useToast();
  const [scan, setScan] = useState<{ text: string; result: DetectResult | null; status: "running" | "done" | "error"; error?: string } | null>(null);
  const [marks, setMarks] = useState<Mark[] | null>(null);
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const autoRan = useRef(false);

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const tooShort = text.trim().length < MIN_CHARS || words < MIN_WORDS;
  const changed = !!scan && scan.text !== text;

  const run = useCallback(async () => {
    if (!api) return;
    const t = api.getText();
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setScan({ text: t, result: null, status: "running" });
    try {
      const result = await detect(t, c.signal);
      setScan({ text: t, result, status: "done" });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setScan({ text: t, result: null, status: "error", error: errorMessage(e) });
    }
  }, [api]);

  useEffect(() => () => ctrl.current?.abort(), []);

  useEffect(() => {
    if (!api || autoRan.current || !options.autoScan || tooShort) return;
    autoRan.current = true;
    const id = setTimeout(() => void run(), 50);
    return () => clearTimeout(id);
  }, [api, options.autoScan, tooShort, run]);

  // Document highlights: engine offsets of the scanned text -> editor layer (only while the text is unchanged).
  useEffect(() => {
    if (!api) return;
    if (!scan?.result || changed) {
      api.clearLayer(LAYER);
      return;
    }
    const f = codePointToUtf16(scan.text);
    const list = marks ?? [];
    api.setLayer(
      LAYER,
      list.map((m, i) => ({
        id: m.id ?? `m-${i}`,
        start: f(m.start),
        end: f(m.end),
        style: [m.color ? `background-color:${m.color};` : "", m.underline ? `border-bottom:2px solid ${m.underline};` : ""].join(""),
        title: m.label,
      })),
    );
  }, [api, scan, marks, changed]);

  useEffect(() => {
    onLayerClick(LAYER, (id) => setActiveMarkId(id));
    return () => onLayerClick(LAYER, null);
  }, [onLayerClick]);

  const ctx: ResultTabContext | null = useMemo(() => {
    if (!scan?.result) return null;
    return {
      text: scan.text,
      currentText: text,
      result: scan.result,
      setMarks: (m) => setMarks(m),
      focusRange: (start, end, scroll = "always") => {
        if (changed && scroll === "always") toast({ kind: "info", message: NO_HIGHLIGHT });
        if (!api || changed || !mayScroll(scroll)) return;
        const f = codePointToUtf16(scan.text);
        api.focusRange(f(start), f(end), { select: false });
      },
      setTab: (k) => {
        if (k === "feedback") setTab("review");
      },
      activeMarkId,
      setActiveMarkId,
    };
  }, [scan, text, api, changed, activeMarkId, setTab, toast]);

  if (!scan || (scan.status === "error" && !scan.result)) {
    return (
      <div className="flex flex-col gap-4 px-5 py-6 sm:px-6" data-active={active || undefined}>
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-ai-75">
            <DetectorRingIcon className="size-5" />
          </span>
          <div>
            <h2 className="text-[18px] font-semibold leading-7 text-ink">AI scan</h2>
            <p className="text-[13px] text-muted">Check this document with the GPTHero detector.</p>
          </div>
        </div>
        <p className="text-[14px] leading-6 text-muted">
          The scan scores every sentence and the whole text, and runs {isHostedClient() ? "on GPTHero's detector through publik" : "on this computer"}. Edit the document, then re-scan to see how the
          result changes.
        </p>
        {scan?.error ? <p className="text-[13px] font-semibold text-red-500">{scan.error}</p> : null}
        <Button variant="dark" size="lg" arrow onClick={() => void run()} disabled={tooShort || !api}>
          Scan for AI
        </Button>
        {tooShort ? (
          <p className="text-[12px] font-semibold text-red-500">
            Enter at least {MIN_CHARS} characters and {MIN_WORDS} words ({text.trim().length} characters, {words} words now).
          </p>
        ) : null}
        <PlayRow onClick={() => setTab("replay")} />
      </div>
    );
  }

  if (scan.status === "running") {
    return (
      <div className="flex items-center gap-2 px-6 py-10 text-[14px] text-muted" aria-busy="true">
        <Loader2 className="size-4 animate-spin" /> Scanning {scan.text.trim().split(/\s+/).length} words…
      </div>
    );
  }

  return (
    <div className="flex flex-col" data-active={active || undefined}>
      {changed ? (
        <div className="flex items-center gap-3 border-b border-line bg-ai-75 px-6 py-3">
          <p className="flex-1 text-[12px] leading-5 text-ai-700">The text changed since this scan, so the highlights are hidden.</p>
          <Button variant="dark" size="sm" onClick={() => void run()} disabled={tooShort} icon={<RefreshCw className="size-3.5" />}>
            Re-scan
          </Button>
        </div>
      ) : null}
      {ctx ? <AiTab ctx={ctx} segments={PACKAGE_AI_SEGMENTS} /> : null}
      <div className="px-6 pb-6">
        <PlayRow onClick={() => setTab("replay")} />
      </div>
    </div>
  );
}

function PlayRow({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2 flex w-full items-center gap-3 rounded-full border border-line bg-white px-4 py-2.5 text-left text-[14px] font-medium text-ink hover:bg-gray-50 focus-ring"
    >
      <span className="flex size-6 items-center justify-center rounded-full border border-line">
        <Play className="size-3 fill-current" />
      </span>
      Play writing report
    </button>
  );
}
