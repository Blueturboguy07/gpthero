import type { ReactNode } from "react";
import { FileText, Folder, Home, Plus } from "lucide-react";
import { cn } from "@/lib/cn";

// Own drawings and HTML mockups for the source-check landing pages. All names and texts are invented.

/** Small ring with a value in the middle (static, for mockups). */
export function MiniRing({
  value,
  color,
  size = 72,
  stroke = 8,
  track = "#EEEEEE",
  children,
}: {
  value: number;
  color: string;
  size?: number;
  stroke?: number;
  track?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${(c * Math.max(0, Math.min(100, value))) / 100} ${c}`}
          strokeLinecap="butt"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/* ---------------------------------------------------------------- 3 steps */

export function StepPasteMockup() {
  return (
    <div className="relative h-[220px] overflow-hidden rounded-md bg-[#E3E9F8]" aria-hidden>
      <div className="absolute inset-y-0 left-0 w-[32px] bg-[#D3DCF3]">
        <span className="mx-auto mt-10 flex size-[16px] items-center justify-center rounded-sm bg-white text-[11px] text-ink">
          +
        </span>
      </div>
      <div className="absolute left-[53px] top-[34px] h-[154px] w-[166px] rounded-md border border-gray-100 bg-white p-3 text-[10px] text-gray-300">
        Paste text
      </div>
      <div className="absolute left-[240px] top-[34px] w-[80px] space-y-[9px] text-[8px] text-ink">
        <p className="font-medium">Scan options</p>
        <div className="h-[18px] rounded-sm bg-white" />
        <div className="flex h-[26px] items-center gap-1.5 rounded-sm bg-[#C9D3EE] px-2 font-medium">
          <span className="flex size-2.5 items-center justify-center rounded-[2px] bg-ink text-[6px] text-white">&#10003;</span>
          Plagiarism
        </div>
        <div className="h-[18px] rounded-sm bg-white" />
        <div className="h-[18px] rounded-sm bg-white" />
        <div className="flex h-[18px] items-center justify-center rounded-sm bg-ink text-[8px] text-white">Scan</div>
      </div>
    </div>
  );
}

export function StepScoreMockup() {
  return (
    <div className="relative h-[220px] overflow-hidden rounded-md bg-[#E3E9F8]" aria-hidden>
      <div className="absolute left-[34px] top-[52px] rounded-full bg-white">
        <MiniRing value={72} color="#F58C8C" size={74} stroke={7} track="#F6F6F6">
          <span className="text-[14px] font-semibold leading-none text-ink">72%</span>
          <span className="mt-0.5 text-[6px] text-red-500">Matched</span>
        </MiniRing>
      </div>
      <div className="absolute left-[146px] top-[42px] h-[200px] w-[260px] space-y-[9px] bg-white p-[10px] pr-0">
        {["bg-red-200", "bg-gray-75", "bg-gray-75", "bg-red-200 w-[70px]", "bg-gray-75 w-[100px]", "bg-red-200"].map((c, i) => (
          <div key={i} className={cn("h-[12px] w-full", c)} />
        ))}
      </div>
    </div>
  );
}

export function StepSourcesMockup() {
  const rows = [
    { n: 1, site: "Fieldnotes Weekly", title: "Why rivers change course", quote: "Rivers change course when sediment fills the old channel and floods cut a new one", score: 64 },
    { n: 2, site: "Open Earth Guide", title: "River channels", quote: "A river changes its course as sediment builds up in the channel over many years" },
  ];
  return (
    <div className="relative h-[220px] overflow-hidden rounded-md bg-[#E3E9F8] px-[18px] pt-[36px]" aria-hidden>
      {rows.map((r) => (
        <div key={r.n} className="mb-2 rounded-sm bg-white px-3 py-2.5 text-[8px] leading-[11px] text-ink">
          <p className="truncate">
            <span className="mr-2 text-muted">[{r.n}]</span>
            <span className="font-semibold">
              {r.site}: <span className="underline">{r.title}</span>
            </span>
          </p>
          <p className="mt-1 line-clamp-2 text-muted">&ldquo;{r.quote}&rdquo;</p>
          {r.score ? (
            <p className="mt-1">
              Matched words: <span className="font-semibold">{r.score}</span>
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/* --------------------------------------------------------- "what is" icon */

export function ShelfIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 48" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} aria-hidden>
      <rect x="2" y="12" width="9" height="34" rx="1" />
      <rect x="13" y="4" width="11" height="42" rx="1" />
      <rect x="26" y="9" width="10" height="37" rx="1" />
      <path d="M6.5 18v12M18.5 10v18M31 15v14M2 38h9M13 38h11M26 38h10" />
    </svg>
  );
}

/* ------------------------------------------------------- audience drawings */

export function WriterArt() {
  return (
    <svg viewBox="0 0 160 150" className="h-[150px] w-auto" aria-hidden>
      <path d="M22 132h116l-14 14H36z" fill="#FFFFFF" />
      <ellipse cx="80" cy="118" rx="58" ry="24" fill="#F3D98C" />
      <rect x="22" y="112" width="116" height="20" fill="#F3D98C" />
      <path d="M48 62c0-24 14-40 32-40s32 16 32 40c0 16-6 26-12 32H60c-6-6-12-16-12-32z" fill="#2B2321" />
      <ellipse cx="80" cy="64" rx="22" ry="25" fill="#9B6A4E" />
      <circle cx="72" cy="62" r="2" fill="#2B2321" />
      <circle cx="88" cy="62" r="2" fill="#2B2321" />
      <path d="M74 74q6 4 12 0" stroke="#2B2321" strokeWidth="2" fill="none" />
      <path d="M58 40q22-20 44 0" fill="#2B2321" />
      <rect x="54" y="118" width="22" height="10" rx="5" fill="#9B6A4E" />
      <path d="M74 120l14-30" stroke="#D8453E" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function EducatorArt() {
  return (
    <svg viewBox="0 0 180 150" className="h-[150px] w-auto" aria-hidden>
      <rect x="10" y="10" width="160" height="104" rx="3" fill="#4A4646" />
      <path d="M56 150v-38c0-12 10-20 24-20s24 8 24 20v38z" fill="#9FD3A9" />
      <circle cx="80" cy="64" r="20" fill="#FBE1D0" />
      <path d="M60 60q2-22 20-22t20 22q-6-10-20-10t-20 10z" fill="#B98559" />
      <circle cx="73" cy="64" r="2" fill="#2B2321" />
      <circle cx="87" cy="64" r="2" fill="#2B2321" />
      <path d="M50 112l30 8 30-8v30l-30 8-30-8z" fill="#D8453E" />
      <path d="M80 120v30" stroke="#A32D28" strokeWidth="2" />
      <path d="M118 96q14-6 22-20" stroke="#FBE1D0" strokeWidth="9" strokeLinecap="round" fill="none" />
      <circle cx="150" cy="128" r="12" fill="#D8453E" />
      <path d="M150 116q2-6 6-6" stroke="#5B8A3A" strokeWidth="3" fill="none" />
    </svg>
  );
}

export function ResearcherArt() {
  return (
    <svg viewBox="0 0 170 150" className="h-[150px] w-auto" aria-hidden>
      <path d="M30 150c0-40 22-62 56-62s56 22 56 62z" fill="#F4F4F4" />
      <path d="M78 96l8 30 8-30z" fill="#5E7FA6" />
      <path d="M44 120c-12-20-18-48-14-70" stroke="#F4F4F4" strokeWidth="22" strokeLinecap="round" fill="none" />
      <rect x="18" y="16" width="26" height="34" rx="6" fill="#7DBF98" />
      <rect x="22" y="8" width="18" height="10" rx="2" fill="#DDEEE4" />
      <circle cx="31" cy="54" r="9" fill="#E7B27A" />
      <circle cx="90" cy="60" r="24" fill="#E7B27A" />
      <path d="M64 52q4-28 30-26t24 26q-12-12-28-10t-26 10z" fill="#3A2522" />
      <circle cx="116" cy="30" r="10" fill="#3A2522" />
      <rect x="70" y="54" width="42" height="14" rx="7" fill="#FFFFFF" stroke="#C8D1DA" strokeWidth="2" />
      <circle cx="82" cy="61" r="2" fill="#2B2321" />
      <circle cx="100" cy="61" r="2" fill="#2B2321" />
    </svg>
  );
}

export function CreatorArt() {
  return (
    <svg viewBox="0 0 170 130" className="h-[130px] w-auto" aria-hidden>
      <rect x="2" y="2" width="166" height="126" rx="4" fill="#FFFFFF" stroke="#D5D9E6" strokeWidth="2" />
      <rect x="12" y="12" width="106" height="78" fill="#E4E9F6" />
      <path d="M44 90c0-18 10-26 21-26s21 8 21 26z" fill="#9AA9B8" />
      <circle cx="65" cy="46" r="14" fill="#FBE1D0" />
      <path d="M51 44q2-18 14-18t14 18q-6-8-14-8t-14 8z" fill="#3A3A3A" />
      <rect x="12" y="96" width="76" height="3" fill="#B8BCC8" />
      <rect x="12" y="104" width="76" height="3" fill="#B8BCC8" />
      <rect x="96" y="98" width="20" height="7" fill="#F7B3B3" />
      <rect x="126" y="12" width="32" height="22" fill="#E4E9F6" />
      <rect x="126" y="40" width="32" height="22" fill="#E4E9F6" />
      <rect x="126" y="68" width="32" height="22" fill="#E4E9F6" />
      <rect x="126" y="96" width="32" height="22" fill="#E4E9F6" />
    </svg>
  );
}

/* ----------------------------------------------------- feature-row mockups */

function AppFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("relative rounded-2xl bg-white p-4 shadow-depth3", className)}>
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2.5 rounded-full bg-gray-100" />
        ))}
      </div>
      <div className="mt-4 flex gap-5">
        <div className="flex w-[52px] shrink-0 flex-col items-center gap-5 text-[10px] text-ink">
          <span className="flex flex-col items-center gap-1">
            <span className="flex size-7 items-center justify-center rounded-md bg-white shadow-depth1">
              <Plus className="size-4" />
            </span>
            New
          </span>
          <span className="flex flex-col items-center gap-1">
            <span className="flex size-7 items-center justify-center rounded-md bg-[#E3E5F3]">
              <Home className="size-4" />
            </span>
            Home
          </span>
          <span className="flex flex-col items-center gap-1">
            <span className="flex size-7 items-center justify-center rounded-md bg-gray-75">
              <Folder className="size-4" />
            </span>
            Files
          </span>
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

export function AiHighlightMockup() {
  const yellow = "bg-[#F6D77A]";
  const green = "bg-[#A9D9C3]";
  const parts: [string, string][] = [
    ["Rainwater gardens slow down street runoff.", yellow],
    ["They hold water in shallow beds of soil and roots.", yellow],
    ["Our class built one beside the bike racks last spring.", green],
    ["The plants filter oil and grit before the water reaches the drain.", yellow],
    ["Rainwater gardens slow down street runoff.", yellow],
  ];
  return (
    <div className="relative mx-auto max-w-[520px] pb-10" aria-hidden>
      <AppFrame className="w-[88%]">
        <div className="h-[220px] overflow-hidden rounded-xl bg-white px-4 py-3 text-[13px] leading-[25px] text-ink shadow-depth1">
          {parts.map(([t, c], i) => (
            <span key={i}>
              <span className={c}>{t}</span>{" "}
            </span>
          ))}
        </div>
      </AppFrame>
      <div className="absolute bottom-0 left-[18%] flex items-center gap-5 rounded-xl bg-white px-5 py-4 shadow-depth4">
        <MiniRing value={85} color="#E7B526" size={80} stroke={10}>
          <span className="text-[12px] font-medium text-[#B38A12]">AI</span>
        </MiniRing>
        <div className="text-[13px] leading-6 text-ink">
          <p>
            GPTHero is <span className="underline">fairly sure</span>
          </p>
          <p>
            this text is <span className="rounded-full bg-[#FDF0CF] px-2 py-0.5">AI generated</span>
          </p>
          <p className="mt-1 text-[11px] text-muted">
            <span className="text-[13px] text-ink">85%</span> chance of AI text
          </p>
        </div>
      </div>
    </div>
  );
}

export function MatchMockup() {
  const red = "bg-[#F6B7B0]";
  const yellow = "bg-[#FBE7A7]";
  const parts: [string, string][] = [
    ["Coral reefs cover less than one percent of the ocean floor", red],
    ["but shelter about a quarter of all known marine species.", red],
    ["Warmer water makes corals expel the algae that feed them,", yellow],
    ["which turns the reef white and can starve it within weeks.", yellow],
    ["Divers in our club now log water temperature on every trip.", ""],
  ];
  return (
    <div className="relative mx-auto max-w-[520px] pb-6 pt-2" aria-hidden>
      <AppFrame className="ml-auto w-[80%]">
        <div className="h-[214px] overflow-hidden rounded-xl bg-white px-4 py-3 text-[12.5px] leading-[24px] text-ink shadow-depth1">
          {parts.map(([t, c], i) => (
            <span key={i}>
              <span className={c}>{t}</span>{" "}
            </span>
          ))}
        </div>
      </AppFrame>
      <div className="absolute bottom-[-10px] left-0 flex items-center gap-5 rounded-lg bg-white px-5 py-4 shadow-depth4">
        <MiniRing value={30} color="#D8392B" size={88} stroke={12}>
          <span className="text-[13px] text-ink">30%</span>
        </MiniRing>
        <div className="max-w-[170px] text-[13px] leading-6 text-ink">
          <p>30% of this text matches online sources.</p>
          <p className="mt-3 text-muted">46 words matched</p>
        </div>
      </div>
    </div>
  );
}

export function ClassroomMockup() {
  return (
    <div className="mx-auto max-w-[530px] rounded-2xl bg-white p-6 shadow-depth2" aria-hidden>
      <div className="flex h-[270px] overflow-hidden bg-white">
        <div className="flex w-[34px] flex-col items-center gap-3 bg-[#8496A8] pt-3">
          <span className="size-3 rounded-full border-2 border-[#E3A6A6]" />
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="size-3 rounded-[2px] bg-white/80" />
          ))}
        </div>
        <div className="flex-1 px-4 pt-3">
          <div className="flex items-center justify-between">
            <span className="h-2.5 w-[130px] rounded-sm bg-gray-75" />
            <span className="h-2.5 w-[38px] rounded-sm bg-gray-100" />
          </div>
          <div className="mt-4 flex gap-6">
            <div className="w-[38px] space-y-3">
              {["bg-sky-300", "bg-gray-300", "bg-sky-300", "bg-sky-300", "bg-sky-300"].map((c, i) => (
                <span key={i} className={cn("block h-1.5 rounded-sm", c)} />
              ))}
            </div>
            <div className="flex-1 space-y-3">
              <span className="block h-2.5 w-[60%] rounded-sm bg-sky-200" />
              <span className="block h-5 rounded-sm bg-gray-75" />
              <span className="block h-5 rounded-sm bg-gray-75" />
              <span className="mt-6 block h-[100px] rounded-sm bg-gray-50" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------- hallucination mockups */

export function BibliographyMockup() {
  const rows: { label: string; tone: "ok" | "bad" | "warn"; note: string }[] = [
    { label: "Ortega, L. (2021). Tide pools as classrooms.", tone: "ok", note: "Found" },
    { label: "Banerji, S., & Hale, T. (2019). Salt marsh carbon.", tone: "bad", note: "No record found" },
    { label: "Moreau, J. (2018). Field methods in ecology.", tone: "warn", note: "Year differs" },
  ];
  const tone = { ok: "bg-human-100 text-human-700", bad: "bg-red-100 text-red-500", warn: "bg-mixed-100 text-mixed-700" };
  return (
    <div className="mx-auto max-w-[520px] rounded-2xl bg-white p-6 shadow-depth3" aria-hidden>
      <div className="flex items-center gap-5">
        <MiniRing value={50} color="#3A7BDB" size={84} stroke={10}>
          <span className="text-[16px] font-semibold text-ink">3/6</span>
        </MiniRing>
        <div>
          <p className="text-[16px] font-semibold text-ink">Bibliography scan</p>
          <p className="mt-1 text-[13px] text-muted">3 of 6 references match a published record.</p>
        </div>
      </div>
      <div className="mt-5 divide-y divide-line border-t border-line">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3 py-3 text-[13px]">
            <span className="truncate text-ink">{r.label}</span>
            <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[12px]", tone[r.tone])}>{r.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ClaimAccuracyMockup() {
  return (
    <div className="mx-auto max-w-[520px] rounded-2xl bg-white p-6 shadow-depth3" aria-hidden>
      <div className="flex items-center gap-5">
        <MiniRing value={80} color="#3A7BDB" size={84} stroke={10}>
          <span className="text-[16px] font-semibold text-ink">12/15</span>
        </MiniRing>
        <div>
          <p className="text-[16px] font-semibold text-ink">Claim check</p>
          <p className="mt-1 text-[13px] text-muted">12 of 15 claims have support in the sources.</p>
        </div>
      </div>
      <div className="mt-5 space-y-3">
        <div className="rounded-lg border border-line p-3 text-[13px] leading-5">
          <p className="text-ink">&ldquo;Honeybees visit about 50 flowers on each trip.&rdquo;</p>
          <span className="mt-2 inline-block rounded-full bg-human-100 px-2.5 py-0.5 text-[12px] text-human-700">Support</span>
        </div>
        <div className="rounded-lg border border-line p-3 text-[13px] leading-5">
          <p className="text-ink">&ldquo;Bees cannot see the color red at all.&rdquo;</p>
          <span className="mt-2 inline-block rounded-full bg-red-100 px-2.5 py-0.5 text-[12px] text-red-500">Conflict</span>
        </div>
      </div>
    </div>
  );
}

export function SourceFinderMockup() {
  return (
    <div className="mx-auto max-w-[520px] rounded-2xl bg-white p-6 shadow-depth3" aria-hidden>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[12px] text-blue-600">Relevance: 72%</span>
        <span className="rounded-full bg-human-100 px-2.5 py-0.5 text-[12px] text-human-700">Supports claim</span>
      </div>
      <p className="mt-4 text-[15px] font-semibold leading-6 text-ink">Pollinator visits and fruit set in small orchards</p>
      <p className="mt-1 text-[12px] text-muted">A. Lindqvist, R. Osei &middot; Journal of Field Ecology &middot; 2020</p>
      <div className="mt-4 rounded-lg bg-sand px-3 py-2.5 text-[13px] leading-5 text-ink">
        <span className="font-medium">Why: </span>
        The study counts flower visits per foraging trip, which matches the number in the claim.
      </div>
      <div className="mt-4 flex gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12px] text-ink">
          <FileText className="size-3.5" /> Copy citation
        </span>
        <span className="inline-flex items-center rounded-full border border-line px-3 py-1 text-[12px] text-ink">Open source</span>
      </div>
    </div>
  );
}

export function CitationStyleMockup() {
  const styles = ["MLA", "APA", "Chicago", "IEEE", "BibTeX"];
  return (
    <div className="mx-auto max-w-[520px] rounded-2xl bg-white p-6 shadow-depth3" aria-hidden>
      <div className="flex flex-wrap gap-2">
        {styles.map((s, i) => (
          <span
            key={s}
            className={cn(
              "rounded-full px-3 py-1 text-[12px]",
              i === 1 ? "bg-ink text-white" : "border border-line text-ink",
            )}
          >
            {s}
          </span>
        ))}
      </div>
      <p className="mt-5 rounded-lg bg-sand px-4 py-3 font-mono text-[12px] leading-5 text-ink">
        Lindqvist, A., &amp; Osei, R. (2020). Pollinator visits and fruit set in small orchards.{" "}
        <i>Journal of Field Ecology</i>, 14(2), 101&ndash;118.
      </p>
      <p className="mt-3 text-[12px] text-muted">Copied to the clipboard.</p>
    </div>
  );
}
