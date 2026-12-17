"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  BookOpenCheck,
  Briefcase,
  Check,
  ClipboardList,
  Copy,
  GraduationCap,
  LayoutGrid,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { extract, errorMessage } from "@/lib/scan/engine";
import { deleteReviewer, generateReviewer, listReviewers, listTemplates, saveReviewer, studioError } from "@/lib/writing-studio/api";
import type { Reviewer } from "@/lib/writing-studio/types";
import { ReviewerIcon } from "./reviewer-icon";
import { isHostedClient } from "@/lib/publik/client";

export const TONES = ["Encouraging", "Neutral", "Direct", "Strict"] as const;
export const GRADE_LEVELS = ["Middle school", "High school", "Undergraduate", "Graduate", "Professional"] as const;

type View = "All" | "Professional" | "Academic" | "Exam types" | "Yours" | "create";

let templateCache: Reviewer[] | null = null;

/** Template library + saved custom reviewers. */
export function useReviewers() {
  const [templates, setTemplates] = useState<Reviewer[] | null>(templateCache);
  const [custom, setCustom] = useState<Reviewer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const reload = () =>
    Promise.all([templateCache ? Promise.resolve({ templates: templateCache }) : listTemplates(), listReviewers()])
      .then(([t, c]) => {
        templateCache = t.templates;
        setTemplates(t.templates);
        setCustom(c.reviewers);
        setError(null);
      })
      .catch((e) => setError(studioError(e)));
  useEffect(() => {
    void reload();
  }, []);
  return { templates, custom, error, reload };
}

