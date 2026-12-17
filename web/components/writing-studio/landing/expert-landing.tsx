"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowRight, ChevronDown, Lock, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { ButtonLink } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { extract, errorMessage } from "@/lib/scan/engine";
import { handoff } from "@/lib/writing-studio/draft";
import { ReviewerIcon } from "../review/reviewer-icon";
import { useReviewers } from "../review/reviewer-picker";
import { ScoreRing } from "../review/review-result";
import { FEEDBACK_EXAMPLES } from "./examples";
import { isHostedClient } from "@/lib/publik/client";

const MIN = 250;

/** Moving band of reviewer template cards (icons, no portraits). */
export function ReviewerMarquee() {
  const { templates } = useReviewers();
  const list = templates ?? [];
  return (
    <div className="border-y border-line bg-sand-dark/60 py-6">
      <p className="text-center text-eyebrow uppercase tracking-[0.08em] text-muted">Reviewer templates</p>
      <div className="relative mt-4 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_6%,#000_94%,transparent)]">
        {list.length ? (
          <ul className="flex w-max gap-4 animate-marquee hover:[animation-play-state:paused]">
            {[...list, ...list].map((t, i) => (
              <li key={`${t.id}-${i}`} aria-hidden={i >= list.length}>
                <a
                  href={`/expert-feedback/review?reviewer=${t.id}`}
                  tabIndex={i >= list.length ? -1 : undefined}
                  className="flex w-[280px] items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-depth0 hover:shadow-depth2"
                >
                  <ReviewerIcon reviewer={t} size={44} />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium text-ink">{t.name}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {t.category} · {t.criteria.length} criteria
                    </span>
                    <span className="block truncate text-[12px] text-muted">{t.summary}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex gap-4 px-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-[82px] w-[280px] shrink-0 rounded-xl bg-white/70 animate-pulse-soft" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const TRY_IDS = ["press-release", "cover-letter", "blog-post"];

/** "Try it now" card: 1 pick a reviewer, 2 paste or upload, Start -> the studio on the Review tab. */
export function TryReviewCard() {
  const router = useRouter();
  const { templates } = useReviewers();
  const [pick, setPick] = useState("cover-letter");
  const [text, setText] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chips = (templates ?? []).filter((t) => TRY_IDS.includes(t.id));

  const start = () => {
    if (text.trim().length < MIN) {
      setErr(`Enter at least ${MIN} characters. You have ${text.trim().length}.`);
      return;
    }
    setBusy(true);
    handoff(text.trim(), "landing-review", { template: pick, ...(title ? { title } : {}) });
    router.push(`/expert-feedback/review?reviewer=${encodeURIComponent(pick)}`);
  };

  return (
    <div className="w-full rounded-3xl bg-gradient-to-b from-[#EEF1FA] to-[#F4F2EE] p-4 shadow-depth2 sm:p-6" data-try-review>
      <p className="text-center text-[24px] font-semibold text-blue-600 sm:text-[28px]">
        Try it now. <span className="text-blue-400">It is free.</span>
      </p>
      <div className="mt-5 rounded-2xl border border-line bg-white p-4 sm:p-5">
        <p className="flex items-baseline gap-2 text-[15px] text-ink">
          <span className="text-[22px] font-medium">1</span> Choose a reviewer
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(chips.length ? chips : TRY_IDS.map((id) => ({ id, name: id }))).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPick(t.id)}
              aria-pressed={pick === t.id}
              data-pick={t.id}
              className={cn(
                "h-8 rounded-full border px-3 text-[13px] transition-colors",
                pick === t.id ? "border-blue-500 bg-blue-50 text-blue-600 ring-1 ring-blue-500" : "border-blue-100 bg-[#E1E7F8] text-blue-600 hover:bg-[#d4ddf5]",
              )}
            >
              {t.name}
            </button>
          ))}
        </div>
        <p className="mt-5 flex flex-wrap items-baseline gap-2 text-[15px] text-ink">
          <span className="text-[22px] font-medium">2</span> Paste your text or
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 underline underline-offset-2">
            upload a file <Upload className="size-3.5" />
          </button>
        </p>
        <div className="relative mt-2">
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setErr(null);
            }}
            placeholder="Paste or type your text here…"
            className="h-[140px] w-full resize-none rounded-xl bg-gray-50 px-4 py-3 text-[14px] leading-6 text-ink outline-none placeholder:text-muted"
            aria-label="Text to review"
            data-testid="try-text"
          />
          {file ? (
            <span className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-white px-2 py-1 text-[12px] text-ink shadow-depth0">
              <Spinner className="size-3" /> {file}
            </span>
          ) : null}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.md,.pdf,.docx"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setFile(f.name);
            try {
              const r = await extract(f);
              setText(r.text);
              setTitle(f.name.replace(/\.[a-z0-9]+$/i, ""));
            } catch (x) {
              setErr(errorMessage(x));
            } finally {
              setFile(null);
            }
          }}
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              const ex = FEEDBACK_EXAMPLES.find((x) => x.key === pick) ?? FEEDBACK_EXAMPLES[0];
              setText(ex.text);
              setTitle(ex.title);
              setPick(ex.key === pick ? pick : ex.key);
              setErr(null);
            }}
            className="h-8 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-gray-50"
            data-testid="try-sample"
          >
            Try with sample text
          </button>
          {err ? <p className="flex-1 text-[13px] text-red-500">{err}</p> : <span className="flex-1" />}
          <button
            type="button"
            onClick={start}
            disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-500 px-4 text-[14px] font-medium text-white hover:bg-blue-600 disabled:opacity-60"
            data-testid="try-start"
          >
            Start <ArrowRight className="size-4" />
          </button>
        </div>
      </div>
      <p className="mt-3 flex items-center gap-1.5 px-2 text-[12px] text-muted">
        <Lock className="size-3" /> {isHostedClient() ? "The review runs on a language model through the publik API." : "The review runs on a language model on this computer. Your text is not sent to an outside service."}
      </p>
    </div>
  );
}

