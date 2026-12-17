import type { Metadata } from "next";
import { FeatureRow } from "@/components/site/blocks/feature-row";
import { ButtonLink } from "@/components/ui/button";
import { ScanMock } from "@/components/site-pages/mocks";
import { ArrowRight } from "lucide-react";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = { title: "Team" };

const AREAS = [
  { i: "DT", t: "Detector", d: "Vanguard, an open ModernBERT model (MIT license), is the scoring core." },
  { i: "EN", t: "Engine", d: "A FastAPI service for verdicts, sentences, paragraphs and statistics." },
  { i: "WA", t: "Web app", d: "Next.js pages, the scanner and the result workspace." },
  { i: "BM", t: "Benchmark", d: "12 detectors on 20 language models. Every score is on the research page." },
  { i: "WS", t: "Writing tools", d: (isHosted() ? "Grammar, vocabulary, feedback and writing replay with language models." : "Grammar, vocabulary, feedback and writing replay on local models.") },
  { i: "SC", t: "Source checks", d: "Plagiarism and citation checks with open search tools." },
  { i: "DC", t: "Docs", d: "Guides for running one server for a class or a company." },
  { i: "YO", t: "You", d: "GPTHero is open source. Open an issue or send a patch." },
];

/** Own line drawing: a test strip in a glass, drawn with simple strokes. */
function MissionArt() {
  return (
    <svg viewBox="0 0 360 420" className="mx-auto hidden h-[470px] w-[400px] md:block" fill="none" stroke="#5b8def" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M90 150 L110 380 Q112 396 128 396 L232 396 Q248 396 250 380 L270 150" />
      <path d="M84 150 L276 150" />
      <path d="M102 250 Q140 238 180 250 T258 250" strokeDasharray="2 8" />
      <rect x="156" y="40" width="48" height="300" rx="10" transform="rotate(8 180 190)" />
      <path d="M168 230 L208 236 M166 262 L206 268 M163 294 L203 300" transform="rotate(8 180 190)" opacity=".6" />
      <circle cx="120" cy="330" r="6" /><circle cx="226" cy="300" r="4" /><circle cx="140" cy="290" r="3" /><circle cx="214" cy="350" r="5" />
      <path d="M60 404 Q180 420 300 404" strokeDasharray="1 7" />
      <path d="M40 90 l10 -10 M300 70 l12 -6 M318 120 l10 4 M30 150 l-12 2" />
    </svg>
  );
}

export default function Page() {
  return (
    <>
      <section className="-mt-6 bg-[linear-gradient(180deg,#f8f4ea_0%,#eef0f4_55%,#e6ebf7_100%)] md:-mt-10">
        <div className="mx-auto grid max-w-[1120px] items-center gap-10 px-6 pb-16 pt-20 md:min-h-[667px] md:pt-10 md:grid-cols-[minmax(0,1fr)_400px] md:pb-0">
          <div>
            <p className="text-[16px] font-medium text-muted">Our mission at GPTHero.</p>
            <h1 className="mt-3 text-[32px] font-semibold leading-10 tracking-[-1px] text-ink md:text-[36px] md:leading-[44px]">
              Keep AI checks honest<span className="text-[#5b8def]">*</span>
            </h1>
            <p className="mt-2 text-[22px] font-medium text-[#5b8def]">*and open to everyone</p>
            <p className="mt-5 max-w-[640px] text-[15px] leading-6 text-ink">
              GPTHero is a community project. It brings an open AI-text detector, honest numbers and a clean app together, so anyone can run it and check it.
            </p>
            <ButtonLink href="/contact-us" variant="dark" className="mt-8 rounded-md! px-6">
              Help build GPTHero <ArrowRight className="size-5" />
            </ButtonLink>
          </div>
          <MissionArt />
        </div>
      </section>
      <section className="bg-[linear-gradient(135deg,#3d5f8f,#6d8fc9_55%,#9fb7e0)] px-6 py-16 md:py-24">
        <div className="mx-auto max-w-[600px] rounded-2xl bg-white/80 p-8 shadow-depth2 backdrop-blur">
          <p className="text-[15px] font-medium text-muted">How the project works...</p>
          <p className="mt-3 text-[26px] font-semibold leading-8 text-ink">
            Every number is <span className="text-[#d0463b]">checkable.</span>
          </p>
          <p className="mt-3 text-[15px] leading-6 text-ink">
            The scores on this site come from our own benchmark. The research page lists the method, the models, the scores and the limits.
          </p>
        </div>
      </section>
      <section className="container-page py-12">
        <ul className="mx-auto grid max-w-[1000px] gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {AREAS.map((a) => (
            <li key={a.t} className="rounded-xl border border-line bg-white p-5 text-center">
              <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-mixed-100 text-title-md text-mixed-700">{a.i}</span>
              <h2 className="mt-3 text-title-md text-ink">{a.t}</h2>
              <p className="mt-1 text-body-sm text-muted">{a.d}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="container-page">
        <FeatureRow title="Our mission" text="Make AI detection open to inspection. Every number on this site comes from a benchmark that you can run, and every limit is written down." cta={{ label: "Read the research", href: "/research" }} media={<ScanMock />} />
      </section>
      <section className="container-page pb-20 text-center"><ButtonLink href="/contact-us" variant="dark">Contact us</ButtonLink></section>
    </>
  );
}
