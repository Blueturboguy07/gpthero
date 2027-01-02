"use client";

import Link from "next/link";
import { BugButton } from "@/components/report/bug-button";
import { BalanceLink } from "@/components/publik/balance";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, FileText, Loader2, Plus, Sparkles, Upload, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { GPTHeroMark } from "@/components/site/wordmark";
import { extract, errorMessage, isDailyLimit } from "@/lib/scan/engine";
import { getReviewer, runReview, studioError } from "@/lib/writing-studio/api";
import { handoff, takeHandoff } from "@/lib/writing-studio/draft";
import type { ReviewResult, Reviewer } from "@/lib/writing-studio/types";
import { ReviewerIcon } from "./reviewer-icon";
import { ReviewerPicker, useReviewers } from "./reviewer-picker";
import { ReviewResultView, ScoreRing } from "./review-result";
import { isHostedClient } from "@/lib/publik/client";

const MIN = 250;

interface Doc {
  id: string;
  name: string;
  text: string;
  status: "ready" | "queued" | "running" | "done" | "error";
  result?: ReviewResult;
  error?: string;
  seconds?: number;
  startedAt?: number;
}

let seq = 0;
const newId = () => `d${Date.now().toString(36)}${seq++}`;
const words = (t: string) => (t.trim().match(/\S+/g) ?? []).length;

/**
 * Grade papers: one reviewer (template or your own), several documents, one run.
 * Documents are reviewed one after another by the local model; scores land in one table.
 */
