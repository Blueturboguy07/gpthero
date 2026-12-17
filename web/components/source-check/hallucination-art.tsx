import type { ReactNode } from "react";
import { BookOpen, Check, ChevronDown, ClipboardCheck, HelpCircle, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { MiniRing } from "./illustrations";

// Own HTML mockups for the /hallucination-detector landing page. All names, titles and texts are invented.

const DOC_TEXT =
  "City trees do more than give shade. On a hot afternoon a street lined with tall trees can be several degrees cooler " +
  "than a bare street a block away, and the effect lasts into the evening. Planners now count trees the way they count " +
  "bus stops and drains, as part of the basic work of a city. Older neighborhoods often have the most trees, while new " +
  "districts wait decades for young trees to grow. Across the country, cities now plant thousands of trees each year.";

/** Browser-like frame with three dots and a document card that fades out at the bottom. */
function DocWindow({ className, docClassName }: { className?: string; docClassName?: string }) {
  return (
    <div className={cn("rounded-[20px] bg-[#FBFAF8] px-5 pt-4 shadow-depth2", className)}>
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-3 rounded-full bg-gray-100" />
        ))}
      </div>
      <div
        className={cn(
          "relative mt-5 h-[300px] overflow-hidden rounded-t-[18px] bg-white px-6 pt-6 text-[14px] leading-6 text-ink shadow-depth1",
          docClassName,
        )}
      >
        <p>{DOC_TEXT}</p>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-b from-white/0 via-white/80 to-white" />
      </div>
    </div>
  );
}

type Row = { ok: boolean; label: string };

const REFS: Row[] = [
  { ok: true, label: "Moreno, A. (2016). Street trees and summer heat." },
  { ok: true, label: "Clarke, J., Patel, R., and Wu, S. (2019). Shade maps." },
  { ok: false, label: "Lindgren, P. (2011). Urban canopy and sleep quality." },
];

const CLAIMS: Row[] = [
  { ok: true, label: "Tree-lined streets can be several degrees cooler." },
  { ok: true, label: "The cooling effect lasts into the evening hours." },
  { ok: false, label: "New districts plant more trees than old ones." },
];

function RowList({ rows }: { rows: Row[] }) {
  return (
    <ul className="mt-4 space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center gap-2.5 text-[13px] text-ink">
          <span
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded-full",
              r.ok ? "bg-human-100 text-human-700" : "bg-red-100 text-red-500",
            )}
          >
            {r.ok ? <Check className="size-3" strokeWidth={2.5} /> : <X className="size-3" strokeWidth={2.5} />}
          </span>
          <span className="min-w-0 flex-1 truncate">{r.label}</span>
          <ChevronDown className="size-4 shrink-0" strokeWidth={2} />
        </li>
      ))}
    </ul>
  );
}

function ResultCard({
  icon,
  title,
  ring,
  summary,
  rows,
  className,
}: {
  icon: ReactNode;
  title: string;
  ring: { value: number; color: string };
  summary: ReactNode;
  rows: Row[];
  className?: string;
}) {
  return (
    <div className={cn("w-[246px] bg-white px-6 py-5", className)}>
      <p className="flex items-center gap-3 text-[14px] font-medium text-ink">
        {icon}
        {title}
      </p>
      <div className="mt-4 flex items-center gap-4">
        <MiniRing value={ring.value} color={ring.color} size={46} stroke={5} track="#EBEBEB" />
        <p className="whitespace-nowrap text-[12px] text-ink">{summary}</p>
      </div>
      <RowList rows={rows} />
    </div>
  );
}

export function BibliographyCard({ className }: { className?: string }) {
  return (
    <ResultCard
      className={className}
      icon={<BookOpen className="size-5 text-muted" strokeWidth={1.4} />}
      title="Bibliography scan"
      ring={{ value: 50, color: "#00703C" }}
      summary={
        <>
          <span className="text-[14px]">3/6</span> references found.
        </>
      }
      rows={REFS}
    />
  );
}

