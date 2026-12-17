import { engineHeaders, engineUrl } from "@/lib/site-pages/engine-url";

interface Op { method: string; path: string; summary: string; description: string }
const FALLBACK: Op[] = [
  { method: "GET", path: "/v1/health", summary: "Health", description: "Service state, model, limits." },
  { method: "POST", path: "/v1/detect", summary: "Detect", description: "One text: verdict, sentences, paragraphs, statistics." },
  { method: "POST", path: "/v1/detect/batch", summary: "Detect batch", description: "Up to 20 texts in one call." },
  { method: "POST", path: "/v1/extract", summary: "Extract", description: "Text from a .txt, .md, .pdf or .docx upload." },
  { method: "GET", path: "/v1/calibration", summary: "Calibration", description: "Thresholds and benchmark rates behind the verdicts." },
  { method: "GET", path: "/v1/examples", summary: "Examples", description: "Six example texts." },
];
const DESC: Record<string, string> = Object.fromEntries(FALLBACK.map((o) => [o.path, o.description]));

async function load(): Promise<{ ops: Op[]; live: boolean }> {
  try {
    const r = await fetch(engineUrl("/openapi.json"), { headers: engineHeaders(), cache: "no-store", signal: AbortSignal.timeout(2500) });
    const d = await r.json();
    const ops: Op[] = [];
    for (const [path, v] of Object.entries<Record<string, { summary?: string; description?: string }>>(d.paths)) {
      if (!path.startsWith("/v1/") || path.split("/").length > 4 && !DESC[path]) continue;
      for (const [m, o] of Object.entries(v)) ops.push({ method: m.toUpperCase(), path, summary: (o.summary || "").replace(/ Route$/, ""), description: DESC[path] || o.description || "" });
    }
    return { ops, live: true };
  } catch {
    return { ops: FALLBACK, live: false };
  }
}

/** Endpoint list generated from the engine's /openapi.json (static fallback when the engine is down). */
export async function EndpointDocs() {
  const { ops, live } = await load();
  return (
    <div>
      <p className="text-caption text-muted">{live ? "Read live from the engine /openapi.json." : "The engine is not running: this is the saved list."}</p>
      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-left text-body-md">
          <thead className="border-b border-line text-label-md text-ink"><tr><th className="p-3">Method</th><th className="p-3">Path</th><th className="p-3">What it does</th></tr></thead>
          <tbody>
            {ops.map((o) => (
              <tr key={o.method + o.path} className="border-b border-gray-75 last:border-0">
                <td className="p-3"><span className={"rounded px-2 py-0.5 font-mono text-[12px] " + (o.method === "GET" ? "bg-sky-100 text-blue-600" : "bg-green-75 text-green-600")}>{o.method}</span></td>
                <td className="p-3 font-mono text-[13px] text-ink">{o.path}</td>
                <td className="p-3 text-muted">{o.description || o.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