export function GradePapers({ initialReviewerId }: { initialReviewerId?: string }) {
  const { templates, custom } = useReviewers();
  const [reviewer, setReviewer] = useState<Reviewer | null>(null);
  const [pickerOpen, setPickerOpen] = useState<false | "All" | "create">(false);
  // Text handed over by the landing card (read once, on the first render; this page renders only in the browser).
  const [boot] = useState(() => {
    const h = takeHandoff();
    return h?.text?.trim() ? h : null;
  });
  const [docs, setDocs] = useState<Doc[]>(() =>
    boot ? [{ id: newId(), name: boot.title || "Pasted document", text: boot.text, status: "ready" }] : [],
  );
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [uploading, setUploading] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const stop = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // The reviewer named by the hand-off, then a reviewer from the URL.
  useEffect(() => {
    if (boot?.template) void getReviewer(boot.template).then(setReviewer).catch(() => null);
  }, [boot]);
  useEffect(() => {
    if (initialReviewerId) void getReviewer(initialReviewerId).then(setReviewer).catch((e) => setMsg(studioError(e)));
  }, [initialReviewerId]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  const options = useMemo(() => [...(templates ?? []), ...custom], [templates, custom]);
  const update = (id: string, patch: Partial<Doc>) => setDocs((d) => d.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 20);
    setUploading(list.map((f) => f.name));
    for (const f of list) {
      try {
        const r = await extract(f);
        setDocs((d) => [...d, { id: newId(), name: f.name.replace(/\.[a-z0-9]+$/i, ""), text: r.text, status: "ready" }]);
      } catch (e) {
        setMsg(`${f.name}: ${errorMessage(e)}`);
      }
      setUploading((u) => u.filter((n) => n !== f.name));
    }
  };

  const gradeAll = async () => {
    if (!reviewer) {
      setMsg("Choose an assignment or create your own reviewer first.");
      return;
    }
    const todo = docs.filter((d) => d.status !== "done" && d.text.trim().length >= MIN);
    if (!todo.length) {
      setMsg(docs.length ? "Every document is graded, or too short (250 characters minimum)." : "Add at least one document.");
      return;
    }
    setMsg(null);
    setRunning(true);
    stop.current = false;
    setDocs((d) => d.map((x) => (todo.some((t) => t.id === x.id) ? { ...x, status: "queued", error: undefined } : x)));
    for (const d of todo) {
      if (stop.current) {
        update(d.id, { status: "ready" });
        continue;
      }
      const t0 = Date.now();
      update(d.id, { status: "running", startedAt: t0 });
      setNow(t0);
      try {
        const r = await runReview({ text: d.text, reviewer });
        update(d.id, { status: "done", result: r, seconds: Math.round((Date.now() - t0) / 1000) });
      } catch (e) {
        if (isDailyLimit(e)) {
          stop.current = true;
          setMsg(studioError(e));
          update(d.id, { status: "ready" });
        } else update(d.id, { status: "error", error: studioError(e) });
      }
    }
    setRunning(false);
  };

  const exportCsv = () => {
    if (!reviewer) return;
    const head = ["Document", "Words", "Overall", ...reviewer.criteria.map((c) => c.name)];
    const rows = docs
      .filter((d) => d.result)
      .map((d) => [d.name, String(words(d.text)), String(d.result!.overall.score ?? ""), ...d.result!.criteria.map((c) => String(c.score ?? ""))]);
    const csv = [head, ...rows].map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `${reviewer.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-grades.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const graded = docs.filter((d) => d.result);
  const avg = graded.length ? graded.reduce((s, d) => s + (d.result!.overall.score ?? 0), 0) / graded.length : null;

  return (
    <div className="flex min-h-dvh flex-col bg-sand">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-[#FBFAF8] px-4 sm:px-6">
        <Link href="/expert-feedback" aria-label="Back to Expert Feedback" className="rounded-md p-1 hover:bg-black/5 focus-ring">
          <GPTHeroMark className="size-6" />
        </Link>
        <span className="text-muted">›</span>
        <h1 className="text-[16px] font-medium text-ink">Grade papers</h1>
        <span className="flex-1" />
        <BalanceLink className="max-sm:hidden" />
        <BugButton />
        <Link href="/expert-feedback/review" className="hidden h-8 items-center rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-white sm:inline-flex">
          Review one document
        </Link>
      </header>

      <main className="mx-auto grid w-full max-w-[1240px] flex-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[380px_1fr] lg:py-10">
        <div className="flex flex-col gap-5">
          <section className="rounded-2xl border border-line bg-white p-5 shadow-depth0">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <span className="text-[22px] font-medium">1</span> Choose your assignment
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 flex-1 max-sm:basis-full">
                <span className="sr-only">Assignment</span>
                <select
                  value={reviewer?.id ?? ""}
                  onChange={(e) => setReviewer(options.find((o) => o.id === e.target.value) ?? null)}
                  className="h-10 w-full appearance-none rounded-full border border-line bg-white pl-4 pr-9 text-[14px] text-ink outline-none"
                  data-testid="assignment-select"
                >
                  <option value="">Select an assignment</option>
                  {(["Professional", "Academic", "Exam types"] as const).map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {(templates ?? [])
                        .filter((t) => t.category === cat)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                  {custom.length ? (
                    <optgroup label="Your reviewers">
                      {custom.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {reviewer && !options.some((o) => o.id === reviewer.id) ? <option value={reviewer.id}>{reviewer.name}</option> : null}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              </label>
              <span className="text-[13px] text-muted">or</span>
              <button
                type="button"
                onClick={() => setPickerOpen("create")}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-blue-200 px-3 text-[13px] font-medium text-blue-600 hover:bg-blue-50"
              >
                <Sparkles className="size-3.5" /> Create your own
              </button>
            </div>
            {reviewer ? (
              <div className="mt-4 rounded-xl bg-sand p-3" data-selected-reviewer={reviewer.id}>
                <div className="flex items-center gap-2">
                  <ReviewerIcon reviewer={reviewer} size={28} />
                  <p className="flex-1 text-[14px] font-medium text-ink">{reviewer.name}</p>
                  <span className="text-[12px] text-muted">
                    scale {reviewer.scale.min}-{reviewer.scale.max}
                  </span>
                </div>
                <ul className="mt-2 flex flex-col gap-1 text-[13px] text-muted">
                  {reviewer.criteria.map((c) => (
                    <li key={c.id}>
                      <span className="text-ink">{c.name}</span> · {c.description}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-line bg-white p-5 shadow-depth0">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <span className="text-[22px] font-medium">2</span> Add documents
            </h2>
            <div
              className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed border-blue-400/50 bg-blue-50 px-4 py-5 text-center"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
              }}
            >
              <p className="text-[14px] text-ink">Drop files here or</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-blue-100 px-3.5 text-[12px] font-medium text-blue-500 hover:bg-[#c5d4fa]"
                >
                  <Upload className="size-3.5" /> Upload files
                </button>
                <button
                  type="button"
                  onClick={() => setPasteOpen((o) => !o)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-[12px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-gray-50"
                  data-testid="paste-doc"
                >
                  <Plus className="size-3.5" /> Paste text
                </button>
              </div>
              <p className="text-[12px] text-muted">.txt, .md, .pdf or .docx · up to 20 at once</p>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".txt,.md,.pdf,.docx"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
            {pasteOpen ? (
              <div className="mt-3 flex flex-col gap-2">
                <input
                  value={pasteName}
                  onChange={(e) => setPasteName(e.target.value)}
                  placeholder="Document name (for example: Student 4)"
                  className="h-9 rounded-lg border border-line px-3 text-[14px] outline-none focus:border-gray-400"
                />
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={6}
                  placeholder="Paste the document text"
                  className="resize-y rounded-lg border border-line px-3 py-2 text-[14px] leading-6 outline-none focus:border-gray-400"
                  data-testid="paste-text"
                />
                <div className="flex items-center gap-2">
                  <span className={cn("text-[12px]", pasteText.trim().length < MIN ? "text-muted" : "text-human-700")}>
                    {pasteText.trim().length.toLocaleString("en-US")} characters
                  </span>
                  <span className="flex-1" />
                  <button
                    type="button"
                    disabled={!pasteText.trim()}
                    onClick={() => {
                      setDocs((d) => [...d, { id: newId(), name: pasteName.trim() || `Document ${d.length + 1}`, text: pasteText, status: "ready" }]);
                      setPasteText("");
                      setPasteName("");
                    }}
                    className="h-8 rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-gray-600 disabled:opacity-50"
                    data-testid="add-doc"
                  >
                    Add document
                  </button>
                </div>
              </div>
            ) : null}
            {uploading.length ? (
              <p className="mt-3 flex items-center gap-2 text-[13px] text-muted">
                <Loader2 className="size-3.5 animate-spin" /> Reading {uploading.join(", ")}
              </p>
            ) : null}
            {docs.length ? (
              <ul className="mt-3 flex flex-col divide-y divide-line rounded-xl border border-line">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                    <FileText className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate text-ink">{d.name}</span>
                    <span className={cn("tabular-nums", d.text.trim().length < MIN ? "text-red-500" : "text-muted")}>
                      {d.text.trim().length < MIN ? "too short" : `${words(d.text).toLocaleString("en-US")} words`}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${d.name}`}
                      disabled={running}
                      onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))}
                      className="rounded-full p-1 text-muted hover:bg-gray-50 hover:text-red-500 disabled:opacity-40"
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void gradeAll()}
              disabled={running}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-medium text-white hover:bg-gray-600 disabled:opacity-70"
              data-testid="grade-all"
            >
              {running ? <Loader2 className="size-4 animate-spin" /> : null}
              {running ? "Grading…" : `Grade ${docs.filter((d) => d.status !== "done").length || ""} ${docs.filter((d) => d.status !== "done").length === 1 ? "document" : "documents"}`}
            </button>
            {running ? (
              <button type="button" onClick={() => (stop.current = true)} className="h-11 rounded-full px-4 text-[14px] text-ink ring-1 ring-inset ring-line hover:bg-white">
                Stop
              </button>
            ) : null}
          </div>
          {msg ? (
            <p role="alert" className="text-[14px] text-red-500">
              {msg}
            </p>
          ) : null}
          <p className="text-[12px] leading-5 text-muted">
            {isHostedClient() ? "The language model reviews one document at a time (about 20 to 60 seconds each). Scores are a starting point for your own judgment." : "The local model reviews one document at a time (about 20 to 60 seconds each). Scores are a starting point for your own judgment."}
          </p>
        </div>

        <section className="min-w-0 rounded-2xl border border-line bg-white shadow-depth0" aria-label="Grades" data-grades>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
            <h2 className="text-[16px] font-semibold text-ink">Grades</h2>
            {avg != null && reviewer ? (
              <span className="text-[13px] text-muted">
                Average {avg.toFixed(1)} / {reviewer.scale.max} over {graded.length} {graded.length === 1 ? "document" : "documents"}
              </span>
            ) : null}
            <span className="flex-1" />
            <button
              type="button"
              disabled={!graded.length}
              onClick={exportCsv}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-gray-50 disabled:opacity-40"
            >
              <Download className="size-3.5" /> Export CSV
            </button>
          </div>
          {!docs.length ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
              <FileText className="size-8 text-gray-300" strokeWidth={1.25} />
              <p className="text-[15px] font-medium text-ink">No documents yet</p>
              <p className="max-w-[360px] text-[14px] text-muted">Choose an assignment, add documents, then grade them all at once. Each one gets a score per criterion.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[14px]">
                <thead>
                  <tr className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
                    <th className="px-5 py-2.5 font-medium">Document</th>
                    <th className="px-3 py-2.5 font-medium">Overall</th>
                    {reviewer?.criteria.map((c) => (
                      <th key={c.id} className="max-w-[120px] truncate px-3 py-2.5 font-medium" title={c.name}>
                        {c.name}
                      </th>
                    ))}
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d) => (
                    <Row key={d.id} d={d} reviewer={reviewer} open={open === d.id} onToggle={() => setOpen((o) => (o === d.id ? null : d.id))} now={now} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <ReviewerPicker
        open={!!pickerOpen}
        initialView={pickerOpen === "create" ? "create" : "All"}
        onClose={() => setPickerOpen(false)}
        onPick={(r) => {
          setReviewer(r);
          setPickerOpen(false);
          setDocs((d) => d.map((x) => ({ ...x, status: "ready", result: undefined })));
        }}
      />
    </div>
  );
}

