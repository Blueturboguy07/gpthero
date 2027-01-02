import { GraduationCap, PenLine, Briefcase } from "lucide-react";
import type { Audience } from "@/components/site-pages/audience-page";
import { SHORT_FAQ } from "./faq-data";
import { isHosted } from "@/lib/publik/hosted";
import { REPO_URL } from "@/components/site/nav";

const hero = (Icon: typeof PenLine) => (
  <svg viewBox="0 0 360 260" className="w-full max-w-[420px]" role="img" aria-label="Line drawing of a desk with a page">
    <rect x="30" y="170" width="300" height="10" rx="5" fill="#dcdcdc" />
    <rect x="60" y="60" width="150" height="110" rx="8" fill="#fff" stroke="#3b3a3b" strokeWidth="2" />
    {[85, 105, 125, 145].map((y, i) => <line key={y} x1="78" x2={190 - i * 14} y1={y} y2={y} stroke="#bcbcbc" strokeWidth="3" strokeLinecap="round" />)}
    <rect x="78" y="98" width="86" height="14" rx="3" fill="#fbe3b4" opacity=".8" />
    <circle cx="270" cy="95" r="34" fill="#e3efea" stroke="#3b3a3b" strokeWidth="2" />
    <path d="M232 170c4-34 18-48 38-48s34 14 38 48" fill="#ccc8e3" stroke="#3b3a3b" strokeWidth="2" />
    <foreignObject x="252" y="77" width="36" height="36"><Icon className="size-9 text-ink" strokeWidth={1.25} /></foreignObject>
  </svg>
);

export const STUDENTS: Audience = {
  eyebrow: "For students", title: "Check your own writing before anyone else does",
  lead: "See which sentences read as machine-written, fix them in your own voice, and keep a replay that shows how you wrote the draft.",
  cta: { label: "Start for free", href: "/" }, hero: hero(GraduationCap),
  letter: { title: "Our commitment to students", paras: [
    "A detector should help you write, not catch you out. GPTHero shows its reasoning sentence by sentence, and it tells you when it is unsure.",
    (isHosted() ? "A scan sends your draft to GPTHero's detector through the publik API. Nobody else sees a scan. The plagiarism and source checks also send short search phrases to public services." : "The AI scan keeps your drafts on your own computer. There is no account and nobody else sees a scan. Only the plagiarism and source checks send short search phrases to public services."),
    "We publish the benchmark with its weak spots, so you know when a score can be wrong."], sign: "The GPTHero maintainers" },
  rows: [
    { title: "See what a reader would flag", text: "Paste an essay and get a verdict with highlights on the sentences that look generated. Rewrite them and scan again.", cta: { label: "Scan a draft", href: "/" }, mock: "scan" },
    { title: "Learn the words that give AI away", text: "The vocabulary view lists phrases that models use far more often than people, so you can swap them for plain words.", cta: { label: "Open AI vocabulary", href: "/ai-vocabulary" }, mock: "words" },
    { title: "Prove how you wrote it", text: "Writing replay records the typing history of a document. Share it when someone doubts your work.", cta: { label: "See writing replay", href: "/authorship" }, mock: "replay" },
  ],
  scenariosTitle: "How students use GPTHero",
  scenarios: [
    { title: "Before submitting", text: "Run the final draft once and rewrite any highlighted paragraph that does not sound like you." },
    { title: "After a false flag", text: "Open the replay and the scan history to show the steps that led to the text." },
    { title: "Learning to write", text: "Use grammar and vocabulary help to spot filler phrases in your own style." },
    { title: "Group work", text: "Scan each section and agree on one voice before the group hands in the report." },
  ],
  faqTitle: "Questions from students",
  faq: [
    ...SHORT_FAQ(["what-is-litmus", "accuracy", "false-positives", "paraphrase", "privacy", "cost"]),
    { q: "What should I do if a part of my work is flagged?", a: "Read the highlighted sentences, rewrite them in your own words, and scan again. Keep your drafts and your replay as a record of how the work grew." },
    { q: "Does GPTHero work on my phone?", a: isHosted() ? "Yes. GPTHero works in the browser of your phone." : "The web app works in a phone browser when your phone can reach the computer that runs GPTHero." },
  ],
};

export const WRITERS: Audience = {
  eyebrow: "For writers", title: "Keep your voice. Find the parts that sound like a machine.",
  lead: "GPTHero marks AI-like passages in your drafts, lists overused AI words, and gives you a replay as proof that you wrote the piece.",
  cta: { label: "Scan a draft", href: "/" }, hero: hero(PenLine),
  rows: [
    { title: "Sentence-level highlights", text: "Each sentence gets its own score. Spot the paragraph where a tool or an editor changed your tone.", cta: { label: "Try the scanner", href: "/" }, mock: "scan" },
    { title: "A list of tell-tale words", text: "See the words and phrases that appear far more often in model output, with counts per 1,000 words.", cta: { label: "AI vocabulary", href: "/ai-vocabulary" }, mock: "words" },
    { title: "A record of your process", text: "Replay shows the draft as it grew. Send it to a client or an editor next to the final file.", cta: { label: "Writing replay", href: "/authorship" }, mock: "replay" },
  ],
  scenariosTitle: "How writers use GPTHero",
  scenarios: [
    { title: "Freelance delivery", text: "Attach a scan and a replay to each article you deliver." },
    { title: "Editing a guest post", text: "Scan the submission and ask the author about the highlighted parts." },
    { title: "Newsletters", text: "Check a draft for stock phrases before you send it to your readers." },
    { title: "Ghostwriting", text: "Show that a client's piece started from a human first draft." },
  ],
  faqTitle: "Questions from writers",
  faq: SHORT_FAQ(["what-is-litmus", "accuracy", "paraphrase", "sentence", "privacy", "cost", "plagiarism"]),
};