export function ClaimCard({ className }: { className?: string }) {
  return (
    <ResultCard
      className={className}
      icon={<ClipboardCheck className="size-5 text-muted" strokeWidth={1.4} />}
      title="Claim check"
      ring={{ value: 80, color: "#5984EF" }}
      summary={
        <>
          <span className="text-[14px]">12/15</span> claims supported.
        </>
      }
      rows={CLAIMS}
    />
  );
}

/** Row 1 media: the document with both result cards side by side. */
export function SourceCheckOverviewArt() {
  return (
    <div className="relative mx-auto w-full max-w-[620px] pb-[60px] sm:pb-[120px]" aria-hidden>
      <DocWindow className="w-[72%] max-sm:w-[78%]" docClassName="mx-6 max-sm:mx-2 max-sm:px-3 max-sm:text-[11px] max-sm:leading-5 max-sm:h-[230px]" />
      <div className="absolute bottom-0 right-0 flex origin-bottom-right overflow-hidden rounded-xl shadow-depth4 max-sm:scale-[0.68]">
        <BibliographyCard className="border-r border-line" />
        <ClaimCard />
      </div>
    </div>
  );
}

/** Row 2 media: the document with the bibliography card. */
export function BibliographyArt() {
  return (
    <div className="relative mx-auto w-full max-w-[520px] pb-12" aria-hidden>
      <DocWindow className="w-[86%]" docClassName="ml-6" />
      <div className="absolute bottom-0 right-0 overflow-hidden rounded-xl shadow-depth4">
        <BibliographyCard className="w-[288px]" />
      </div>
    </div>
  );
}

/** Row 3 media: the document with the claim card. */
export function ClaimArt() {
  return (
    <div className="relative mx-auto w-full max-w-[520px] pb-12" aria-hidden>
      <DocWindow className="w-[86%]" docClassName="ml-6" />
      <div className="absolute bottom-0 right-0 overflow-hidden rounded-xl shadow-depth4">
        <ClaimCard className="w-[266px]" />
      </div>
    </div>
  );
}

/** Row 4 media: one suggested source with its relevance, stance and the reason. */
export function SuggestionArt() {
  return (
    <div className="mx-auto w-full max-w-[500px] rounded-[20px] bg-[#FBFAF8] px-5 pt-4 shadow-depth2 sm:px-12" aria-hidden>
      <div className="flex gap-2 sm:-ml-7">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-3 rounded-full bg-gray-100" />
        ))}
      </div>
      <div className="relative mt-6 h-[330px] overflow-hidden rounded-t-[18px] border border-b-0 border-line bg-white px-5 pt-4">
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap rounded bg-human-75 px-1.5 py-0.5 text-[12px] text-human-700">Relevance: 72%</span>
          <span className="whitespace-nowrap rounded bg-blue-400 px-1.5 py-0.5 text-[12px] text-white">Supports claim</span>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-gray-400 px-3 py-1 text-[13px] text-ink">
            Why <HelpCircle className="size-4" strokeWidth={1.6} />
          </span>
        </div>
        <p className="mt-3 text-[14px] text-ink">
          [3] <span className="font-medium underline underline-offset-2">Shade, Heat and Street Design in Mid-Size Cities</span>
        </p>
        <p className="mt-3 text-[13px] text-ink">Okafor, N., Brandt, L., &amp; Silva, T.</p>
        <div className="-mx-5 mt-3 border-t border-line" />
        <p className="mt-3 flex gap-2.5 text-[15px] leading-[23px] text-ink">
          <HelpCircle className="mt-1 size-4 shrink-0" strokeWidth={1.6} />
          <span>
            The study measured air temperature on 40 streets and found that streets with a full tree canopy stayed cooler in the
            afternoon. It also reports that the gap was smaller on windy days, so the claim holds for calm, hot weather.
          </span>
        </p>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[45%] bg-gradient-to-b from-white/0 via-white/75 to-white" />
      </div>
    </div>
  );
}