function Row({ d, reviewer, open, onToggle, now }: { d: Doc; reviewer: Reviewer | null; open: boolean; onToggle: () => void; now: number }) {
  const r = d.result;
  const cols = (reviewer?.criteria.length ?? 0) + 3;
  return (
    <>
      <tr className={cn("border-b border-line/70", r && "cursor-pointer hover:bg-gray-50")} onClick={r ? onToggle : undefined} data-doc-row={d.status}>
        <td className="max-w-[240px] truncate px-5 py-3 font-medium text-ink">{d.name}</td>
        <td className="px-3 py-3">
          {r ? (
            <span className="flex items-center gap-2">
              <ScoreRing score={r.overall.score} min={r.overall.min} max={r.overall.max} size={34} />
              <span className="text-[12px] text-muted">{r.overall.label}</span>
            </span>
          ) : d.status === "running" ? (
            <span className="flex items-center gap-1.5 text-[13px] text-muted">
              <Loader2 className="size-3.5 animate-spin" /> {d.startedAt ? Math.max(0, Math.round((now - d.startedAt) / 1000)) : 0} s
            </span>
          ) : d.status === "queued" ? (
            <span className="text-[13px] text-muted">Waiting</span>
          ) : d.status === "error" ? (
            <span className="text-[13px] text-red-500" title={d.error}>
              Failed
            </span>
          ) : (
            <span className="text-[13px] text-muted">Not graded</span>
          )}
        </td>
        {reviewer?.criteria.map((c) => {
          const s = r?.criteria.find((x) => x.id === c.id);
          return (
            <td key={c.id} className="px-3 py-3 tabular-nums text-ink">
              {s?.score ?? (r ? "–" : "")}
            </td>
          );
        })}
        <td className="px-3 py-3 text-right">{r ? <ChevronDown className={cn("inline size-4 text-muted transition-transform", open && "rotate-180")} /> : null}</td>
      </tr>
      {open && r ? (
        <tr>
          <td colSpan={cols} className="bg-sand/50 px-5 py-5">
            <div className="flex flex-wrap items-center gap-2 pb-4">
              <p className="flex-1 text-[13px] text-muted">
                {words(d.text).toLocaleString("en-US")} words · reviewed in {d.seconds ?? Math.round(r.seconds)} s
              </p>
              <OpenInEditor d={d} reviewer={reviewer} />
            </div>
            <ReviewResultView result={r} className="max-w-[760px]" />
          </td>
        </tr>
      ) : null}
      {d.status === "error" && d.error ? (
        <tr>
          <td colSpan={cols} className="px-5 pb-3 text-[13px] text-red-500">
            {d.error}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function OpenInEditor({ d, reviewer }: { d: Doc; reviewer: Reviewer | null }) {
  return (
    <Link
      href={`/expert-feedback/review${reviewer ? `?reviewer=${encodeURIComponent(reviewer.id)}` : ""}`}
      onClick={() => handoff(d.text, "grade", { title: d.name })}
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-white"
    >
      Open in the editor
    </Link>
  );
}

