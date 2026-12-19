"use client";

import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { engineStep, mockEnabled, mockStep, startRun, useHumanizerRun } from "@/lib/scan/humanizer-run";
import type { DocClass } from "@/lib/scan/types";
import { HumanizePanel } from "./humanize-panel";

/**
 * "Humanize this text": shown right below the AI rating when the result is AI.
 * The button starts a live humanizer run (lib/scan/humanizer-run.ts, docs/humanizer-steps.md): one engine step
 * per request (POST humanizer/step), each new version shows in the document pane. While the run exists, the live
 * panel replaces the button. At the end, "Scan this version" gives the selected version a normal scan at /scan.
 * `scanId` links that new scan to the one it came from.
 */
export function HumanizeButton({
  text,
  scanId,
  originalScan,
}: {
  text: string;
  scanId?: string;
  originalScan?: { ai_probability: number; class: DocClass };
}) {
  const run = useHumanizerRun();
  if (run && run.original === text) return <HumanizePanel run={run} />;

  const start = () => startRun({ original: text, scanId, originalScan, stepFn: mockEnabled() ? mockStep : engineStep });

  return (
    <div>
      <Button
        data-testid="humanize-button"
        variant="dark"
        size="md"
        onClick={start}
        icon={<Wand2 className="size-4" strokeWidth={1.75} aria-hidden />}
      >
        Humanize this text
      </Button>
    </div>
  );
}
