import type { Metadata } from "next";
import Link from "next/link";
import { Cpu, Lock, ShieldCheck } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { CheckRow, CodeCard, K, S, C } from "@/components/site-pages/kit";
import { BENCH } from "@/lib/site-pages/benchmark";
import { isHosted } from "@/lib/publik/hosted";
import { BUG_REPORT_URL } from "@/components/site/nav";

export const metadata: Metadata = isHosted()
  ? {
      title: "What it costs",
      description: "The hosted version of GPTHero bills each scan by compute seconds through publik. The open-source app that you run yourself is free.",
    }
  : {
      title: "Free and open source",
      description: "GPTHero is free and open source. It has no accounts and no payments. This page lists what the build includes.",
    };

const TRUST = [
  { icon: Lock, text: <>Runs <b>on your own computer</b></> },
  { icon: Cpu, text: <>Open detector: <b>AUROC {BENCH.auroc}</b> on our benchmark</> },
  { icon: ShieldCheck, text: <>No account and <b>no tracking</b></> },
];

const INCLUDED = [
  "AI detector with a verdict for the whole text, each paragraph and each sentence. The model runs on this computer.",
  "File upload for TXT, MD, PDF and DOCX files.",
  "Dashboard with scan history and folders, saved in a file on the computer that runs GPTHero.",
  "Plagiarism check: searches the open web for copied passages.",
  "Humanizer: rewrites a text that the AI detector flagged, then scans the new text again.",
  "Expert Feedback: rubric reviews from a language model on this computer.",
  "Grammar check in the browser, with an optional second pass on a local language model.",
  "AI vocabulary list and an editor that marks overused AI words.",
  "Writing Replay: records how a document was written and plays it back.",
  "Live Detection: speech to text in the browser, then an AI scan.",
  "AI Vision: the share of AI-written posts in a small public sample.",
  "Local HTTP API, with a batch call for up to 20 texts.",
];

export default function Page() {
  if (isHosted()) return <HostedPricing />;
  return (
    <>
      <div className="bg-sand">
        <section className="container-page py-16 md:pt-24">
          <h1 className="text-center text-[26px] font-semibold leading-[30px] tracking-[-0.5px] text-ink md:text-page-h1">Free and open source</h1>
          <p className="mx-auto mt-4 max-w-[640px] text-center text-body-lg text-muted">
            GPTHero has no plans, no accounts and no payments. You run it on your own computer, and every feature is open to you.
          </p>
          <div className="mx-auto mt-10 max-w-[760px] rounded-lg border-2 border-line bg-white p-6 shadow-[0_4px_6px_-1px_rgba(0,0,0,.1),0_2px_4px_-2px_rgba(0,0,0,.1)] md:p-8">
            <h2 className="text-[16px] font-medium uppercase leading-6 tracking-[0.15px] text-ink">What this build includes</h2>
            <ul className="mt-5 grid gap-[15px] md:grid-cols-2 md:gap-x-8">
              {INCLUDED.map((f) => (
                <CheckRow key={f}>{f}</CheckRow>
              ))}
            </ul>
            <p className="mt-6 border-t border-[#D9D9D9] pt-4 text-body-sm text-muted">
              Each scan takes 250 to 60,000 characters. Nothing counts your words against a limit. Some features call public
              services: the{" "}
              <Link href="/privacy-policy" className="underline">privacy policy</Link> lists them.
            </p>
          </div>
        </section>
        <div className="container-page flex flex-wrap items-center justify-center gap-3 pb-16">
          {TRUST.map((t, i) => (
            <span key={i} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-caption text-ink shadow-depth0">
              <t.icon className="size-4 text-blue-500" strokeWidth={1.75} />
              {t.text}
            </span>
          ))}
        </div>
      </div>
      <section className="container-page py-16 md:py-24">
        <div className="mx-auto grid max-w-[900px] items-center gap-10 md:grid-cols-2">
          <div>
            <h2 className="text-title-xl text-ink">API for developers</h2>
            <p className="mt-3 text-body-lg text-muted">
              The GPTHero engine is a small HTTP service. Send text, get back a score per document and per sentence. Call it from any
              language that can make a web request.
            </p>
            <div className="mt-6 flex gap-3">
              <ButtonLink href="/developers" variant="dark" size="md">View API docs</ButtonLink>
              <ButtonLink href={BUG_REPORT_URL} variant="white" size="md">Report a bug</ButtonLink>
            </div>
          </div>
          <CodeCard label="curl example">
            <C>$ </C>curl --request POST{"\n"}
            {"  "}--url http://127.0.0.1:8787/v1/detect{"\n"}
            {"  "}--header <S>{"'Content-Type: application/json'"}</S>{"\n"}
            {"  "}--data <S>{"'{"}</S>{"\n"}
            {"    "}<K>{'"text"'}</K>: <S>{'"Your text, 250+ characters"'}</S>{"\n"}
            {"  "}<S>{"}'"}</S>
          </CodeCard>
        </div>
      </section>
    </>
  );
}

// The hosted version: what publik bills. No plan cards: publik shows its plans in its own sign-in frame.
const COSTS = [
  "An AI scan is billed by the compute seconds that it uses, through publik. A short text uses less than a long text.",
  "The humanizer uses the most. It rewrites your text and checks it, again and again, in up to 10 rounds. After round 3 it asks you before it goes on. A long text uses more than a short text. You can stop it at any time and keep the last version.",
  "Features with a language model (grammar check, Expert Feedback, the claim check, chat about a text) are billed by the tokens that they use, through publik.",
  "publik takes the money from your publik balance or plan. Sign in with publik to see your balance and the plans.",
  "The open-source app that you run on your own computer is free.",
];

function HostedPricing() {
  return (
    <div className="bg-sand">
      <section className="container-page py-16 md:pt-24">
        <h1 className="text-center text-[26px] font-semibold leading-[30px] tracking-[-0.5px] text-ink md:text-page-h1">What it costs</h1>
        <div className="mx-auto mt-10 max-w-[640px] rounded-lg border-2 border-line bg-white p-6 md:p-8" data-testid="hosted-costs">
          <ul className="grid gap-[15px]">
            {COSTS.map((f) => (
              <CheckRow key={f}>{f}</CheckRow>
            ))}
          </ul>
          <p className="mt-6 border-t border-[#D9D9D9] pt-4 text-body-sm text-muted">
            Each scan takes 250 to 60,000 characters. The{" "}
            <Link href="/privacy-policy" className="underline">privacy policy</Link> says where your text goes.
          </p>
        </div>
      </section>
    </div>
  );
}