export const RECRUITERS: Audience = {
  eyebrow: "For recruiters", title: "Review applications with a second pair of eyes",
  lead: "Scan cover letters, written tests and work samples in batches, sort them by AI probability, and read the highlights before you decide.",
  cta: { label: "Scan a letter", href: "/" }, second: { label: "Read the API docs", href: "/developers" }, hero: hero(Briefcase),
  rows: [
    { title: "Batch scans", text: "Upload many files at once in the dashboard. GPTHero scans them one by one and gives one verdict per file, ready to sort.", cta: { label: "Open the dashboard", href: "/dashboard" }, mock: "queue" },
    { title: "Highlights you can discuss", text: "Bring the marked sentences into the interview and ask the candidate to talk about them.", cta: { label: "See a result", href: "/" }, mock: "scan" },
    { title: "Connect it to your tracker", text: "Call the API from your applicant tracking system and store the verdict next to each application.", cta: { label: "View API docs", href: "/developers" }, mock: "api" },
  ],
  scenariosTitle: "How hiring teams use GPTHero",
  scenarios: [
    { title: "Cover letters", text: "Sort a pile of letters and read the high-score ones first." },
    { title: "Take-home tests", text: "Check written answers, then ask follow-up questions in the call." },
    { title: "Work samples", text: "Compare the writing in a portfolio with a live writing sample." },
    { title: "Fairness", text: "Treat a score as a prompt for a question, never as a decision." },
  ],
  faqTitle: "Questions from hiring teams",
  faq: [...SHORT_FAQ(["what-is-litmus", "accuracy", "false-positives", "languages", "api", "privacy"]),
    { q: "Can a score reject a candidate?", a: "It should not. Detectors make mistakes, and second-language writers are flagged more often in some tests. Use the score to start a conversation." }],
};

export const EDUCATORS: Audience = {
  eyebrow: "For educators", title: "Talk about AI use with evidence, not guesses",
  lead: "Scan student work on a server that you control. See the sentence-level view, read the benchmark limits, and start a conversation instead of an accusation.",
  cta: { label: "Scan a document", href: "/" }, second: { label: "Set up a shared server", href: REPO_URL }, hero: hero(GraduationCap),
  stats: [
    { n: "0.958", l: "AUROC on the open benchmark" },
    { n: "77.1%", l: "AI texts found at 1% false positives" },
    { n: "5,442", l: "human texts in the benchmark" },
    { n: "20", l: "language models tested" },
  ],
  letter: { title: "A note on fair use of a detector", paras: [
    "A score is a reason to look closer. It is not a verdict about a student. In our benchmark about 1 in 100 human texts is flagged at the strict setting, and more at the default.",
    "Ask for drafts, notes and the writing replay. Give the student a chance to explain. Use GPTHero to open that conversation.",
    "GPTHero publishes where it fails: paraphrased AI text and some formal writing. Share those limits with your students."], sign: "The GPTHero maintainers" },
  rows: [
    { title: "Scan a whole class", text: "Upload many files in the dashboard and read one verdict per file. Sort by AI probability and open the highlights.", cta: { label: "Open the dashboard", href: "/dashboard" }, mock: "queue" },
    { title: "Read the sentences", text: "Every sentence shows its own score, so you can talk about a specific passage.", cta: { label: "See a result", href: "/" }, mock: "scan" },
    { title: "Ask for the process", text: "Writing replay shows how a document grew over time. It is evidence that the student can bring.", cta: { label: "Writing replay", href: "/authorship" }, mock: "replay" },
    { title: "Check sources too", text: "The report lists matches and citations that do not exist, so you see the whole picture of a paper.", cta: { label: "Plagiarism checker", href: "/plagiarism-checker" }, mock: "report" },
  ],
  scenariosTitle: "How educators use GPTHero",
  scenarios: [
    { title: "Grading a batch", text: "Scan all submissions and read the high-score ones first, with the highlights." },
    { title: "An integrity meeting", text: "Bring the scan, the replay and the drafts to one meeting." },
    { title: "A class on AI", text: "Show students what the detector sees, and where it fails." },
    { title: "A school policy", text: "Run one server for the school so that AI scans never leave the network." },
  ],
  faqTitle: "Questions from educators",
  faq: SHORT_FAQ(["what-is-litmus", "accuracy", "false-positives", "paraphrase", "schools", "privacy", "files", "sentence"]),
  schools: true,
};
