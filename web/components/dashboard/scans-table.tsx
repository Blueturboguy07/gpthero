"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, Folder, FolderOpen, FolderPlus, MoreHorizontal, ScanText, Search, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { api } from "@/lib/dashboard/client";
import { fmtDate } from "@/lib/dashboard/format";
import { FEATURE_LABELS, type FeatureKey, type Folder as FolderT, type ScanListItem } from "@/lib/dashboard/types";
import { useDashboard } from "./context";
import { useHosted } from "@/components/publik/publik-provider";

const PAGE = 10;
type SortKey = "name" | "created" | "prob" | "plag";

const TYPE_OPTS: [string, string][] = [["all", "All scan types"], ...(Object.entries(FEATURE_LABELS) as [FeatureKey, string][])];
const CREATED_OPTS: [string, string][] = [["all", "Any time"], ["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["month", "This month"]];
const RESULT_OPTS: [string, string][] = [["all", "All results"], ["ai", "AI generated"], ["mixed", "Mixed"], ["human", "Human"], ["none", "Not scanned"]];

function Filter({ label, value, opts, onChange, testid }: { label: string; value: string; opts: [string, string][]; onChange: (v: string) => void; testid: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const active = value !== "all";
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        data-testid={testid}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn("inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-[13px] text-ink focus-ring", active ? "border-blue-400 bg-blue-50" : "border-gray-400")}
      >
        {active ? opts.find((o) => o[0] === value)?.[1] : label}
        <ChevronDown className="size-3.5" />
      </button>
      {open && (
        <ul role="listbox" className="absolute left-0 top-9 z-30 min-w-[170px] rounded-xl border border-line bg-white p-1 shadow-depth4">
          {opts.map(([v, l]) => (
            <li key={v}>
              <button
                type="button"
                role="option"
                aria-selected={v === value}
                onClick={() => {
                  onChange(v);
                  setOpen(false);
                }}
                className={cn("w-full rounded-lg px-3 py-1.5 text-left text-[13px] hover:bg-gray-50", v === value && "font-semibold")}
              >
                {l}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const CLASS_STYLE = { ai: "bg-ai-100 text-ai-700", mixed: "bg-mixed-100 text-mixed-700", human: "bg-human-100 text-human-700" } as const;
const CLASS_LABEL = { ai: "AI generated", mixed: "Mixed", human: "Human" } as const;

function ProbRing({ pct }: { pct: number }) {
  const r = 8;
  const c = 2 * Math.PI * r;
  return (
    <span className="inline-flex items-center gap-3">
      <svg viewBox="0 0 20 20" className="size-5 -rotate-90" aria-hidden>
        <circle cx="10" cy="10" r={r} fill="none" stroke="#E9E9E9" strokeWidth="2.5" />
        <circle cx="10" cy="10" r={r} fill="none" stroke="#E5B92F" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} />
      </svg>
      <span className="leading-5">{pct}%</span>
    </span>
  );
}

/** Row menu. "Move to folder" shows only when onMove is given (folder chips have no move). */
function RowMenu({ onOpen, onRename, onMove, onDelete }: { onOpen: () => void; onRename: () => void; onMove?: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const item = (label: string, fn: () => void, danger?: boolean) => (
    <button
      type="button"
      role="menuitem"
      onClick={(e) => {
        e.stopPropagation();
        setOpen(false);
        fn();
      }}
      className={cn("w-full rounded-lg px-3 py-1.5 text-left text-[13px] hover:bg-gray-50", danger && "text-red-500")}
    >
      {label}
    </button>
  );
  return (
    <div className="relative" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Row menu" aria-haspopup="menu" aria-expanded={open} data-testid="row-menu" onClick={() => setOpen((v) => !v)} className="flex size-8 items-center justify-center rounded-full hover:bg-black/5 focus-ring">
        <MoreHorizontal className="size-5" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-30 w-[160px] rounded-xl border border-line bg-white p-1 shadow-depth4">
          {item("Open", onOpen)}
          {item("Rename", onRename)}
          {onMove ? item("Move to folder", onMove) : null}
          {item("Delete", onDelete, true)}
        </div>
      )}
    </div>
  );
}

type Dialog =
  | { kind: "new-folder" }
  | { kind: "rename"; scan: ScanListItem }
  | { kind: "move"; scan: ScanListItem }
  | { kind: "delete"; ids: string[] }
  | { kind: "rename-folder"; folder: FolderT }
  | { kind: "delete-folder"; folder: FolderT }
  | null;

export function ScansTable() {
  const hosted = useHosted();
  const where = hosted ? "from the server" : "from this computer";
  const router = useRouter();
  const { toast } = useToast();
  const { refresh } = useDashboard();
  const [scans, setScans] = useState<ScanListItem[] | null>(null);
  const [folders, setFolders] = useState<FolderT[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [fType, setFType] = useState("all");
  const [fCreated, setFCreated] = useState("all");
  const [fResult, setFResult] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "created", dir: -1 });
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog>(null);
  const [text, setText] = useState("");
  const [target, setTarget] = useState<string>("");

  const load = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([api.listScans(), api.listFolders()]);
      setScans(s);
      setFolders(f);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const [now] = useState(() => Date.now());
  const rows = useMemo(() => {
    const d0 = new Date();
    d0.setHours(0, 0, 0, 0);
    const mStart = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime();
    const needle = q.trim().toLowerCase();
    const out = (scans ?? []).filter((s) => {
      if (needle) {
        if (!s.title.toLowerCase().includes(needle) && !s.author.toLowerCase().includes(needle)) return false;
      } else if ((s.folder ?? null) !== folder) return false;
      if (fType !== "all" && !s.selected.includes(fType as FeatureKey)) return false;
      const t = new Date(s.created).getTime();
      if (fCreated === "today" && t < d0.getTime()) return false;
      if (fCreated === "7d" && t < now - 7 * 864e5) return false;
      if (fCreated === "30d" && t < now - 30 * 864e5) return false;
      if (fCreated === "month" && t < mStart) return false;
      if (fResult === "none" ? s.summary.aiClass !== null : fResult !== "all" && s.summary.aiClass !== fResult) return false;
      return true;
    });
    const val = (s: ScanListItem): number | string | null =>
      sort.key === "name" ? s.title.toLowerCase() : sort.key === "created" ? new Date(s.created).getTime() : sort.key === "prob" ? s.summary.aiProbability : s.summary.plagiarism;
    out.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
    return out;
  }, [scans, q, folder, fType, fCreated, fResult, sort, now]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const view = rows.slice(cur * PAGE, cur * PAGE + PAGE);
  const allOn = view.length > 0 && view.every((s) => sel.has(s.id));
  const reset = () => {
    setPage(0);
    setSel(new Set());
  };
  const th = (key: SortKey, label: string) => {
    const on = sort.key === key;
    return (
      <button type="button" className="inline-flex items-center gap-1" onClick={() => setSort({ key, dir: on ? (sort.dir === 1 ? -1 : 1) : key === "name" ? 1 : -1 })} aria-label={`Sort by ${label}`}>
        {label}
        {on ? sort.dir === 1 ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" /> : <ArrowUpDown className="size-3.5 text-gray-300" />}
      </button>
    );
  };

  const close = () => setDialog(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast({ kind: "success", message: ok });
      close();
      await load();
      await refresh();
    } catch (e) {
      toast({ kind: "error", message: (e as Error).message });
    }
  };

  const openDialog = (d: Dialog) => {
    setDialog(d);
    if (d?.kind === "new-folder") setText("");
    if (d?.kind === "rename") setText(d.scan.title);
    if (d?.kind === "rename-folder") setText(d.folder.name);
    if (d?.kind === "move") setTarget(d.scan.folder ?? "");
  };

  const folderName = folder ? folders.find((f) => f.id === folder)?.name : null;
  const th2 = "py-3 pr-3 text-left text-[13px] font-normal text-ink";
  const filtersOn = fType !== "all" || fCreated !== "all" || fResult !== "all" || q;

  const btn = "inline-flex h-10 items-center gap-2 rounded-full px-4 text-[13px] text-ink ring-1 ring-inset ring-gray-100 hover:bg-white focus-ring";
  const dlgBtn = "h-10 rounded-full px-5 text-[14px] font-medium focus-ring";

  return (
    <div className="px-6 pb-8 pt-2 md:px-8" data-testid="scans-page">
      <h1 className="flex items-center gap-3 text-[26px] font-medium leading-8 text-ink">
        <Folder className="size-7 fill-ink" /> {folderName ? (
          <span>
            <button type="button" className="hover:underline" onClick={() => { setFolder(null); reset(); }}>Scans</button>
            <span className="text-muted"> / </span>
            {folderName}
          </span>
        ) : "Scans"}
      </h1>
      {hosted ? (
        <p className="mt-2 text-[13px] text-muted" data-testid="hosted-history-note">
          Scan history in the hosted version is temporary.
        </p>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <label className="relative block w-full max-w-[320px]">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              reset();
            }}
            placeholder="Search name or author"
            aria-label="Search name or author"
            data-testid="scan-search"
            className="h-8 w-full rounded-full border border-gray-400 bg-white pl-9 pr-3 text-[13px] outline-none placeholder:text-muted focus:border-blue-400"
          />
        </label>
        <div className="flex gap-3">
          <button type="button" className={btn} data-testid="new-folder" onClick={() => openDialog({ kind: "new-folder" })}>
            <FolderPlus className="size-4" /> New folder
          </button>
          <Link href="/dashboard" className={btn}>
            <ScanText className="size-4" /> New scan
          </Link>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/replay" className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-400 px-4 text-[13px] text-ink hover:bg-white focus-ring">
          <Folder className="size-5 fill-ink" /> Writing Replays
        </Link>
        {folders.map((f) => (
          <span key={f.id} className={cn("inline-flex h-10 items-center rounded-lg border text-[13px] text-ink", folder === f.id ? "border-blue-400 bg-blue-50" : "border-gray-400")}>
            <button type="button" data-testid="folder-button" onClick={() => { setFolder(folder === f.id ? null : f.id); setQ(""); reset(); }} className="inline-flex h-full items-center gap-2 pl-4 pr-2 focus-ring">
              {folder === f.id ? <FolderOpen className="size-5" /> : <Folder className="size-5 fill-ink" />} {f.name}
            </button>
            <RowMenu onOpen={() => { setFolder(f.id); setQ(""); reset(); }} onRename={() => openDialog({ kind: "rename-folder", folder: f })} onDelete={() => openDialog({ kind: "delete-folder", folder: f })} />
          </span>
        ))}
      </div>

      <div className="mt-6 rounded-[20px] border border-gray-100 bg-white shadow-depth1">
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 p-8">
          <Filter testid="filter-type" label="Scan type" value={fType} opts={TYPE_OPTS} onChange={(v) => { setFType(v); reset(); }} />
          <Filter testid="filter-created" label="Created" value={fCreated} opts={CREATED_OPTS} onChange={(v) => { setFCreated(v); reset(); }} />
          <Filter testid="filter-result" label="AI result" value={fResult} opts={RESULT_OPTS} onChange={(v) => { setFResult(v); reset(); }} />
          {sel.size > 0 && (
            <div className="ml-auto flex items-center gap-3 text-[13px]" data-testid="bulk-bar">
              <span>{sel.size} selected</span>
              <button type="button" onClick={() => openDialog({ kind: "delete", ids: [...sel] })} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-red-500 ring-1 ring-inset ring-red-200 hover:bg-red-50 focus-ring">
                <Trash2 className="size-4" /> Delete
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto px-8 pb-6 pt-6">
          {scans === null && !error ? (
            <div className="flex h-40 items-center justify-center"><Spinner className="size-6" /></div>
          ) : error ? (
            <p className="py-12 text-center text-[14px] text-red-500">{error}</p>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center" data-testid="empty-state">
              <Folder className="size-10 text-gray-200" />
              <p className="mt-3 text-[16px] font-semibold text-ink">{filtersOn ? "No scans match" : folder ? "This folder is empty" : "No scans yet"}</p>
              <p className="mt-1 max-w-[360px] text-[14px] text-muted">{filtersOn ? "Change the search or the filters to see more scans." : folder ? "Move a scan here with its row menu." : (hosted ? "Scan a text and GPTHero saves the result here for a while." : "Scan a text and GPTHero saves the result here, on your computer.")}</p>
              {!filtersOn && !folder && (
                <Link href="/dashboard" className="mt-5 inline-flex h-10 items-center rounded-full bg-gray-500 px-5 text-[14px] font-medium text-gray-50 hover:bg-gray-600">New scan</Link>
              )}
            </div>
          ) : (
            <table className="w-full min-w-[900px]" data-testid="scans-table">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="w-11 pl-2 text-left">
                    <input type="checkbox" aria-label="Select all on this page" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(view.map((s) => s.id)))} className="size-4 accent-gray-500" />
                  </th>
                  <th className={th2}>{th("name", "Name")}</th>
                  <th className={th2}>Author</th>
                  <th className={th2}>{th("created", "Created")}</th>
                  <th className={th2}>AI Result</th>
                  <th className={th2}>{th("prob", "AI Probability")}</th>
                  <th className={th2}>{th("plag", "Plagiarism")}</th>
                  <th className={th2}>Feedback score</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {view.map((s) => {
                  const c = s.summary.aiClass;
                  const muted = <span className="text-muted">Not scanned</span>;
                  return (
                    <tr key={s.id} data-testid="scan-row" onClick={() => router.push(`/dashboard/scans/${s.id}`)} className="cursor-pointer border-b border-gray-100 text-[13px] last:border-b-0 hover:bg-blue-50">
                      <td className="w-10 pl-2 pt-1" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${s.title}`} checked={sel.has(s.id)} onChange={() => setSel((p) => { const n = new Set(p); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} className="size-4 accent-gray-500" />
                      </td>
                      <td className="max-w-[260px] truncate py-3.5 pr-3 text-ink">{s.title}</td>
                      <td className="py-3.5 pr-3 capitalize">{s.author}</td>
                      <td className="py-3.5 pr-3">{fmtDate(s.created)}</td>
                      <td className="py-3.5 pr-3">{c ? <span className={cn("w-max rounded-full px-2 py-1 text-[11px] font-medium", CLASS_STYLE[c])}>{CLASS_LABEL[c]}</span> : muted}</td>
                      <td className="py-3.5 pr-3">{s.summary.aiProbability !== null ? <ProbRing pct={s.summary.aiProbability} /> : muted}</td>
                      <td className="py-3.5 pr-3">{s.summary.plagiarism !== null ? `${s.summary.plagiarism}%` : muted}</td>
                      <td className="max-w-[150px] py-3.5 pr-3">{s.summary.reviewer !== null ? `${s.summary.reviewer}/100` : <span className="text-muted">—</span>}</td>
                      <td className="pl-2 pr-1">
                        <RowMenu onOpen={() => router.push(`/dashboard/scans/${s.id}`)} onRename={() => openDialog({ kind: "rename", scan: s })} onMove={() => openDialog({ kind: "move", scan: s })} onDelete={() => openDialog({ kind: "delete", ids: [s.id] })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {rows.length > 0 && (
            <div className="mt-4 flex items-center justify-between text-[13px] text-muted" data-testid="pagination">
              <span>
                {cur * PAGE + 1}-{Math.min(rows.length, cur * PAGE + PAGE)} of {rows.length}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Previous page" disabled={cur === 0} onClick={() => { setPage(cur - 1); setSel(new Set()); }} className="flex size-8 items-center justify-center rounded-full hover:bg-black/5 disabled:opacity-30"><ChevronLeft className="size-4" /></button>
                <span>Page {cur + 1} of {pages}</span>
                <button type="button" aria-label="Next page" disabled={cur >= pages - 1} onClick={() => { setPage(cur + 1); setSel(new Set()); }} className="flex size-8 items-center justify-center rounded-full hover:bg-black/5 disabled:opacity-30"><ChevronRight className="size-4" /></button>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal open={dialog !== null} onClose={close} width={420} labelledBy="dlg-title">
        {dialog && (
          <form
            className="p-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (dialog.kind === "new-folder") void run(() => api.createFolder(text), "Folder created.");
              else if (dialog.kind === "rename") void run(() => api.patchScan(dialog.scan.id, { title: text }), "Scan renamed.");
              else if (dialog.kind === "rename-folder") void run(() => api.renameFolder(dialog.folder.id, text), "Folder renamed.");
              else if (dialog.kind === "move") void run(() => api.patchScan(dialog.scan.id, { folder: target || null }), "Scan moved.");
              else if (dialog.kind === "delete") void run(async () => { await api.deleteScans(dialog.ids); setSel(new Set()); }, dialog.ids.length === 1 ? "Scan deleted." : `${dialog.ids.length} scans deleted.`);
              else if (dialog.kind === "delete-folder") void run(async () => { await api.deleteFolder(dialog.folder.id); if (folder === dialog.folder.id) setFolder(null); }, "Folder deleted. Its scans moved back to Scans.");
            }}
          >
            <h2 id="dlg-title" className="text-[18px] font-semibold leading-7 text-ink">
              {{ "new-folder": "New folder", rename: "Rename scan", "rename-folder": "Rename folder", move: "Move to folder", delete: "Delete scans", "delete-folder": "Delete folder" }[dialog.kind]}
            </h2>
            <div className="mt-4">
              {(dialog.kind === "new-folder" || dialog.kind === "rename" || dialog.kind === "rename-folder") && (
                <input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Name" data-testid="dialog-input" placeholder="Name" maxLength={80} className="h-10 w-full rounded-lg border border-gray-200 px-3 text-[14px] outline-none focus:border-blue-400" />
              )}
              {dialog.kind === "move" && (
                <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Folder" data-testid="dialog-select" className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-[14px] outline-none focus:border-blue-400">
                  <option value="">Scans (no folder)</option>
                  {folders.map((f) => (<option key={f.id} value={f.id}>{f.name}</option>))}
                </select>
              )}
              {dialog.kind === "delete" && <p className="text-[14px] leading-5 text-muted">{dialog.ids.length === 1 ? `GPTHero deletes this scan ${where}.` : `GPTHero deletes these ${dialog.ids.length} scans ${where}.`} You cannot undo this.</p>}
              {dialog.kind === "delete-folder" && <p className="text-[14px] leading-5 text-muted">GPTHero deletes the folder &quot;{dialog.folder.name}&quot;. Its scans move back to Scans.</p>}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={close} className={cn(dlgBtn, "ring-1 ring-inset ring-gray-100 hover:bg-gray-50")}>Cancel</button>
              <button type="submit" data-testid="dialog-confirm" disabled={(dialog.kind === "rename" || dialog.kind === "rename-folder") && !text.trim()} className={cn(dlgBtn, dialog.kind.startsWith("delete") ? "bg-red-500 text-white hover:opacity-90" : "bg-gray-500 text-gray-50 hover:bg-gray-600", "disabled:opacity-40")}>
                {dialog.kind.startsWith("delete") ? "Delete" : dialog.kind === "move" ? "Move" : "Save"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}


