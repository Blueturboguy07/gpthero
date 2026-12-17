"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { api } from "@/lib/dashboard/client";
import { fmtDate, fmtNum } from "@/lib/dashboard/format";
import type { ScanRecord } from "@/lib/dashboard/types";

const CLASS_LABEL = { ai: "AI", mixed: "Mixed", human: "Human" } as const;

/** Print-styled report of one stored scan. Covers the app shell; "Print" saves it as a PDF. */
export function ScanReport({ id }: { id: string }) {
  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getScan(id).then(setScan).catch((e: Error) => setError(e.message));
  }, [id]);

  const s = scan?.summary;
  const r = scan?.result;
  return (
    <div id="report-root" className="fixed inset-0 z-50 overflow-auto bg-white" data-testid="scan-report">
      <style>{`@media print { body * { visibility: hidden !important; } #report-root, #report-root * { visibility: visible !important; } #report-root { position: absolute !important; inset: auto !important; left: 0; top: 0; width: 100%; overflow: visible !important; } .no-print { display: none !important; } }`}</style>
      <div className="mx-auto max-w-[760px] px-8 py-10 text-ink">
        <div className="no-print mb-8 flex items-center justify-between">
          <a href={`/dashboard/scans/${id}`} className="text-[14px] text-blue-600 hover:underline">Back to the scan</a>
          <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-full bg-gray-500 px-5 text-[14px] font-medium text-gray-50 hover:bg-gray-600">
            <Printer className="size-4" /> Print or save as PDF
          </button>
        </div>
        {error && <p className="text-[14px] text-muted">{error}</p>}
        {!scan && !error && <p className="text-[14px] text-muted">Loading report...</p>}
        {scan && s && r && (
          <>
            <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">GPTHero scan report</p>
            <h1 className="mt-1 text-[28px] font-semibold leading-tight">{scan.title}</h1>
            <p className="mt-1 text-[14px] text-muted">
              {scan.author} · {fmtDate(scan.created)} · {fmtNum(scan.words)} words
            </p>
            <table className="mt-8 w-full border-collapse text-[14px]">
              <tbody>
                <Row k="AI result" v={s.aiClass ? CLASS_LABEL[s.aiClass] : "Not scanned"} />
                <Row k="AI probability" v={s.aiProbability == null ? "Not scanned" : `${Math.round(s.aiProbability)}%`} />
                <Row k="Plagiarism" v={s.plagiarism == null ? (r.unavailable?.includes("plagiarism") ? "Not available in this build" : "Not scanned") : `${Math.round(s.plagiarism)}% similarity`} />
                <Row k="Expert feedback" v={s.reviewer == null ? "Not scanned" : `${Math.round(s.reviewer)} / 100`} />
              </tbody>
            </table>
            {r.feedback && (
              <section className="mt-8 break-inside-avoid">
                <h2 className="text-[18px] font-semibold">Feedback summary</h2>
                <p className="mt-2 text-[14px] leading-6">{r.feedback.summary}</p>
                <ul className="mt-3 space-y-2 text-[14px]">
                  {r.feedback.criteria?.map((c) => (
                    <li key={c.name}><span className="font-medium">{c.name} ({Math.round(c.score)}):</span> {c.comment}</li>
                  ))}
                </ul>
              </section>
            )}
            <section className="mt-8">
              <h2 className="text-[18px] font-semibold">Scanned text</h2>
              <p className="mt-2 whitespace-pre-wrap text-[14px] leading-6">{scan.text}</p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <tr className="border-b border-gray-100">
      <td className="py-2 pr-4 text-muted">{k}</td>
      <td className="py-2 font-medium">{v}</td>
    </tr>
  );
}
