import type { Metadata } from "next";
import { ArrowDown } from "lucide-react";
import { DotStory } from "@/components/site-interactive/dot-story";
import { Quiz } from "@/components/site-interactive/quiz";

export const metadata: Metadata = {
  title: "How AI detection works",
  description: "An interactive walkthrough of how a detector tells human and AI writing apart, using real scores.",
};

export default function Page() {
  return (
    <div className="-mb-px bg-[#030712] text-white">
      <section className="flex flex-col items-center bg-[linear-gradient(180deg,#0a0f1e_0%,#111a31_70%,#030712_100%)] px-4 pb-24 pt-24 text-center md:pb-[120px] md:pt-[150px]">
        <h1 className="text-[40px] font-bold leading-none tracking-tight md:text-[60px]">How AI Detection Works</h1>
        <p className="mt-4 max-w-[680px] text-lg leading-7 text-gray-400">
          An interactive walkthrough of the ideas behind AI detection, from a pile of texts to one decision, built on real detector scores.
        </p>
        <a href="#story" className="mt-6 flex flex-col items-center gap-1 text-sm text-gray-400 hover:text-gray-200">
          Scroll to explore
          <ArrowDown className="size-5" />
        </a>
      </section>
      <div id="story">
        <DotStory />
      </div>
      <Quiz />
    </div>
  );
}