export function shareLink(r: Reviewer) {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/expert-feedback/review?reviewer=${encodeURIComponent(r.id)}`;
}

/** Full-screen dialog shell (portal, Esc closes, overlay click closes). */
function Dialog({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = o;
    };
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[4px] animate-overlay-in" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex h-[min(720px,calc(100dvh-24px))] w-full max-w-[1060px] overflow-hidden rounded-3xl bg-sand shadow-depth4 animate-modal-in"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 flex size-9 items-center justify-center rounded-full text-muted hover:bg-black/5 focus-ring"
        >
          <X className="size-5" />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Choose a reviewer: the template library grouped by category, your saved reviewers, and
 * "Create your own" (description + optional rubric file + tone + grade level -> generated reviewer to adjust).
 */
export function ReviewerPicker({
  open,
  onClose,
  onPick,
  initialView = "All",
}: {
  open: boolean;
  onClose: () => void;
  onPick: (r: Reviewer) => void;
  initialView?: View;
}) {
  const { templates, custom, error, reload } = useReviewers();
  const [view, setView] = useState<View>(initialView);
  const [q, setQ] = useState("");
  // Each time the dialog opens, start on the requested view (adjusted during render, not in an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setView(initialView);
  }

  const all = useMemo(() => [...(templates ?? []), ...custom], [templates, custom]);
  const count = (v: View) =>
    v === "All" ? all.length : v === "Yours" ? custom.length : (templates ?? []).filter((t) => t.category === v).length;
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = view === "All" ? all : view === "Yours" ? custom : (templates ?? []).filter((t) => t.category === view);
    if (ql) list = all.filter((t) => `${t.name} ${t.summary} ${t.group ?? ""} ${t.doc_type ?? ""}`.toLowerCase().includes(ql));
    return list;
  }, [view, q, all, custom, templates]);
  const groups = useMemo(() => {
    const m = new Map<string, Reviewer[]>();
    for (const t of shown) {
      const g = t.custom ? "Your reviewers" : `${t.category} · ${t.group ?? "Other"}`;
      m.set(g, [...(m.get(g) ?? []), t]);
    }
    return [...m.entries()];
  }, [shown]);

  const NAV: { key: View; label: string; icon: ReactNode }[] = [
    { key: "All", label: "All", icon: <LayoutGrid className="size-4" /> },
    { key: "Professional", label: "Professional", icon: <Briefcase className="size-4" /> },
    { key: "Academic", label: "Academic", icon: <GraduationCap className="size-4" /> },
    { key: "Exam types", label: "Exam types", icon: <ClipboardList className="size-4" /> },
    { key: "Yours", label: "Your reviewers", icon: <Sparkles className="size-4" /> },
  ];

  return (
    <Dialog open={open} onClose={onClose} label="Choose a reviewer">
      <div className="flex w-full flex-col md:flex-row">
        <nav className="flex shrink-0 flex-col gap-1 border-line p-6 max-md:border-b md:w-[320px] md:border-r md:p-8" aria-label="Reviewer categories">
          <h2 className="text-[26px] font-semibold leading-8 tracking-[-0.4px] text-strong max-md:pr-10">Pick a reviewer for your draft</h2>
          <p className="mt-2 text-[14px] text-muted">
            None fits?{" "}
            <button type="button" className="underline underline-offset-2 hover:text-ink" onClick={() => setView("create")}>
              Build your own
            </button>
          </p>
          <label className="relative mt-5 max-md:hidden">
            <span className="sr-only">Search reviewers</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                if (view === "create") setView("All");
              }}
              placeholder="Search"
              className="h-9 w-full rounded-full border border-gray-300 bg-transparent pl-9 pr-3 text-[14px] outline-none placeholder:text-muted focus:border-gray-500"
            />
          </label>
          <ul className="mt-4 flex gap-1 overflow-x-auto md:flex-col">
            {NAV.map((n) => (
              <li key={n.key}>
                <button
                  type="button"
                  onClick={() => {
                    setView(n.key);
                    setQ("");
                  }}
                  aria-current={view === n.key}
                  className={cn(
                    "flex h-10 w-full items-center gap-3 whitespace-nowrap rounded-xl px-3 text-[14px] text-ink hover:bg-black/[.04]",
                    view === n.key && "bg-black/[.07]",
                  )}
                >
                  {n.icon}
                  <span className="flex-1 text-left">{n.label}</span>
                  <span className="text-[13px] tabular-nums text-muted">{count(n.key)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="my-3 h-px bg-line max-md:hidden" />
          <button
            type="button"
            onClick={() => setView("create")}
            aria-current={view === "create"}
            className={cn("flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] text-ink hover:bg-black/[.04]", view === "create" && "bg-black/[.07]")}
            data-testid="create-reviewer"
          >
            <Plus className="size-4" /> Create your own
          </button>
        </nav>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-6 md:p-10">
          {view === "create" ? (
            <ReviewerCreator
              onSaved={(r) => {
                void reload();
                onPick(r);
              }}
            />
          ) : (
            <>
              {error ? <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-[14px] text-red-500">{error}</p> : null}
              {!templates && !error ? <Loader2 className="size-5 animate-spin text-muted" /> : null}
              {templates && !shown.length ? (
                <p className="text-[14px] text-muted">{view === "Yours" ? "You have no saved reviewers yet. Create your own." : "No reviewer matches your search."}</p>
              ) : null}
              <div className="flex flex-col gap-6">
                {groups.map(([g, list]) => (
                  <section key={g}>
                    <h3 className="mb-2 text-[13px] font-medium text-muted">{g}</h3>
                    <ul className="grid gap-3 lg:grid-cols-2">
                      {list.map((t) => (
                        <li key={t.id} className="relative">
                          <button
                            type="button"
                            onClick={() => onPick(t)}
                            data-reviewer={t.id}
                            className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-left shadow-depth0 transition-shadow hover:shadow-depth2 focus-ring"
                          >
                            <ReviewerIcon reviewer={t} size={36} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[15px] font-medium text-ink">{t.name}</span>
                              <span className="block truncate text-[12px] text-muted">{t.summary || t.doc_type}</span>
                            </span>
                          </button>
                          {t.custom ? (
                            <button
                              type="button"
                              aria-label={`Delete ${t.name}`}
                              onClick={async () => {
                                await deleteReviewer(t.id).catch(() => null);
                                void reload();
                              }}
                              className="absolute right-2 top-2 rounded-full p-1.5 text-muted hover:bg-gray-50 hover:text-red-500"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

const IDEAS = [
  { label: "History essays (grade 10)", text: "Review grade 10 history essays. Check the thesis, the use of primary sources with citations, and whether each paragraph explains why the evidence matters." },
  { label: "Grant proposals", text: "Review short grant proposals for a community fund. Check the problem statement, a realistic budget, measurable outcomes and a clear timeline." },
  { label: "Short fiction", text: "Review short stories for a creative writing class. Focus on character, dialogue that sounds natural, and an ending that pays off the opening." },
];

/** "Create your own": description + optional rubric file + tone + grade level -> generated reviewer -> editor -> save. */
export function ReviewerCreator({ onSaved }: { onSaved: (r: Reviewer) => void }) {
  const [desc, setDesc] = useState("");
  const [tone, setTone] = useState<string>("Neutral");
  const [grade, setGrade] = useState<string>("");
  const [rubric, setRubric] = useState<{ name: string; text: string } | null>(null);
  const [busy, setBusy] = useState<"file" | "gen" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Reviewer | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (busy !== "gen") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const generate = async () => {
    if (desc.trim().length < 10) {
      setErr("Describe what the reviewer should look for (at least 10 characters).");
      return;
    }
    setElapsed(0);
    setBusy("gen");
    setErr(null);
    try {
      const r = await generateReviewer({ description: desc, rubric_text: rubric?.text, tone, grade_level: grade || undefined });
      setDraft(r.reviewer);
    } catch (e) {
      setErr(studioError(e));
    } finally {
      setBusy(null);
    }
  };

  if (draft) return <ReviewerEditor initial={draft} onBack={() => setDraft(null)} onSaved={onSaved} />;

  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-stretch pt-2 md:pt-8">
      <h2 className="text-center text-[24px] font-semibold leading-8 text-ink md:text-[28px] md:leading-9">What should your reviewer look for?</h2>
      <p className="mt-2 text-center text-[15px] text-muted">Describe how you want documents to be reviewed.</p>
      <div className="mt-6 rounded-3xl border border-line bg-white p-4 shadow-depth2">
        <label htmlFor="reviewer-desc" className="sr-only">
          Reviewer instructions
        </label>
        <textarea
          id="reviewer-desc"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={4}
          placeholder="Check the abstracts of research papers. Is the question clear? Are the methods, results and limits easy to follow? Suggest more precise wording."
          className="w-full resize-none bg-transparent text-[15px] leading-6 text-ink outline-none placeholder:text-gray-300"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-ink hover:bg-gray-50"
          >
            {busy === "file" ? <Loader2 className="size-4 animate-spin" /> : rubric ? <Paperclip className="size-4" /> : <Plus className="size-4" />}
            {rubric ? (
              <span className="max-w-[180px] truncate">
                {rubric.name} · {rubric.text.length.toLocaleString("en-US")} chars
              </span>
            ) : (
              "Attach a rubric or guidelines"
            )}
          </button>
          {rubric ? (
            <button type="button" aria-label="Remove rubric" onClick={() => setRubric(null)} className="rounded-full p-1 text-muted hover:bg-gray-50">
              <X className="size-3.5" />
            </button>
          ) : null}
          <select
            aria-label="Tone"
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="h-8 rounded-lg bg-gray-50 px-2 text-[13px] text-ink outline-none"
          >
            {TONES.map((t) => (
              <option key={t} value={t}>
                Tone: {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Grade level"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            className="h-8 rounded-lg bg-gray-50 px-2 text-[13px] text-ink outline-none"
          >
            <option value="">Grade level: any</option>
            {GRADE_LEVELS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => void generate()}
            disabled={busy === "gen"}
            aria-label="Create the reviewer"
            data-testid="generate-reviewer"
            className="flex size-9 items-center justify-center rounded-full bg-ink text-white hover:bg-gray-600 disabled:opacity-60"
          >
            {busy === "gen" ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
          </button>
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
            setBusy("file");
            setErr(null);
            try {
              const r = await extract(f);
              setRubric({ name: f.name, text: r.text });
            } catch (x) {
              setErr(errorMessage(x));
            } finally {
              setBusy(null);
            }
          }}
        />
      </div>
      {busy === "gen" ? (
        <p className="mt-3 text-center text-[13px] text-muted" aria-live="polite">
          {isHostedClient() ? "The model" : "The local model"} is writing the rubric… {elapsed} s
        </p>
      ) : null}
      {err ? (
        <p role="alert" className="mt-3 text-center text-[14px] text-red-500">
          {err}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {IDEAS.map((i) => (
          <button key={i.label} type="button" onClick={() => setDesc(i.text)} className="h-9 rounded-full bg-[#E1E7F8] px-4 text-[14px] text-ink hover:bg-[#d4ddf5]">
            {i.label}
          </button>
        ))}
      </div>
      <div className="mt-8 grid gap-6 rounded-2xl bg-white/70 p-6 sm:grid-cols-[1fr_200px]">
        <div>
          <h3 className="text-[16px] font-semibold text-blue-600">What happens next?</h3>
          <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-[14px] text-ink">
            <li>Check and adjust the criteria.</li>
            <li>Review one document or grade several.</li>
            <li>Copy its link for others on this server. The link works on this server only.</li>
          </ol>
        </div>
        <div className="flex flex-col items-center justify-center rounded-xl bg-blue-50 p-4 text-center">
          <BookOpenCheck className="size-6 text-blue-500" strokeWidth={1.5} />
          <p className="mt-2 text-[13px] text-ink">{isHostedClient() ? "Saved reviewers stay on GPTHero's server for a while." : "Saved reviewers stay in your local GPTHero engine."}</p>
        </div>
      </div>
    </div>
  );
}

/** Adjust a generated (or saved) reviewer, then save it. */
export function ReviewerEditor({ initial, onBack, onSaved }: { initial: Reviewer; onBack?: () => void; onSaved: (r: Reviewer) => void }) {
  const [r, setR] = useState<Reviewer>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Reviewer | null>(initial.id.startsWith("r-") ? initial : null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<Reviewer>) => {
    setR((x) => ({ ...x, ...patch }));
    setSaved(null);
  };
  const setCrit = (i: number, patch: Partial<Reviewer["criteria"][number]>) =>
    set({ criteria: r.criteria.map((c, k) => (k === i ? { ...c, ...patch } : c)) });

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const s = await saveReviewer(r);
      setSaved(s);
      setR(s);
      return s;
    } catch (e) {
      setErr(studioError(e));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const input = "w-full rounded-lg border border-line bg-white px-3 py-2 text-[14px] text-ink outline-none focus:border-gray-400";
  return (
    <div className="mx-auto flex max-w-[680px] flex-col gap-4" data-reviewer-editor>
      <div className="flex items-center gap-3">
        <ReviewerIcon reviewer={r} size={40} />
        <div className="flex-1">
          <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Your reviewer</p>
          <input aria-label="Reviewer name" value={r.name} onChange={(e) => set({ name: e.target.value })} className="w-full bg-transparent text-[22px] font-semibold text-ink outline-none" />
        </div>
      </div>
      <label className="block">
        <span className="text-[13px] font-medium text-ink">What it checks</span>
        <input value={r.summary} onChange={(e) => set({ summary: e.target.value })} className={cn(input, "mt-1")} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="text-[13px] font-medium text-ink">Top score</span>
          <select value={r.scale.max} onChange={(e) => set({ scale: { ...r.scale, max: Number(e.target.value) } })} className={cn(input, "mt-1")}>
            {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <option key={n} value={n}>
                {r.scale.min} to {n}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[13px] font-medium text-ink">Tone</span>
          <select value={r.tone ?? "Neutral"} onChange={(e) => set({ tone: e.target.value })} className={cn(input, "mt-1")}>
            {TONES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[13px] font-medium text-ink">Grade level</span>
          <select value={r.grade_level ?? ""} onChange={(e) => set({ grade_level: e.target.value || undefined })} className={cn(input, "mt-1")}>
            <option value="">Any</option>
            {GRADE_LEVELS.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
      </div>
      <div>
        <p className="text-[13px] font-medium text-ink">Criteria</p>
        <ul className="mt-2 flex flex-col gap-2">
          {r.criteria.map((c, i) => (
            <li key={i} className="rounded-xl border border-line bg-white p-3" data-criterion-edit>
              <div className="flex items-center gap-2">
                <input aria-label="Criterion name" value={c.name} onChange={(e) => setCrit(i, { name: e.target.value })} className="flex-1 bg-transparent text-[14px] font-medium text-ink outline-none" />
                <button
                  type="button"
                  aria-label="Remove criterion"
                  disabled={r.criteria.length <= 1}
                  onClick={() => set({ criteria: r.criteria.filter((_, k) => k !== i) })}
                  className="rounded-full p-1 text-muted hover:bg-gray-50 hover:text-red-500 disabled:opacity-30"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <textarea
                aria-label="Criterion description"
                value={c.description}
                rows={2}
                onChange={(e) => setCrit(i, { description: e.target.value })}
                className="mt-1 w-full resize-none bg-transparent text-[13px] leading-5 text-muted outline-none"
              />
              {c.guidance ? <p className="text-[12px] leading-5 text-muted/80">Top score: {c.guidance}</p> : null}
            </li>
          ))}
        </ul>
        {r.criteria.length < 8 ? (
          <button
            type="button"
            onClick={() => set({ criteria: [...r.criteria, { id: `c${r.criteria.length + 1}`, name: "New criterion", description: "" }] })}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-white"
          >
            <Plus className="size-3.5" /> Add a criterion
          </button>
        ) : null}
      </div>
      {r.focus ? (
        <label className="block">
          <span className="text-[13px] font-medium text-ink">Instructions for the reviewer</span>
          <textarea value={r.focus} rows={3} onChange={(e) => set({ focus: e.target.value })} className={cn(input, "mt-1 resize-none")} />
        </label>
      ) : null}
      {err ? <p className="text-[14px] text-red-500">{err}</p> : null}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {onBack ? (
          <button type="button" onClick={onBack} className="h-10 rounded-full px-4 text-[14px] text-ink hover:bg-black/5">
            Back
          </button>
        ) : null}
        <span className="flex-1" />
        {saved ? (
          <>
          <span className="text-[12px] text-muted">This link works on this server only.</span>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(shareLink(saved));
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                /* blocked */
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-blue-100 px-4 text-[14px] font-medium text-blue-600 hover:bg-[#c5d4fa]"
            data-share-link={shareLink(saved)}
            title="This link works on this server only."
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Link copied" : "Copy link"}
          </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] text-ink ring-1 ring-inset ring-line hover:bg-white disabled:opacity-60"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : null} Save
          </button>
        )}
        <button
          type="button"
          onClick={async () => {
            const s = saved ?? (await save());
            if (s) onSaved(s);
          }}
          disabled={saving}
          data-testid="use-reviewer"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-[14px] font-medium text-white hover:bg-gray-600 disabled:opacity-60"
        >
          Save and use <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