/** Grading card: choose an assignment (or create one), paste a paper, Grade -> /expert-feedback/grade. */
export function GradeCard() {
  const router = useRouter();
  const { templates } = useReviewers();
  const [pick, setPick] = useState("argument-essay");
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="w-full rounded-2xl border border-line bg-white shadow-depth3" data-grade-card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4">
        <p className="w-full text-[14px] font-medium text-ink">Choose your assignment</p>
        <label className="relative">
          <span className="sr-only">Assignment</span>
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="h-9 appearance-none rounded-full border border-line bg-white pl-3 pr-8 text-[13px] text-ink outline-none"
          >
            {(templates ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            {!templates ? <option value="argument-essay">Timed Argument Essay</option> : null}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        </label>
        <span className="text-[13px] text-muted">or</span>
        <ButtonLink href="/expert-feedback/grade" variant="small-outline" className="border-blue-200 text-blue-600">
          Create your own
        </ButtonLink>
      </div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setErr(null);
        }}
        placeholder="Paste a paper to grade, or add several on the next page"
        className="h-[180px] w-full resize-none px-5 py-4 text-[14px] leading-6 text-ink outline-none placeholder:text-muted"
        aria-label="Paper to grade"
      />
      <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
        <span className="text-[13px] tabular-nums text-muted">{text.length.toLocaleString("en-US")} characters (limit 60,000)</span>
        {err ? <span className="text-[13px] text-red-500">{err}</span> : null}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setText(FEEDBACK_EXAMPLES[1].text)}
          className="h-8 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-gray-50"
        >
          Try with sample text
        </button>
        <button
          type="button"
          onClick={() => {
            if (text.trim() && text.trim().length < MIN) {
              setErr(`At least ${MIN} characters.`);
              return;
            }
            if (text.trim()) handoff(text.trim(), "landing-grade", { template: pick });
            router.push(`/expert-feedback/grade?reviewer=${encodeURIComponent(pick)}`);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-gray-600"
          data-testid="grade-start"
        >
          Grade <ArrowRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** "How it helps" with a Single / Multi-document toggle and an own mockup for each. */
export function HelpToggle() {
  const [mode, setMode] = useState<"single" | "multi">("single");
  return (
    <div>
      <div role="tablist" aria-label="Review mode" className="mx-auto flex w-fit gap-1 rounded-full p-1">
        {(
          [
            ["single", "Single document review"],
            ["multi", "Multi-document review"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={mode === k}
            onClick={() => setMode(k)}
            className={cn("h-9 rounded-full px-4 text-[14px]", mode === k ? "border border-ink bg-white text-ink" : "text-muted hover:text-ink")}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="mt-12 grid items-center gap-10 lg:grid-cols-[1fr_1.5fr]">
        <div>
          <h3 className="text-[24px] font-medium leading-8 text-ink">{mode === "single" ? "Make one draft stronger" : "Grade a whole class at once"}</h3>
          <p className="mt-3 max-w-[420px] text-body-md text-muted">
            {mode === "single"
              ? "Get a score on each criterion, comments on the exact sentences and a short list of what to fix first."
              : "Pick one assignment, add every paper and get the same criteria applied to each. Export the scores as a CSV file."}
          </p>
          <ButtonLink href={mode === "single" ? "/expert-feedback/review" : "/expert-feedback/grade"} variant="blue" size="sm" className="mt-6">
            Try now
          </ButtonLink>
        </div>
        {mode === "single" ? <SingleMockup /> : <MultiMockup />}
      </div>
    </div>
  );
}

function SingleMockup() {
  return (
    <div className="relative mx-auto w-full max-w-[640px]" aria-hidden>
      <div className="w-[78%] rounded-xl bg-white p-5 shadow-depth3">
        <p className="text-[18px] font-semibold text-ink">Morgan Lee</p>
        <p className="mt-1 text-[11px] text-muted">Operations · Analytics · Process design</p>
        <div className="mt-4 space-y-3 text-[11px] leading-4 text-ink">
          <div>
            <p className="font-semibold">Operations Analyst</p>
            <p className="text-muted">Harbor Supply Co. · 2023 to now</p>
            <p className="mt-1 rounded bg-human-50 px-1">Cut order errors by 30% with a new intake checklist used by 40 staff.</p>
            <p className="mt-1">Built weekly reports for regional managers.</p>
          </div>
          <div>
            <p className="font-semibold">Analyst Intern</p>
            <p className="text-muted">City Transit Office · 2022</p>
            <p className="mt-1 rounded bg-[#FBE7E3] px-1">Helped with various projects and tasks.</p>
          </div>
        </div>
      </div>
      <div className="absolute right-0 top-6 w-[46%] space-y-2">
        <div className="rounded-xl bg-white p-3 shadow-depth3">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
            <ReviewerIcon reviewer={{ icon: "file-user", category: "Professional" }} size={16} /> Resume review
          </p>
          <div className="mt-2 flex items-center gap-2">
            <ScoreRing score={3.8} min={1} max={5} size={40} />
            <p className="text-[12px] text-ink">
              3.8 / 5 <span className="text-muted">overall</span>
            </p>
          </div>
        </div>
        <div className="rounded-xl bg-white p-3 shadow-depth3">
          <p className="flex justify-between text-[11px] font-medium text-ink">
            Measurable impact <span>4/5</span>
          </p>
          <p className="mt-1 text-[10px] leading-4 text-muted">Strong numbers in the first role. The internship bullet has no result yet.</p>
          <p className="mt-2 rounded-md bg-human-50 px-2 py-1 text-[10px] text-ink">Cut order errors by 30%…</p>
          <p className="mt-1 rounded-md bg-[#FBE7E3] px-2 py-1 text-[10px] text-ink">Helped with various projects…</p>
        </div>
        <div className="flex justify-between rounded-xl bg-white p-3 text-[11px] font-medium text-ink shadow-depth3">
          Relevance <span>4/5</span>
        </div>
      </div>
    </div>
  );
}

function MultiMockup() {
  const rows = [
    ["Essay 01", 5, 4, 5],
    ["Essay 02", 3, 3, 2],
    ["Essay 03", 4, 5, 4],
    ["Essay 04", 2, 3, 3],
    ["Essay 05", 4, 4, 3],
  ] as const;
  return (
    <div className="mx-auto w-full max-w-[640px] rounded-xl bg-white p-4 shadow-depth3" aria-hidden>
      <p className="flex items-center gap-2 text-[13px] font-medium text-ink">
        <ReviewerIcon reviewer={{ icon: "scale", category: "Exam types" }} size={20} /> Timed Argument Essay · 5 papers
      </p>
      <table className="mt-3 w-full text-left text-[12px]">
        <thead className="text-[10px] uppercase tracking-[0.06em] text-muted">
          <tr>
            <th className="py-1.5 font-medium">Document</th>
            <th className="font-medium">Thesis</th>
            <th className="font-medium">Evidence</th>
            <th className="font-medium">Sophistication</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([n, ...s]) => (
            <tr key={n} className="border-t border-line">
              <td className="py-2 text-ink">{n}</td>
              {s.map((v, i) => (
                <td key={i}>
                  <span className="inline-flex gap-0.5">
                    {Array.from({ length: 6 }, (_, k) => (
                      <span key={k} className="h-1.5 w-3 rounded-full" style={{ background: k < v ? (v >= 4 ? "#38966D" : v >= 3 ? "#E5B92F" : "#E06E5C") : "#EEE" }} />
                    ))}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
