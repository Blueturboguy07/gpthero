import type { ScanExtensions } from "@/components/scan/types";
import { PlagiarismDocIcon, SourceSpiralIcon } from "@/components/scan/icons";
import { plagiarismKey } from "@/lib/source-check/store";
import { HallucinationPanel } from "./hallucination-tab";
import { PlagiarismPanel } from "./plagiarism-tab";

/**
 * Slot of the "source-check" package in the shared result view (/scan, the dashboard scan page,
 * /plagiarism-checker/scan and /hallucination-detector/scan). The source-check package owns this file.
 *
 * Rules: keep the export name and type. Import shared code from exact files
 * (for example "@/components/scan/types"), not from the "@/components/scan" barrel,
 * because the result view imports this file (an import cycle would load it half-ready).
 */
export const scanExtensions: ScanExtensions = {
  tabs: [
    {
      key: "plagiarism",
      label: "Plagiarism",
      icon: <PlagiarismDocIcon />,
      render: (ctx) => <PlagiarismPanel key={plagiarismKey(ctx.text)} ctx={ctx} />,
    },
    {
      key: "hallucination",
      label: "Hallucination",
      icon: <SourceSpiralIcon />,
      render: (ctx) => <HallucinationPanel key={`h-${plagiarismKey(ctx.text)}`} ctx={ctx} />,
    },
  ],
};
