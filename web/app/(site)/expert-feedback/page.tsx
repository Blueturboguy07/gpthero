import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Briefcase, Code, GraduationCap, Newspaper, School } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { FaqBlock, LogoStrip } from "@/components/site/blocks";
import { HandoffRedirect } from "@/components/writing-studio/landing/handoff-redirect";
import { GradeCard, HelpToggle, ReviewerMarquee, TryReviewCard } from "@/components/writing-studio/landing/expert-landing";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: "Expert Feedback",
  description: (isHosted() ? "Rubric scores, comments on the exact sentences and clear next steps for your draft, from reviewer templates and a language model." : "Rubric scores, comments on the exact sentences and clear next steps for your draft, from reviewer templates and a local model."),
};

const LIBRARY = [
  { icon: <GraduationCap />, title: "College applications", text: "Personal statements judged on story, reflection, voice and focus.", id: "college-essay", template: "College Admissions Essay" },
  { icon: <Briefcase />, title: "Resumes and cover letters", text: "Bullets with results, a clear fit to the role and a confident close.", id: "cover-letter", template: "Cover Letter" },
  { icon: <Newspaper />, title: "Blog posts", text: "A hook that holds, one clear point and a takeaway the reader can use.", id: "blog-post", template: "Blog Post" },
  { icon: <School />, title: "Teaching", text: "Lesson plans with measurable objectives, checks for understanding and timing.", id: "lesson-plan", template: "Lesson Plan" },
  { icon: <Code />, title: "Technical writing", text: "Guides and READMEs with exact steps, consistent terms and a clear audience.", id: "technical-writing", template: "Technical Documentation" },
  { icon: <BookOpen />, title: "Exam essays", text: "Timed argument, rhetorical analysis, synthesis and literary analysis rubrics.", id: "argument-essay", template: "Timed Argument Essay" },
];

const FAQ = [
  {
    q: "What is Expert Feedback and how does it work?",
    a: "You pick a reviewer template (or build your own) and paste a draft. A language model on the GPTHero server reads the draft with the template's rubric. It scores each criterion, quotes the sentences it comments on and lists the next steps.",
  },
  {
    q: "How is this different from a grammar check?",
    a: "The grammar check fixes words and sentences. Expert Feedback looks at content: does a cover letter fit the role, does an essay have a clear thesis, does a lab report support its conclusion.",
  },
  {
    q: "Who wrote the templates?",
    a: "The GPTHero project wrote them as plain rubrics for common document types. They describe a kind of document, not a person. You can read every criterion before you use a template, and change it in your own reviewer.",
  },
  {
    q: "How is the feedback structured?",
    a: "An overall score, a score and a short reason for each criterion, comments anchored to quotes from your text (strengths, issues and suggestions with a rewrite), and three to five next steps.",
  },
  {
    q: "Can I review several documents at once?",
    a: "Yes. On the grading page you choose one assignment, add up to 20 files or pasted texts and grade them in one run. The scores land in one table that you can export as a CSV file.",
  },
  {
    q: "Is my writing kept private?",
    a: (isHosted() ? "The model is reached through the publik API. Your text goes to the language model providers that publik uses. Saved custom reviewers stay on GPTHero's server for a while." : "The model runs with Ollama on the same computer as the GPTHero engine. Your text is not sent to an outside service. Saved custom reviewers stay in the local engine database."),
  },
  {
    q: "How accurate are the scores?",
    a: (isHosted() ? "They are a consistent first read, not a final grade. A language model can misjudge a criterion or miss context. Read the reasons and the quoted passages, and use your own judgment." : "They are a consistent first read, not a final grade. A local model can misjudge a criterion or miss context. Read the reasons and the quoted passages, and use your own judgment."),
  },
];

