"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** Lists the keys that this site stores in the browser, read live from localStorage and cookies. */
export function CookieTable() {
  const [rows, setRows] = useState<{ name: string; kind: string; size: number }[]>([]);
  const [confirm, setConfirm] = useState(false);
  const read = () => {
    const out: { name: string; kind: string; size: number }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      out.push({ name: k, kind: "Local storage", size: (localStorage.getItem(k) || "").length });
    }
    document.cookie.split(";").map((c) => c.trim()).filter(Boolean).forEach((c) => out.push({ name: c.split("=")[0], kind: "Cookie", size: c.length }));
    setRows(out);
  };
  useEffect(() => {
    const t = setTimeout(read, 0);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-label-md text-ink">Stored in this browser now</p>
        {confirm ? null : (
          <Button variant="small-outline" className="disabled:opacity-40" onClick={() => setConfirm(true)} disabled={rows.length === 0}>Clear local storage</Button>
        )}
      </div>
      {confirm ? (
        <div role="alertdialog" aria-label="Clear local storage" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 px-3 py-2">
          <p className="text-body-sm text-ink">Delete every key of this site in local storage? This also deletes the unsaved draft of the writing studio. You cannot undo this.</p>
          <div className="flex gap-2">
            <Button variant="small-outline" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="small-outline" className="text-red-500 ring-red-200" onClick={() => { localStorage.clear(); setConfirm(false); read(); }}>Clear</Button>
          </div>
        </div>
      ) : null}
      {rows.length === 0 ? <p className="mt-3 text-body-sm text-muted" data-testid="cookie-empty">Nothing is stored.</p> : (
        <table className="mt-3 w-full text-left text-body-sm"><tbody>
          {rows.map((r) => (<tr key={r.kind + r.name} className="border-t border-gray-75"><td className="py-2 font-mono text-[12px] text-ink">{r.name}</td><td className="py-2 text-muted">{r.kind}</td><td className="py-2 text-right text-muted">{r.size} chars</td></tr>))}
        </tbody></table>
      )}
    </div>
  );
}
