// Original FAQ copy for GPTHero. Numbers come from docs/ENGINE.md and the benchmark in ai-detector-eval.
import { isHosted } from "@/lib/publik/hosted";
export interface FaqSection { id: string; q: string; a: string[]; code?: string; list?: string[] }

export const FAQ_SECTIONS: FaqSection[] = [
  { id: "what-is-litmus", q: "What is GPTHero?", a: [
    (isHosted() ? "GPTHero is an open-source web app that estimates whether a text was written by a person, by an AI model, or by both. This hosted version runs on GPTHero's server, and you sign in with publik. You paste text or upload a file, and you get a verdict, a score for each sentence and some writing statistics." : "GPTHero is an open-source web app that estimates whether a text was written by a person, by an AI model, or by both. It runs on your own computer. You paste text or upload a file, and you get a verdict, a score for each sentence and some writing statistics."),
    "The detector inside is Vanguard, an open model that is published with its benchmark. GPTHero adds the pages, the sentence view and the writing tools around it."] },
  { id: "how-it-works", q: "How does the detector work?", a: [
    "Vanguard is a language model that was trained to tell human text from machine text. It reads the text and returns one number: the chance that the text is AI-generated. GPTHero turns this number into one of three verdicts: human, mixed or AI.",
    "For sentence scores, GPTHero runs the model on each sentence together with its two neighbors. It then combines the sentence, paragraph and document signals. See the How it works page for a live view of the real benchmark data."] },
  { id: "accuracy", q: "How accurate is it?", a: [
    "On the open benchmark of 5,442 human texts and texts from 20 language models, the score separates the two groups with an AUROC of 0.958. At a false-positive rate of 1%, the detector finds 77.1% of AI texts. That rate uses a threshold set on the same texts, so it is on our benchmark, not held out.",
    "These numbers are an average. Short texts, formal technical writing and text from a second-language writer are harder. Use the result as one input and never as proof."] },
  { id: "false-positives", q: "Can it call human text AI?", a: [
    "Yes. No detector is perfect. At the strict setting, about 1 in 100 human texts is flagged (on our benchmark, not held out). At the default setting the rate is higher. Do not accuse a person on the score alone.",
    "If a score is in dispute, look at the writing process: drafts, notes, version history and the replay of how the text was typed."] },
  { id: "paraphrase", q: "What about paraphrased or edited AI text?", a: [
    "Paraphrasing is the weak point. In the benchmark, detection of AI text that went through a paraphrasing tool drops to 34.1% at a false-positive rate of 1%. Light edits by a person lower the score too.",
    "The Research page lists the numbers per model and per text type."] },
  { id: "languages", q: "Which languages does it support?", a: [
    "The benchmark is English. The model may give a score for other languages, but GPTHero does not publish accuracy numbers for them, so treat those scores with more care."] },
  { id: "length", q: "How much text do I need?", a: [
    "The engine needs at least 250 characters and 40 words. It accepts up to 60,000 characters in one call. Longer text gives a steadier score."] },
  { id: "files", q: "Which files can I upload?", a: [
    "GPTHero reads .txt, .md, .pdf and .docx files up to 15 MB. A scanned PDF without a text layer has no text to read, and GPTHero does not run OCR."] },
  { id: "privacy", q: "Where does my text go?", a: [
    (isHosted() ? "To GPTHero's detector on its own server, through the publik API. Scans that you save in the dashboard are kept on that server for a while. A scan on the public scanner stays in your browser tab." : "To the GPTHero engine on your own computer or server. The AI scan sends nothing to an outside service. Scans that you save in the dashboard are stored in a file on the computer that runs GPTHero (data/dashboard/db.json). A scan on the public scanner stays in your browser tab."),
    "A few features send requests outside: the plagiarism check sends short phrases from your text to a web search, Wikipedia and arXiv; the hallucination check sends reference details and claims to citation indexes such as Crossref and OpenAlex; Live Detection downloads its speech model from Hugging Face once. " + (isHosted() ? "Features that use a language model send the text to the language model providers that publik uses." : "Features that use a language model call a local Ollama server.") + " The privacy policy lists every request."] },
  { id: "cost", q: "Does GPTHero cost money?", a: [
    (isHosted() ? "The open-source app that you run yourself is free. This hosted version bills each scan by the compute seconds that it uses, through publik. Your publik plan or balance pays for it. The pricing page has the details." : "No. The code is open source and there is no account. GPTHero is free. Nothing counts your words against a limit.")] },
  { id: "api", q: "Is there an API?", a: [
    "Yes. The engine is an HTTP service with a documented API. A single call looks like this:"],
    code: `curl -X POST http://127.0.0.1:8787/v1/detect \\
  -H 'Content-Type: application/json' \\
  -d '{"text": "Your text here, at least 250 characters..."}'` },
  { id: "verdicts", q: "What do the three verdicts mean?", a: [
    "Each verdict comes with a confidence level."], list: [
    "Human: the text is very likely written by a person.",
    "Mixed: the text likely contains both AI-written and human-written parts.",
    "AI: the text is very likely AI-generated."] },
  { id: "sentence", q: "How reliable are the sentence highlights?", a: [
    "Moderate. The highlights are good at finding AI paragraphs next to human paragraphs. They are weak for a single sentence, and for AI sentences inside a human paragraph. Read them as a guide to where to look."] },
  { id: "schools", q: "Can a school use GPTHero?", a: [
    "Yes. The engine can run on one school server, and the result stays inside the school network. The Educators page explains how to set up a shared server and how to talk about results with students."] },
  { id: "chrome", q: "Is there a browser extension?", a: [
    "Not yet. The extension is planned. The Chrome extension page shows what it will do. Until then, paste text into the scanner or upload a file."] },
  { id: "plagiarism", q: "Does GPTHero check plagiarism and sources?", a: [
    "Yes. The plagiarism checker searches the open web for matching passages. The source checker looks for citations that do not exist. Both run from your machine, but they send short search phrases and reference details to public search and library services."] },
  { id: "open", q: "Can I read or change the code?", a: [
    "Yes. The web app and the engine are in the repository. The benchmark scripts are not public yet. The detector weights come from the Vanguard project (MIT license)."] },
  { id: "contact", q: "How do I report a bug or ask a question?", a: [
    (isHosted() ? "Use the contact page. The form saves your message on GPTHero's server, and the team reads it." : "Use the contact page. The form saves your message on this computer. If you run a shared server, the admin reads it.")] },
];

export const SHORT_FAQ = (ids: string[]) => FAQ_SECTIONS.filter((s) => ids.includes(s.id)).map((s) => ({ q: s.q, a: s.a.join(" ") }));
