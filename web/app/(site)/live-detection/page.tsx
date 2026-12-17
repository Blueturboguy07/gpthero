import type { Metadata } from "next";
import { LiveTool } from "@/components/site-interactive/live-tool";
import { LiveFeatures } from "@/components/site-interactive/live-features";
import { FaqBlock } from "@/components/site/blocks/faq-block";
import { AnnouncementBar } from "@/components/site/announcement-bar";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: "Live Detection",
  description: "Check lectures, calls and videos for AI as they happen. Speech is transcribed in your browser.",
};

const FAQ = [
  { q: "What is Live Detection?", a: "Live Detection turns speech into text while you listen and scans the transcript for AI. It works with a shared browser tab, your microphone or an audio file." },
  { q: "What can I listen to?", a: "A lecture, a meeting, a video or a podcast in a browser tab, or a room through your microphone. Speech that was read from an AI-written script is the case it finds best." },
  { q: "Which browsers and devices does it work on?", a: "Tab audio needs desktop Chrome or Edge. The microphone and audio file options work in most current browsers. The speech model runs on your CPU, so an older laptop may transcribe slower than real time." },
  { q: "How often is the transcript checked?", a: "GPTHero runs a scan each time 850 new characters of speech arrive. It needs at least 250 characters for the first scan. Press Scan Now to check at any time." },
  { q: "What happens to the audio and the transcript?", a: (isHosted() ? "Audio is never uploaded and never saved. The transcript goes to GPTHero's detector through the publik API for scoring. A finished session stays in this browser tab until you close the tab or start a new session." : "Audio is never uploaded and never saved. The transcript goes to the GPTHero engine on your own computer for scoring. A finished session stays in this browser tab until you close the tab or start a new session.") },
  { q: "Do I need an account?", a: (isHosted() ? "Yes. The hosted version needs a publik account: sign in with publik to score a session. A session is not added to your dashboard scans." : "No. GPTHero has no accounts. A session is not added to your dashboard scans.") },
  { q: "Does anything download?", a: (isHosted() ? "Yes, on first use. The speech model (about 40 MB) downloads once from Hugging Face, and its runtime from the jsDelivr CDN. Your browser keeps both. Your audio stays in this browser." : "Yes, on first use. The speech model (about 40 MB) downloads once from Hugging Face, and its runtime from the jsDelivr CDN. Your browser keeps both. Your audio stays on this computer.") },
];

export default function Page() {
  return (
    <>
      <AnnouncementBar />
      <section className="container-page pt-16 text-center md:pt-[86px]">
        <h1 className="text-[30px] font-medium leading-[1.25] tracking-[-1px] text-ink md:text-[36px] md:leading-[45px]">
          Detect AI <span className="rounded bg-green-75 px-2 text-green-500">in live speech</span> with GPTHero
        </h1>
        <p className="mx-auto mt-5 max-w-[540px] text-[18px] leading-6 text-muted">
          Check lectures, meetings and videos for AI as they happen, right in your browser.
        </p>
        <a href="#live-tool" className="mt-8 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-white hover:bg-gray-600">
          Try Live Detection
        </a>
      </section>
      <section className="container-page mt-12">
        <div className="mx-auto max-w-[1120px]">
          <LiveTool />
        </div>
      </section>
      <LiveFeatures />
      <FaqBlock title={<>FAQs about<br />Live Detection</>} lead="Everything you need to know about checking speech for AI." items={FAQ} />
    </>
  );
}
