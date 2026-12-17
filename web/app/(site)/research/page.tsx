import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { CodeCard } from "@/components/site-pages/kit";
import { ResearchTables } from "@/components/site-pages/research-tables";
import data from "@/lib/site-pages/research-data.json";
import { BENCH } from "@/lib/site-pages/benchmark";

export const metadata: Metadata = { title: "Research", description: "The open GPTHero benchmark: 12 detectors, 20 language models, 14 text types." };

const V = data.detectors.find((d) => d.name === "Vanguard")!;
const REWRITE = (data.tprByStyle as Record<string, (number | null)[]>).rewrite[1];
const pct = (v: number | null) => (v == null ? "-" : `${v.toFixed(1)}%`);

export default function Page() {
  const stats = [
    { n: V.auroc.toFixed(3), l: "AUROC, Vanguard" },
    { n: `${V.tpr1}%`, l: "AI texts found at 1% false positives" },
    { n: `${REWRITE}%`, l: "same, when AI text is a rewrite of human text" },
    { n: data.counts.human.toLocaleString("en-US"), l: "human texts" },
    { n: data.counts.ai.toLocaleString("en-US"), l: `AI texts from ${data.counts.models} models` },
  ];
  return (
    <>
      <section className="container-page pt-16 md:pt-24">
        <div className="grid items-center gap-8 lg:grid-cols-2">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-[1px] text-blue-500">Open benchmark</p>
            <h1 className="mt-2 text-[32px] font-semibold leading-10 tracking-[-1px] text-ink md:text-[36px] md:leading-[44px]">How well do AI text detectors work?</h1>
            <p className="mt-4 max-w-[520px] text-body-lg text-muted">We tested 12 detectors on {data.counts.human.toLocaleString("en-US")} human texts and {data.counts.ai.toLocaleString("en-US")} texts from {data.counts.models} language models. The tables on this page hold every summary number of that run.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href="#detectors" variant="dark" arrow>See the ranking</ButtonLink>
              <ButtonLink href="/how-it-works" variant="white">How it works</ButtonLink>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3">
            {stats.map((s, i) => (
              <div key={s.l} className={"rounded-2xl border border-line bg-white p-5 " + (i === 0 ? "col-span-2" : "")}>
                <dt className="sr-only">{s.l}</dt>
                <dd><span className="block text-[32px] font-semibold leading-10 tracking-[-1px] text-ink">{s.n}</span><span className="text-body-sm text-muted">{s.l}</span></dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="detectors" className="container-page scroll-mt-24 py-16">
        <h2 className="text-title-xl text-ink">Ranking of detectors</h2>
        <p className="mt-2 max-w-[680px] text-body-md text-muted">AUROC measures how well a score separates human from AI text (1.0 is perfect, 0.5 is a coin flip). TPR@1 is the share of AI texts found when only 1% of human texts are flagged. The default columns use the threshold that each detector ships with.</p>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[820px] text-left text-body-md" data-testid="ranking">
            <thead className="border-b border-line text-label-md text-ink"><tr>
              {["Detector", "AUROC", "TPR@1%", "TPR@5%", "Mean AUROC per model", "Default FPR", "Default TPR", "Weakest model"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}
            </tr></thead>
            <tbody>
              {data.detectors.map((d) => (
                <tr key={d.name} className={"border-b border-gray-75 last:border-0 " + (d.name === "Vanguard" ? "bg-green-50 font-medium" : "")}>
                  <td className="p-3 text-ink">{d.name}</td>
                  <td className="p-3">{d.auroc.toFixed(3)}</td>
                  <td className="p-3">{d.tpr1.toFixed(1)}%</td>
                  <td className="p-3">{d.tpr5.toFixed(1)}%</td>
                  <td className="p-3">{d.mauroc.toFixed(3)}</td>
                  <td className="p-3">{d.defFpr == null ? "-" : `${d.defFpr}%`}</td>
                  <td className="p-3">{d.defTpr == null ? "-" : `${d.defTpr}%`}</td>
                  <td className="p-3 font-mono text-[12px] text-muted">{d.weakest}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-caption text-muted">Likelihood-based detectors (Binoculars, Fast-DetectGPT, Likelihood, Log-rank) ran on a 2,800 human / 3,688 AI subset because of their cost, and have no default threshold.</p>
      </section>

      <section className="bg-white py-16">
        <div className="container-page">
          <h2 className="text-title-xl text-ink">Explore the results</h2>
          <p className="mt-2 max-w-[680px] text-body-md text-muted">Pick a table and a detector. Bars show percentages of texts.</p>
          <div className="mt-6"><ResearchTables /></div>
        </div>
      </section>

      <section className="container-page grid gap-10 py-16 md:grid-cols-2">
        <div>
          <h2 className="text-title-xl text-ink">What the numbers say</h2>
          <ul className="mt-4 flex list-disc flex-col gap-3 pl-5 text-body-md text-muted">
            <li>Vanguard is the strongest open detector in this test, at AUROC {V.auroc.toFixed(3)} and {V.tpr1}% of AI texts found at 1% false positives.</li>
            <li>Rewritten text is the weak spot. When a model paraphrases human text, Vanguard finds {REWRITE}% at the same false-positive rate.</li>
            <li>Formal native-English essays and poetry produce the most false alarms at the strict threshold ({pct(BENCH.strictFpr("essays_native"))} and {pct(BENCH.strictFpr("poetry"))}).</li>
            <li>At the default threshold, Vanguard flags {V.defFpr}% of human texts. GPTHero uses a calibrated map and a mixed class to lower the harm of this.</li>
            <li>The weakest model for Vanguard is {V.weakest}, at {pct(BENCH.weakestTpr1)} found at 1% false positives.</li>
          </ul>
        </div>
        <div>
          <h2 className="text-title-xl text-ink">Method</h2>
          <p className="mt-4 text-body-md text-muted">Human texts come from 14 text types (news, wiki, abstracts, fiction, forum posts, emails, essays by native and second-language writers, and more). AI texts were written by {data.counts.models} models in six prompt styles: plain, persona, casual, humanlike, continue and rewrite. Every detector scored every text. We fixed one threshold per detector so that 1% of human texts are flagged, and counted the AI texts above it.</p>
          <p className="mt-3 text-body-md text-muted">The test scripts and the raw texts are not public yet. The numbers on this page come from the summary file of the run (<code className="font-mono text-[13px]">results/analysis-final.txt</code>).</p>
          <CodeCard className="mt-4" label="citation">{`@misc{gpthero-benchmark-2026,
  title  = {GPTHero open benchmark of AI-text detectors},
  year   = {2026},
  note   = {12 detectors, 20 language models, 14 text types}
}`}</CodeCard>
        </div>
      </section>
    </>
  );
}
