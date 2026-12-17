import type { Metadata } from "next";
import { Puzzle } from "lucide-react";
import { FeatureRow } from "@/components/site/blocks/feature-row";
import { FaqBlock } from "@/components/site/blocks/faq-block";
import { ButtonLink } from "@/components/ui/button";
import { ExtensionMock, ReplayMock } from "@/components/site-pages/mocks";

export const metadata: Metadata = { title: "Browser extension" };

export default function Page() {
  return (
    <>
      <section className="bg-[linear-gradient(180deg,#e6ecfd_0%,#f6f5f1_100%)]">
        <div className="container-page flex flex-col items-center py-16 text-center md:py-24">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-white shadow-depth2"><Puzzle className="size-7 text-blue-500" /></span>
          <span className="mt-4 rounded-full bg-ai-100 px-3 py-1 text-label-sm text-ai-700" data-testid="ext-status">Coming later: not built yet</span>
          <h1 className="mt-4 max-w-[700px] text-[32px] font-bold leading-10 tracking-[-0.8px] text-strong md:text-[44px] md:leading-[52px]">Scan text on any page, right where you read it</h1>
          <p className="mt-4 max-w-[560px] text-body-lg text-muted">The GPTHero browser extension is planned. It will send selected text to your own GPTHero engine and show highlights in a side panel. No version exists yet.</p>
          <div className="mt-6 flex gap-3"><ButtonLink href="/" variant="dark">Use the web scanner now</ButtonLink><ButtonLink href="/developers" variant="white">Build on the API</ButtonLink></div>
        </div>
      </section>
      <section className="container-page">
        <FeatureRow title="Highlights inside the page" text="Select text on a page or in an editor and see the verdict and the marked sentences in a side panel." media={<ExtensionMock />} className="border-b border-gray-75" />
        <FeatureRow reverse title="Replay for your own documents" text="The extension will record typing history in supported editors, so you can share a replay as proof of your process." media={<ReplayMock />} />
      </section>
      <FaqBlock title="Extension FAQ" lead="What to expect from the extension." items={[
        { q: "Can I install it today?", a: "No. The extension is not built. The planned scope is on this page." },
        { q: "Where will the text go?", a: "Only to the GPTHero engine that you run. The extension will have no cloud service." },
        { q: "What can I use instead?", a: "Paste text into the web scanner, upload a file, or call the API from a script." },
      ]} />
    </>
  );
}
