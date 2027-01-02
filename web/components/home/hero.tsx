import { ScannerCard } from "@/components/scan/scanner-card";
import { BENCH } from "@/lib/site-pages/benchmark";
import { isHosted } from "@/lib/publik/hosted";

const STATS = [
  { value: BENCH.auroc, label: "Benchmark AUROC" },
  { value: "11K+", label: "Texts tested" },
  { value: "<1%", label: "False alarms at high confidence" },
];

/** Home hero: headline, subtitle, stats; scanner card on the right. */
export function HomeHero() {
  return (
    <section className="container-page">
      <div className="flex flex-col gap-8 pb-16 pt-8 sm:pt-12 lg:min-h-[651px] lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:pb-[60px] lg:pt-20">
        <div className="max-w-[598px] lg:self-center">
          <h1 className="text-[32px] font-normal leading-[1] tracking-[-1.5px] text-ink sm:text-[38px] lg:text-[42px] xl:text-hero 2xl:text-[48px]">
            <span className="block">The open AI detector</span>
            <span className="mt-1 inline-block bg-green-75 px-1.5 font-semibold text-green-500">that shows its work.</span>
          </h1>
          <p className="mt-6 hidden max-w-[580px] text-body-lg-tight text-muted sm:block">
            GPTHero finds text written by ChatGPT, Claude, Gemini and other models, explains each sentence, and checks sources and{" "}
            {isHosted() ? "writing quality." : "writing quality on your own computer."}
          </p>
          <dl className="mt-6 hidden items-stretch sm:flex">
            {STATS.map((s, i) => (
              <div key={s.label} className={i ? "border-l border-line pl-5 pr-8" : "pr-8"}>
                <dt className="sr-only">{s.label}</dt>
                <dd className="text-[20px] font-medium leading-7 text-ink">{s.value}</dd>
                <dd className="text-[14px] leading-6 text-muted">{s.label}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 hidden text-[12px] leading-4 text-muted sm:block">
            &lt;1%: on our benchmark, not held out. The thresholds were set on the same texts.
          </p>
        </div>
        <ScannerCard className="lg:w-[550px] xl:w-[580px] 3xl:w-[630px] lg:shrink-0" />
      </div>
    </section>
  );
}
