import Link from "next/link";
import type { FaqItem } from "@/components/ui/accordion";
import { isHosted } from "@/lib/publik/hosted";

export const HOME_FAQ: FaqItem[] = [
  {
    q: "What is GPTHero?",
    a: (isHosted() ? "GPTHero is an open-source AI text detector with a full writing toolkit around it. It runs the open Vanguard model, scores the whole text and each sentence, and adds checks for sources, plagiarism, grammar and writing history. In this hosted version, you sign in with publik, and publik bills each scan." : "GPTHero is an open-source AI text detector with a full writing toolkit around it. It runs the open Vanguard model on your own computer, scores the whole text and each sentence, and adds checks for sources, plagiarism, grammar and writing history. There is no account and no cloud service in the scan path."),
  },
  {
    q: "How does AI detection work?",
    a: (
      <>
        A language model reads the text and outputs one score: how much the writing resembles text produced by AI models. GPTHero maps that
        score to a calibrated probability, then scores each sentence together with its neighbors to find the parts that drive the result.
        A separate model decides when a text looks like a mix of AI and human writing. The{" "}
        <Link href="/how-it-works" className="text-ink underline underline-offset-2">
          interactive explainer
        </Link>{" "}
        shows the idea step by step.
      </>
    ),
  },
  {
    q: "How accurate is GPTHero?",
    a: (
      <>
        On our benchmark of 11,315 texts (5,442 human, 5,873 AI from 20 models) the detector reaches an AUROC of 0.958. A high-confidence AI
        verdict fired on 0.9% of the human texts and caught 78.8% of the AI texts, on our benchmark, not held out: the thresholds were set on the same texts. Rewritten or paraphrased AI text is much harder: only
        about one in three is caught at that threshold. All numbers are on the{" "}
        <Link href="/research" className="text-ink underline underline-offset-2">
          research page
        </Link>
        .
      </>
    ),
  },
  {
    q: "How do I scan a text?",
    a: "Paste at least 250 characters into the scanner, upload a PDF, DOCX or TXT file, or load one of the examples. Select Scan. The result opens next to your text with the verdict, the chance for each class and the sentences that pushed the score.",
  },
  {
    q: "Who is GPTHero for?",
    a: (isHosted() ? "Teachers who want a second signal before a conversation with a student, students who want to check their own drafts, and writers, editors and recruiters who read a lot of text. Because it is open source, a school can also run it on its own computers." : "Teachers who want a second signal before a conversation with a student, students who want to check their own drafts, and writers, editors and recruiters who read a lot of text. Because it is open and local, it also suits researchers and schools that cannot send documents to an outside service."),
  },
  {
    q: "Does GPTHero only detect ChatGPT?",
    a: "No. The benchmark covers 20 models from several companies, including GPT, Claude, Gemini, Llama, Qwen, Mistral and Gemma models, with six prompt styles. Newer models than the benchmark are not measured yet, so treat results on them with care.",
  },
  {
    q: "Which languages does GPTHero support?",
    a: "English. The detector, the benchmark and the sentence splitter were built for English text. Other languages may get a score, but we have not measured how reliable it is.",
  },
  {
    q: "Where does my text go?",
    a: (isHosted() ? "From your browser to GPTHero's detector on its own server, through the publik API. Scans that you save in the dashboard are kept on that server for a while. Features with a language model send the text to the language model providers that publik uses. The plagiarism and hallucination checks send short search phrases and reference details to public services, and only when you start them. The privacy policy lists every request." : "From your browser to the GPTHero engine on your own computer or server. The AI scan sends nothing to an outside service. Scans that you save in the dashboard are stored in a file on that computer. The plagiarism and hallucination checks send short search phrases and reference details to public services, and only when you start them. The privacy policy lists every request."),
  },
  {
    q: "What are the limits of AI detection?",
    a: "No detector is proof. Scores on very short texts, poetry and heavily edited AI text are less reliable, and a small share of human writing will always look machine-like. Use a result as one signal among others, read the highlighted sentences yourself, and never decide on a score alone.",
  },
];
