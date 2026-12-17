import { cn } from "@/lib/cn";
import { isHosted } from "@/lib/publik/hosted";

// Use-case cards in the testimonial-marquee layout. These are statements about
// the product for each audience, not quotes from real people.
const ROW1 = [
  { who: "Teachers", ctx: "Grading take-home essays", text: "See which paragraphs read as AI before a conversation with a student, with the sentences that drove the score." },
  { who: "Students", ctx: "Before submitting work", text: "Check your own draft, find the sentences that sound generic, and rewrite them in your own voice." },
  { who: "Editors", ctx: "Reviewing pitches", text: "Scan a pitch in seconds and spot the parts that read like a template, without sending it to a third party." },
  { who: "Researchers", ctx: "Studying detection", text: "Every threshold and benchmark score is on the research page, with the method and the limits." },
  { who: "Recruiters", ctx: "Reading cover letters", text: "Separate a templated cover letter from one that a person wrote, and keep candidate data on your machine." },
];
const ROW2 = [
  { who: "Writers", ctx: "Proving authorship", text: "Record how a draft grows with Writing Replay and share a report that shows your process." },
  { who: "Schools", ctx: "Setting policy", text: (isHosted() ? "Run the open-source GPTHero on school hardware, so that student text stays in the building." : "Run GPTHero on school hardware. No accounts, no tracking and no student text leaves the building.") },
  { who: "Developers", ctx: "Building on the API", text: (isHosted() ? "Call the detector over HTTP with publik's /api/v1/detect: one request returns the verdict, sentence scores and text statistics." : "Call the local engine over HTTP: one request returns the verdict, sentence scores and text statistics.") },
  { who: "Journalists", ctx: "Checking sources", text: "Verify references and claims against open scholarly indexes before you quote them." },
  { who: "Moderators", ctx: "Reviewing posts", text: "Check long posts for AI text in bulk and read the uncertain cases yourself." },
];

function Card({ who, ctx, text }: { who: string; ctx: string; text: string }) {
  return (
    <figure className="flex h-[208px] w-[320px] shrink-0 flex-col gap-3 rounded-2xl border border-hairline bg-white p-5">
      <figcaption className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-lg bg-gray-75 text-[12px] font-semibold text-ink">{who.slice(0, 2).toUpperCase()}</span>
        <span>
          <span className="block text-[14px] font-semibold leading-5 text-ink">{who}</span>
          <span className="block text-caption text-muted">{ctx}</span>
        </span>
      </figcaption>
      <p className="text-[14px] leading-5 text-ink">{text}</p>
    </figure>
  );
}

function Row({ items, reverse }: { items: typeof ROW1; reverse?: boolean }) {
  return (
    <div className="group relative overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
      <div
        className={cn("flex w-max gap-5 py-1 group-hover:[animation-play-state:paused] motion-reduce:animate-none", reverse && "[animation-direction:reverse]")}
        style={{ animation: "marquee 50s linear infinite", animationDirection: reverse ? "reverse" : "normal" }}
      >
        {[...items, ...items].map((c, i) => (
          <Card key={i} {...c} />
        ))}
      </div>
    </div>
  );
}

/** TestimonialMarquee layout with use-case statements (home section 7). */
export function UseCaseMarquee() {
  return (
    <section className="py-16 md:py-20">
      <div className="container-page text-center">
        <h2 className="text-headline text-black md:text-display">Built for the work that matters most</h2>
        <p className="mt-3 text-body-lg text-muted md:text-body-xl">What GPTHero does for teachers, students and writers</p>
      </div>
      <div className="mt-10 hidden flex-col gap-5 sm:flex">
        <Row items={ROW1} />
        <Row items={ROW2} reverse />
      </div>
      <div className="container-page mt-8 flex flex-col items-center gap-4 sm:hidden">
        {ROW1.slice(0, 4).map((c) => (
          <Card key={c.who} {...c} />
        ))}
      </div>
    </section>
  );
}
