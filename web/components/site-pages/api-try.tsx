"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useHosted } from "@/components/publik/publik-provider";
import { handlePublikError, requireSignIn, spending } from "@/lib/publik/client";

const SAMPLE =
  "The committee reviewed the proposal carefully and decided that the budget for the new library wing should be approved after a second round of public comments, which will be held in the spring. Several residents raised concerns about parking, noise and the removal of two old trees near the entrance, and the architects promised to revise the plan.";

/** Live request box: sends text to /api/engine/detect (the engine proxy) and shows the JSON. */
export function ApiTry() {
  const [text, setText] = useState(SAMPLE);
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const hosted = useHosted();
  async function run() {
    if (!(await requireSignIn())) return;
    setBusy(true);
    setOut("");
    try {
      const r = await spending(() => fetch("/api/engine/detect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, options: { sentences: false, paragraphs: false, stats: false } }) }));
      const j = await r.json();
      if (!r.ok) handlePublikError(r.status, j?.error?.code, j?.error?.message, true);
      setOut(`HTTP ${r.status}\n` + JSON.stringify(j, null, 2));
    } catch (e) {
      setOut("The engine is not reachable: " + String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <h3 className="text-title-md text-ink">Try the API</h3>
      <p className="mt-1 text-body-sm text-muted">
        {hosted
          ? "This sends a real request to GPTHero's detector through the publik API. It is billed to your publik balance."
          : "This sends a real request to the engine on this machine."}
      </p>
      <textarea aria-label="Text to send" value={text} onChange={(e) => setText(e.target.value)} rows={5} className="mt-3 w-full rounded-lg border border-line p-3 text-[13px] outline-none focus:border-ink" />
      <div className="mt-3 flex items-center gap-3">
        <Button variant="dark" size="sm" onClick={run} loading={busy}>Send request</Button>
        <span className="text-caption text-muted">{text.length} characters</span>
      </div>
      {out ? <pre data-testid="api-out" className="mt-3 max-h-64 overflow-auto rounded-lg bg-gray-700 p-3 font-mono text-[12px] leading-5 text-gray-75">{out}</pre> : null}
    </div>
  );
}
