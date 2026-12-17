import { cn } from "@/lib/cn";
import { CodeCard, K, S, C } from "./kit";

function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("dot-grid flex items-center justify-center rounded-2xl bg-mixed-75/60 p-6 md:p-10", className)}>
      <div className="relative w-full max-w-[420px] rounded-xl border border-line bg-white p-4 shadow-depth4">
        <span className="absolute -top-2.5 right-3 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-line">Example</span>
        {children}
      </div>
    </div>
  );
}
const Hi = ({ children, t = "ai" }: { children: React.ReactNode; t?: "ai" | "human" }) => (
  <span className={cn("rounded-sm px-0.5", t === "ai" ? "bg-ai-impact-medium" : "bg-human-impact-light")}>{children}</span>
);

export function ScanMock() {
  return (
    <Frame>
      <div className="flex items-center gap-3">
        <span className="flex size-12 items-center justify-center rounded-full border-4 border-ai-500 text-[12px] font-semibold text-ai-700">62%</span>
        <div><p className="text-label-md text-ink">Likely mixed</p><p className="text-body-sm text-muted">3 of 7 sentences highlighted</p></div>
      </div>
      <p className="mt-4 text-[13px] leading-6 text-ink">
        <Hi t="human">We walked the shoreline at dawn and counted twelve boats.</Hi> <Hi>The harbor serves as a vital hub that fosters economic growth.</Hi>{" "}
        <Hi t="human">My uncle sold his catch before the sun was fully up.</Hi> <Hi>Moreover, sustainable practices underscore the importance of the community.</Hi>
      </p>
    </Frame>
  );
}
export function ReportMock() {
  const rows = [["Intro", 12], ["Body 1", 78], ["Body 2", 64], ["Conclusion", 91]] as const;
  return (
    <Frame>
      <p className="text-label-md text-ink">Report by section</p>
      <ul className="mt-3 flex flex-col gap-2">
        {rows.map(([l, v]) => (
          <li key={l} className="grid grid-cols-[80px_1fr_36px] items-center gap-2 text-body-sm text-muted">
            {l}<span className="h-2 overflow-hidden rounded-full bg-gray-75"><span className="block h-full bg-ai-500" style={{ width: `${v}%` }} /></span><span className="font-mono">{v}%</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
export function WordsMock() {
  return (
    <Frame>
      <p className="text-label-md text-ink">AI vocabulary</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {["pivotal", "underscores", "fostering", "robust", "tapestry", "crucial", "landscape"].map((w, i) => (
          <span key={w} className={cn("rounded-lg px-2 py-1 text-[13px] text-ink", i % 2 ? "bg-ai-75" : "bg-mixed-75")}>{w}</span>
        ))}
      </div>
      <p className="mt-3 text-body-sm text-muted">7 hits, 7.1 per 1,000 words</p>
    </Frame>
  );
}
export function ReplayMock() {
  return (
    <Frame>
      <div className="flex items-center gap-2 text-body-sm text-muted"><span className="size-2 rounded-full bg-green-500" />Typing replay</div>
      <div className="mt-3 h-2 rounded-full bg-gray-75"><div className="h-2 w-1/2 rounded-full bg-blue-400" /></div>
      <p className="mt-3 text-[13px] leading-6 text-ink">The river bends twice before it reaches the town, and the mill stands at the second bend<span className="ml-0.5 inline-block h-4 w-px animate-pulse bg-ink align-middle" /></p>
    </Frame>
  );
}
export function QueueMock() {
  const r = [["Application 118", 91], ["Application 117", 8], ["Application 116", 47], ["Application 115", 3]] as const;
  return (
    <Frame>
      <p className="text-label-md text-ink">Review queue</p>
      <ul className="mt-3 divide-y divide-gray-75">
        {r.map(([n, v]) => (
          <li key={n} className="flex items-center justify-between py-2 text-body-sm"><span className="text-ink">{n}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-label-sm", v > 70 ? "bg-ai-100 text-ai-700" : v > 30 ? "bg-mixed-100 text-mixed-700" : "bg-green-75 text-green-600")}>AI {v}%</span></li>
        ))}
      </ul>
    </Frame>
  );
}
export function ApiMock() {
  return (
    <CodeCard label="API sample">
      <C>$ </C>curl -X POST http://127.0.0.1:8787/v1/detect/batch{"\n"}
      {"  "}-d <S>{"'{"}</S><K>{'"texts"'}</K>: [<S>{'"..."'}</S>, <S>{'"..."'}</S>]<S>{"}'"}</S>
    </CodeCard>
  );
}
export function ExtensionMock() {
  return (
    <Frame>
      <div className="rounded-lg border border-line p-3">
        <p className="text-caption text-muted">Document editor</p>
        <p className="mt-2 text-[13px] leading-6 text-ink"><Hi>The results highlight the significance of continued collaboration.</Hi> We then ran the test again.</p>
      </div>
      <p className="mt-3 text-body-sm text-muted">Sidebar: 1 highlighted sentence</p>
    </Frame>
  );
}
export const MOCKS = { scan: ScanMock, report: ReportMock, words: WordsMock, replay: ReplayMock, queue: QueueMock, api: ApiMock, ext: ExtensionMock };
export type MockKey = keyof typeof MOCKS;
