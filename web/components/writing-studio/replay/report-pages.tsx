"use client";

import Link from "next/link";
import { BugButton } from "@/components/report/bug-button";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, FileClock, Loader2, PenLine } from "lucide-react";
import { GPTHeroMark } from "@/components/site/wordmark";
import { getReplay, listReplays, studioError } from "@/lib/writing-studio/api";
import { clearDraft } from "@/lib/writing-studio/draft";
import type { ReplayRecord, ReplaySummary } from "@/lib/writing-studio/types";
import { WritingReport } from "./writing-report";

/** Loads one replay by id and shows its Writing Report. */
export function ReportById({ id, shared = false }: { id: string; shared?: boolean }) {
  const [rec, setRec] = useState<ReplayRecord | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getReplay(id)
      .then((r) => alive && setRec(r))
      .catch((e) => alive && setErr(studioError(e)));
    return () => {
      alive = false;
    };
  }, [id]);
  if (err)
    return (
      <Shell>
        <div className="mx-auto max-w-[520px] rounded-2xl border border-line bg-white p-8 text-center">
          <FileClock className="mx-auto size-8 text-gray-300" strokeWidth={1.25} />
          <p className="mt-3 text-[16px] font-medium text-ink">This writing replay could not be opened</p>
          <p className="mt-1 text-[14px] text-muted">{err}</p>
          <Link href="/replay" className="mt-5 inline-flex h-10 items-center rounded-full bg-ink px-5 text-[14px] font-medium text-white">
            See all replays
          </Link>
        </div>
      </Shell>
    );
  if (!rec)
    return (
      <Shell>
        <p className="flex items-center justify-center gap-2 text-[14px] text-muted">
          <Loader2 className="size-4 animate-spin" /> Loading the writing replay…
        </p>
      </Shell>
    );
  return <WritingReport rec={rec} shared={shared} />;
}

function Shell({ children, title = "Writing Report" }: { children: React.ReactNode; title?: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-sand">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-[#FBFAF8] px-4 sm:px-6">
        <Link href="/authorship" className="flex items-center gap-2 rounded-md p-1 text-[14px] font-medium text-ink hover:bg-black/5">
          <GPTHeroMark className="size-6" /> GPTHero {title}
        </Link>
        <BugButton className="ml-auto" />
      </header>
      <main className="flex-1 px-4 py-10 sm:px-6">{children}</main>
    </div>
  );
}

/** All saved replays of this GPTHero engine, newest first; open one, or start writing. */
export function ReplayList({ title = "Writing Report" }: { title?: string }) {
  const router = useRouter();
  const [list, setList] = useState<ReplaySummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => {
    listReplays()
      .then((r) => setList(r.replays))
      .catch((e) => setErr(studioError(e)));
  }, []);
  return (
    <Shell title={title}>
      <div className="mx-auto max-w-[880px]">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex-1">
            <h1 className="text-[28px] font-semibold tracking-[-0.5px] text-ink">Writing replays</h1>
            <p className="mt-1 text-[14px] text-muted">Every document written in the GPTHero editor keeps a replay. Open one to see its Writing Report.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              clearDraft();
              router.push("/authorship/write");
            }}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-white hover:bg-gray-600"
            data-testid="start-writing"
          >
            <PenLine className="size-4" /> Start writing
          </button>
        </div>
        <form
          className="mt-6 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const m = code.trim().match(/(w-[A-Za-z0-9]+)/);
            if (m) router.push(`/replay/${m[1]}`);
          }}
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Paste a replay link or id (w-...)"
            className="h-10 flex-1 rounded-full border border-line bg-white px-4 text-[14px] outline-none focus:border-gray-400"
            aria-label="Replay link or id"
          />
          <button type="submit" className="h-10 rounded-full px-4 text-[14px] text-ink ring-1 ring-inset ring-line hover:bg-white">
            Open
          </button>
        </form>
        <div className="mt-6 overflow-hidden rounded-2xl border border-line bg-white">
          {err ? <p className="p-6 text-[14px] text-red-500">{err}</p> : null}
          {!list && !err ? (
            <p className="flex items-center gap-2 p-6 text-[14px] text-muted">
              <Loader2 className="size-4 animate-spin" /> Loading
            </p>
          ) : null}
          {list && !list.length ? <p className="p-6 text-[14px] text-muted">No replays yet. Start writing and GPTHero records the process as you type.</p> : null}
          {list?.length ? (
            <ul className="divide-y divide-line" data-replay-list>
              {list.map((r) => (
                <li key={r.id}>
                  <Link href={`/writing-report?id=${r.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-gray-50">
                    <FileClock className="size-5 shrink-0 text-muted" strokeWidth={1.5} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">{r.title || "Untitled Document"}</span>
                      <span className="block text-[12px] text-muted">
                        {new Date(r.updated_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · {r.words.toLocaleString("en-US")} words ·{" "}
                        {r.events.toLocaleString("en-US")} edits
                      </span>
                    </span>
                    <ArrowRight className="size-4 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </Shell>
  );
}
