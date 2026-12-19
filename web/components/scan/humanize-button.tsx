"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { engineFetch, errorMessage } from "@/lib/scan/engine";
import { startScan } from "@/lib/scan/store";
import { EngineError } from "@/lib/scan/types";

interface HumanizeAnswer {
  text: string;
  changed: boolean;
  before: { ai_probability: number };
  after: { ai_probability: number };
}

/**
 * "Humanize this text": shown right below the AI rating when the result is AI.
 * The engine rewrites the text (POST humanizer/humanize), then the new text gets a normal scan and its
 * result opens at /scan. `scanId` links the new scan to the one it came from.
 */
export function HumanizeButton({ text, scanId }: { text: string; scanId?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await engineFetch<HumanizeAnswer>("humanizer/humanize", { json: { text } });
      if (!r.changed || !r.text.trim()) {
        toast({ kind: "info", message: "GPTHero found no rewrite that reads more human. The text is not changed." });
        return;
      }
      const title = r.text.trim().split(/\s+/).slice(0, 6).join(" ");
      void startScan({ text: r.text, kind: "humanizer", title, parentId: scanId });
      router.push("/scan");
    } catch (e) {
      // A publik answer (sign-in, no credit) already shows its own notice.
      const quiet = e instanceof EngineError && ["sign_in_required", "insufficient_credit", "publik_unreachable"].includes(e.code);
      if (!quiet) toast({ kind: "error", message: errorMessage(e), action: { label: "Try again", onClick: () => void run() } });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Button
        data-testid="humanize-button"
        variant="dark"
        size="md"
        onClick={run}
        loading={busy}
        icon={busy ? undefined : <Wand2 className="size-4" strokeWidth={1.75} aria-hidden />}
      >
        {busy ? "Humanizing" : "Humanize this text"}
      </Button>
    </div>
  );
}