/** /expert-feedback: landing page for rubric reviews and grading. */
export default function ExpertFeedbackPage() {
  return (
    <>
      <HandoffRedirect to="/expert-feedback/review" />
      <section className="container-page pb-14 pt-16 text-center md:pb-16 md:pt-28">
        <p className="inline-flex items-center gap-2 text-[16px] text-muted">
          <span className="rounded bg-[#E1E7F8] px-2 py-0.5 text-[13px] font-semibold text-blue-600">NEW</span> Expert Feedback
        </p>
        <h1 className="mx-auto mt-4 max-w-[640px] text-[32px] font-semibold leading-[1.2] tracking-[-1px] text-gray-600 sm:text-[40px] sm:leading-[48px]">
          Feedback built on real rubrics, fitted to your draft
        </h1>
        <p className="mx-auto mt-5 max-w-[600px] text-body-md text-muted">
          Choose a reviewer for your kind of document and get scores, comments on the exact sentences and the next steps that matter most.
        </p>
        <ButtonLink href="#try" variant="dark" size="lg" className="mt-8">
          Try it now, free
        </ButtonLink>
      </section>

      <ReviewerMarquee />

      <section className="container-page py-16 md:py-24" id="try">
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <TryReviewCard />
          <div>
            <h2 className="text-[28px] font-semibold leading-9 tracking-[-0.6px] text-blue-800 md:text-[32px] md:leading-10">
              A rubric for each kind of document, applied the same way every time
            </h2>
            <p className="mt-4 max-w-[460px] text-body-md text-muted">
              Get scores, comments on the passages that matter and a short list of fixes, all tied to criteria that you can read and change.
            </p>
          </div>
        </div>
      </section>

      <section className="container-page pb-16 md:pb-24">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
          <div>
            <h2 className="text-[28px] font-semibold leading-9 tracking-[-0.6px] text-ink md:text-[32px] md:leading-10">
              Fair scores and useful comments on every paper
            </h2>
            <p className="mt-4 max-w-[460px] text-body-md text-muted">
              Describe a rubric or upload one, check the criteria, and grade a stack of papers with the same standard.
            </p>
            <ButtonLink href="/expert-feedback/grade" variant="soft" className="mt-6 bg-[#E1E7F8] text-blue-600">
              Try grading free
            </ButtonLink>
          </div>
          <GradeCard />
        </div>
      </section>

      <div className="bg-sand-dark">
        <LogoStrip label="Built on open work" />
      </div>

      <section className="bg-gradient-to-b from-[#E8EDF9] to-[#EEEAF6]">
        <div className="container-page py-16 md:py-24">
          <h2 className="text-center text-[26px] font-medium leading-9 text-ink md:text-[32px]">What Expert Feedback does for you</h2>
          <p className="mx-auto mt-3 max-w-[640px] text-center text-body-md text-muted">
            It reads your work, applies a clear rubric to score it and comments on the passages behind each score.
          </p>
          <div className="mt-10">
            <HelpToggle />
          </div>

          <h2 className="mt-24 text-center text-[24px] font-medium leading-8 text-ink md:text-[28px]">Browse the template library</h2>
          <ul className="mx-auto mt-10 grid max-w-[1080px] gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {LIBRARY.map((l) => (
              <li key={l.title}>
                <Link
                  href={`/expert-feedback/review?reviewer=${l.id}`}
                  className="flex h-full flex-col rounded-2xl border border-white/80 bg-white/60 p-6 text-center shadow-depth0 transition-shadow hover:shadow-depth2"
                >
                  <span className="mx-auto flex size-10 items-center justify-center rounded-xl bg-white text-ink shadow-depth0 [&_svg]:size-5">{l.icon}</span>
                  <h3 className="mt-3 text-[17px] font-medium text-ink">{l.title}</h3>
                  <p className="mt-2 flex-1 text-[14px] leading-6 text-muted">{l.text}</p>
                  <p className="mt-4 border-t border-line pt-3 text-left text-[13px] text-ink">
                    {l.template} <span className="text-muted">· template</span>
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <FaqBlock title={<>Questions about Expert Feedback</>} items={FAQ} />
    </>
  );
}
