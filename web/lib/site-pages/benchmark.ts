// Headline numbers of the open benchmark. Pages import them from here so that the copy never drifts
// from research-data.json (made from ai-detector-eval/results/analysis-final.txt).
import data from "./research-data.json";

const V = data.detectors.find((d) => d.name === "Vanguard")!;
/** Position of Vanguard in every per-detector list of research-data.json. */
const COL = Object.keys(data.columns).indexOf("vanguard");

const strict = data.fprByTypeStrict as Record<string, (number | null)[]>;
const byModel = data.tprByModel as Record<string, (number | null)[]>;

export const BENCH = {
  /** AUROC of Vanguard, as text with three decimals ("0.958"). */
  auroc: V.auroc.toFixed(3),
  tpr1: V.tpr1,
  human: data.counts.human,
  ai: data.counts.ai,
  total: data.counts.human + data.counts.ai,
  models: data.counts.models,
  textTypes: Object.keys(data.fprByTypeStrict).length,
  weakestModel: V.weakest,
  /** Share of AI texts from the weakest model that Vanguard finds at 1% false positives. */
  weakestTpr1: byModel[V.weakest]?.[COL] ?? null,
  /** False alarms of Vanguard at the strict threshold, per text type. */
  strictFpr: (type: string) => strict[type]?.[COL] ?? null,
};

export const fmtCount = (n: number) => n.toLocaleString("en-US");
