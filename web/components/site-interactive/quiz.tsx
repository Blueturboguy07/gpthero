"use client";

import { useState } from "react";
import { Award, Printer } from "lucide-react";
import { cn } from "@/lib/cn";

const QUESTIONS = [
  {
    q: "What does the detector output for one text?",
    options: ["A yes or no from a human reviewer", "A score between 0 and 1 that estimates how AI-like the text is", "A list of the websites the text was copied from", "The name of the model that wrote it"],
    answer: 1,
    why: "The detector gives a score. A threshold turns the score into a label.",
  },
  {
    q: "You move the threshold higher. What usually happens?",
    options: ["Fewer humans are flagged, but fewer AI texts are caught", "More humans are flagged and more AI texts are caught", "Nothing changes", "The detector retrains itself"],
    answer: 0,
    why: "A higher line is stricter. It protects human writers and lets more AI text pass.",
  },
  {
    q: "What is a false positive?",
    options: ["An AI text that the detector missed", "A human text that the detector flags as AI", "A text that is too short to scan", "A score of exactly 0.5"],
    answer: 1,
    why: "A false positive is a human text wrongly flagged as AI.",
  },
  {
    q: "Why do the two groups of dots overlap?",
    options: ["The chart has a bug", "Some human texts look like AI text and some AI texts look human", "Only short texts were used", "AI texts always score 1"],
    answer: 1,
    why: "Writing styles overlap. This is why a score is a hint and not proof.",
  },
  {
    q: "What is the best way to use a detector result?",
    options: ["As the only proof in a disciplinary case", "As one signal, together with drafts, sources and a conversation", "Ignore it when it says human", "Scan only the first sentence"],
    answer: 1,
    why: "Use the score as one signal. Do not use it as the only evidence.",
  },
];

export function Quiz() {
  const [answers, setAnswers] = useState<(number | null)[]>(QUESTIONS.map(() => null));
  const [done, setDone] = useState(false);
  const [name, setName] = useState("");
  const score = answers.filter((a, i) => a === QUESTIONS[i].answer).length;
  const all = answers.every((a) => a !== null);
  const pass = score / QUESTIONS.length >= 0.8;

  return (
    <section id="quiz" className="mx-auto max-w-[760px] px-4 py-24">
      <style>{`@media print{body *{visibility:hidden}#certificate,#certificate *{visibility:visible}#certificate{position:fixed;inset:0;margin:0;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#fff;color:#111;border:8px double #1d4e39}}`}</style>
      <h2 className="text-[30px] font-bold leading-9">Check what you learned</h2>
      <p className="mt-3 text-gray-400">Five questions. Answer 4 correctly to get a certificate you can print.</p>
      <div className="mt-8 space-y-6">
        {QUESTIONS.map((q, qi) => (
          <fieldset key={qi} className="rounded-xl border border-gray-800 bg-gray-900/50 p-5">
            <legend className="px-1 text-[15px] font-semibold">{qi + 1}. {q.q}</legend>
            <div className="mt-3 grid gap-2">
              {q.options.map((o, oi) => {
                const sel = answers[qi] === oi;
                const ok = done && oi === q.answer;
                const bad = done && sel && oi !== q.answer;
                return (
                  <label
                    key={oi}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm",
                      sel ? "border-indigo-400 bg-indigo-500/10" : "border-gray-700 hover:border-gray-500",
                      ok && "border-emerald-400 bg-emerald-500/10",
                      bad && "border-red-400 bg-red-500/10",
                    )}
                  >
                    <input
                      type="radio"
                      name={`q${qi}`}
                      className="mt-1 accent-indigo-400"
                      checked={sel}
                      disabled={done}
                      onChange={() => setAnswers((a) => a.map((v, i) => (i === qi ? oi : v)))}
                    />
                    <span>{o}</span>
                  </label>
                );
              })}
            </div>
            {done && <p className="mt-3 text-[13px] text-gray-400">{q.why}</p>}
          </fieldset>
        ))}
      </div>
      {!done ? (
        <button
          disabled={!all}
          onClick={() => setDone(true)}
          className="mt-8 h-11 rounded-full bg-blue-500 px-7 text-sm font-medium text-white hover:bg-blue-400 disabled:bg-gray-700 disabled:text-gray-400"
        >
          Check answers
        </button>
      ) : (
        <div className="mt-8">
          <p className="text-lg font-semibold" data-testid="quiz-score">Score: {score} / {QUESTIONS.length}</p>
          {pass ? (
            <div className="mt-4 space-y-4">
              <label className="block text-sm text-gray-300">
                Your name for the certificate (stays in your browser)
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="mt-1 block h-10 w-full max-w-sm rounded-lg border border-gray-600 bg-gray-900 px-3 text-white" />
              </label>
              <div id="certificate" className="rounded-2xl border-4 border-double border-emerald-700 bg-white p-8 text-center text-gray-900">
                <Award className="mx-auto size-10 text-emerald-700" />
                <p className="mt-2 text-xs uppercase tracking-[0.2em] text-gray-500">Certificate of completion</p>
                <p className="mt-4 text-3xl font-bold">{name || "Your name"}</p>
                <p className="mt-3 text-sm text-gray-600">completed the GPTHero walkthrough &quot;How AI detection works&quot; with a score of {score} out of {QUESTIONS.length}.</p>
                <p className="mt-4 text-xs text-gray-500">{new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</p>
              </div>
              <button onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-gray-900 hover:bg-gray-200">
                <Printer className="size-4" /> Print certificate
              </button>
            </div>
          ) : (
            <p className="mt-2 text-gray-400">You need 4 correct answers for the certificate. Read the notes above and try again.</p>
          )}
          <button
            className="mt-4 block text-sm text-indigo-300 underline"
            onClick={() => {
              setAnswers(QUESTIONS.map(() => null));
              setDone(false);
            }}
          >
            Retake the quiz
          </button>
        </div>
      )}
    </section>
  );
}
