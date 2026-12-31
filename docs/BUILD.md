# GPTHero build guide

GPTHero is an open-source AI-text detector web app. It runs on your own computer.
The web app is in `web/`. The detection engine is in `engine/` (see `docs/ENGINE.md`).
This guide tells package agents and people how to run, change and extend the app.

## 1. Stack

| Part | Version | Notes |
|---|---|---|
| Next.js | 16.5.1 | App Router, Turbopack, `ctx.params` is a Promise |
| React | 19.3.1 | |
| TypeScript | 6.0.3 | `pnpm typecheck` (`tsc --noEmit`). Do not move to 7.x: typescript-eslint 8 stops with TS 7 |
| Tailwind CSS | 4.3.5 | CSS-first config in `web/app/globals.css` (`@theme`), no `tailwind.config` file |
| pnpm | 12.x | config in `web/pnpm-workspace.yaml` (`allowBuilds`) |
| ESLint | 10 + eslint-config-next 16.5.1 | flat config `web/eslint.config.mjs` |
| Fonts | Inter (variable), JetBrains Mono 400/500 | self-hosted with `next/font/local`, files in `web/app/fonts/` (OFL licenses next to them) |
| Icons | lucide-react | |
| Engine | FastAPI + Vanguard detector | `engine/`, port 8787 |
| Local LLM | Ollama | port 11434, models `qwen2.5:7b` and `qwen2.5:3b` |

Installed npm packages for the packages (already in `web/package.json`):
`@citation-js/core`, `@citation-js/plugin-bibtex`, `@citation-js/plugin-csl`, `@citation-js/plugin-doi`,
`@huggingface/transformers`, `@scalar/api-reference-react`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/react`,
`@tiptap/starter-kit`, `d3` (+ `@types/d3`), `harper.js`, `recharts`, `clsx`.

Read `web/AGENTS.md` before you write Next.js code. Next 16 differs from older versions.
The docs are in `web/node_modules/next/dist/docs/`.

## 2. Ports and URLs

| Service | URL | Start |
|---|---|---|
| Web app (dev) | http://127.0.0.1:3100 | `scripts/dev.sh` |
| Engine | http://127.0.0.1:8787 | `engine/run.sh` (stop: `engine/stop.sh`) |
| Ollama | http://127.0.0.1:11434 | already running as a service |

## 3. Run the app

```bash
scripts/dev.sh                                   # engine (if not running) + web on :3100
BACKGROUND=1 LOG_FILE=/tmp/web.log scripts/dev.sh  # detach, log to a file
PORT=3200 NEXT_DIST_DIR=.next-mykey scripts/dev.sh # a second dev server with its own build folder
```

Environment variables:

| Variable | Default | Used by |
|---|---|---|
| `LITMUS_ENGINE_URL` | `http://127.0.0.1:8787` | the proxy route `/api/engine/*` |
| `NEXT_DIST_DIR` | `.next` | `web/next.config.ts` (`distDir`) |
| `PORT` | `3100` | `scripts/dev.sh` |
| `LITMUS_LLM_URL` | `http://127.0.0.1:11434` | `engine/llm_provider.py` |
| `LITMUS_LLM_MODEL` | `qwen2.5:7b` | `engine/llm_provider.py` |

Rules for agents:

- Use your own build folder: `NEXT_DIST_DIR=.next-<key>`. Delete it when you finish.
- Run at most one dev server per agent. Stop it when you finish.
- Turbopack can miss a new route folder. If a new route gives 404, restart the dev server.
- `next dev` and `next build` add lines for your build folder to `web/tsconfig.json` (`include`). The globs already cover them. Revert that change before you commit (`git checkout web/tsconfig.json`).
- `next dev` also rewrites `web/AGENTS.md`. Keep the committed version.
- Checks before you commit:
  - `cd web && pnpm typecheck`
  - `cd web && NEXT_DIST_DIR=.next-<key>-build pnpm exec next build` (then delete that folder)
  - `cd web && pnpm lint`

Screenshots (headless, no window on the screen):

```bash
SHOT_DIR=$HOME/.litmus-work/<key> scripts/shot.sh /pricing /tmp/pricing.png 1440x900
SHOT_DIR=$HOME/.litmus-work/<key> scripts/shot.sh / /tmp/home-full.png 390x844 full
```

`full` scrolls the page and stitches the slices (`scripts/stitch.py`, needs python3 + Pillow).
Give each agent its own `SHOT_DIR`: the browse tool keeps one browser session per folder.

## 4. Folder layout

```
web/
  app/
    layout.tsx                 root layout: fonts, metadata, ToastProvider        (shared)
    globals.css                design tokens (@theme) and utilities               (shared)
    fonts.ts, fonts/           self-hosted fonts                                   (shared)
    not-found.tsx, error.tsx   404 and error pages                                 (shared)
    (site)/layout.tsx          site shell: header + footer                         (shared)
    (site)/page.tsx            home page                                           (foundation)
    (site)/<route>/page.tsx    one folder per package route (see section 6)
    scan/                      result workspace /scan                              (foundation)
    dashboard/                 /dashboard (placeholder now)                        (dashboard)
    api/engine/[...path]/      proxy to the engine                                 (shared)
  components/
    ui/                        buttons, cards, chips, tabs, tooltip, modal, ...   (shared)
    site/                      header, footer, nav data, wordmark, page blocks    (shared)
    scan/                      scanner card + result view                          (shared)
    home/                      home page sections                                  (foundation)
    source-check/scan-extensions.tsx    slot in the result view                  (source-check)
    writing-studio/scan-extensions.tsx  slot in the result view                  (writing-studio)
  lib/
    cn.ts                      class name helper (clsx)                            (shared)
    scan/                      engine client, scan store, offsets, analysis        (shared)
  public/icon.svg              GPTHero mark                                         (shared)
engine/
  llm_provider.py              local LLM interface (Ollama)                        (shared)
  features/<key>/router.py     engine routers, mounted at /v1/<key>                (package)
scripts/
  dev.sh, shot.sh, stitch.py                                                       (shared)
```

## 5. Ownership rules

Each package owns only these paths:

- the folders of its routes under `web/app/` (for example `web/app/(site)/pricing/`)
- `web/components/<key>/**`
- `web/lib/<key>/**`
- `web/app/api/<key>/**`
- `engine/features/<key>/**`

Shared files are read-only for packages:

- `web/app/layout.tsx`, `web/app/(site)/layout.tsx`, `web/app/globals.css`, `web/app/fonts*`
- `web/components/ui/**`, `web/components/site/**`, `web/components/scan/**`
- `web/lib/scan/**`, `web/lib/cn.ts`
- `web/package.json`, `web/pnpm-lock.yaml`, `web/next.config.ts`, `web/tsconfig.json`
- `engine/llm_provider.py`, `engine/main.py`, `engine/litmus_engine/**`
- `scripts/**`

Do you need a new npm or Python package, or a change in a shared file? Add one line to
`the build notes` (package, version, why, which files). Do not install it yourself.

A route page can move out of the `(site)` group when it needs its own shell (for example
an editor without the footer). Keep the same URL. Move the whole folder, then remove the
old one, so that two folders never resolve to the same URL.

Data on disk: put runtime data in `data/<key>/` at the repo root (git ignores `data/`).

## 6. Routes

| Route | State | Owner |
|---|---|---|
| `/` | built (home, scanner) | foundation |
| `/scan` | built (result workspace) | foundation |
| `/plagiarism-checker`, `/hallucination-detector` | placeholder | source-check |
| `/grammar-check`, `/ai-vocabulary`, `/expert-feedback`, `/authorship`, `/writing-report`, `/replay` | placeholder | writing-studio |
| `/pricing`, `/faq`, `/developers`, `/integrations`, `/educators`, `/students`, `/writers`, `/recruiters`, `/research`, `/team`, `/sales`, `/contact-us`, `/privacy-policy`, `/terms-of-use`, `/cookie-policy`, `/chrome-extension` | placeholder | site-pages |
| `/how-it-works`, `/ai-vision`, `/live-detection` | placeholder | site-interactive |
| `/dashboard` (+ `/dashboard/scans`, `/dashboard/scans/[id]`, `/dashboard/settings/*`) | placeholder (`/dashboard` only) | dashboard |

A placeholder page uses `PagePlaceholder` (`web/components/site/blocks/page-placeholder.tsx`).
It has `data-placeholder="<owner>"`. Replace the whole `page.tsx` when you build the page.

There are no accounts. "Log in", "Sign up" and "Get started" go to `/dashboard`.

## 7. Design tokens

All tokens come from `the design notes` and live in `web/app/globals.css` (`@theme`).
Use the Tailwind classes. Do not write hex colors when a token exists.

| Group | Classes (examples) |
|---|---|
| Surfaces | `bg-sand` (#F6F5F1 page), `bg-paper` (#FDFAF8), `bg-white` |
| Text | `text-ink` (#3B3A3B), `text-muted` (#727172), `text-strong` (#141414) |
| Lines | `border-line` (#DCDCDC), `border-hairline` |
| Brand | `green-50 ... green-900` (`green-500` = #00703C) |
| Result classes | `human-*` (500 = #38966D), `ai-*` (500 = #E5B92F), `mixed-*` (500 = #685DAE) |
| Other ramps | `gray-*`, `blue-*`, `sky-*`, `red-*`, `orange-*` |
| Shadows | `shadow-depth0` ... `shadow-depth5`, `shadow-plan`, `shadow-button` |
| Type | `text-display` (36/48), `text-headline` (26/32), `text-page-h1`, `text-title-xl`, `text-title-lg`, `text-body-xl`, `text-body-lg`, `text-body-md`, `text-body-sm`, `text-label-*`, `text-eyebrow`, `text-caption`, `text-stat`, `text-button` |
| Breakpoints | Tailwind defaults + `md2` (55rem = 880px), `3xl` (90rem = 1440px) |
| Utilities | `container-page` (max 1440px, side padding 24/32px), `focus-ring`, `dot-grid`, `scrollbar-none`, `no-print` |
| Animations | `animate-fade-in`, `animate-marquee`, `animate-marquee-y`, `animate-pulse-soft`, `animate-blink`, `animate-modal-in`, `animate-overlay-in`, `animate-toast-in`, `animate-slide-in` |

Custom breakpoints must use `rem`. Tailwind 4 ignores px breakpoints in `@theme`.

## 8. Shared components

Import from the barrels `@/components/ui`, `@/components/site/blocks` and `@/components/scan`.

| Component | File | Use |
|---|---|---|
| `Button`, `ButtonLink`, `buttonClass` | `ui/button.tsx` | variants `dark`, `gradient`, `outline-green`, `ghost`, `small-outline`, `soft`, `plan`, `green`, `white`, `blue`; sizes `xs`-`xl`; `loading`, `arrow`, `icon` |
| `Card`, `FeatureCard` | `ui/card.tsx` | white cards; feature card with a 220px dot-grid media area |
| `Chip` | `ui/chip.tsx` | example chips, tones `ai`, `human`, `mixed`, `neutral` |
| `Badge`, `IconTile`, `TextLink`, `Spinner` | `ui/*` | small parts |
| `Tabs` | `ui/tabs.tsx` | 44px tab row (`md`) or 43px (`sm`) |
| `Segmented` | `ui/segmented.tsx` | `track` (pill) or `toggle` (Annual/Monthly) |
| `Tooltip` | `ui/tooltip.tsx` | hover and focus |
| `Modal` | `ui/modal.tsx` | portal, focus trap, Esc closes |
| `Accordion` | `ui/accordion.tsx` | FAQ rows with mono counters |
| `ToastProvider`, `useToast` | `ui/toast.tsx` | `toast({ title, description, tone })` |
| `RingGauge` | `ui/ring-gauge.tsx` | animated ring with segments |
| `ComingSoon` | `ui/coming-soon.tsx` | neutral state for a feature that does not exist yet |
| `SiteHeader`, `SiteFooter`, `AnnouncementBar`, `Wordmark` | `site/*` | shell |
| `IntegrationTiles`, `SafeForSchools`, `FaqBlock`, `PricingCards`, `FeatureRow`, `PagePlaceholder`, `StatusPage` | `site/blocks/*` | page blocks |
| `ScannerCard` | `scan/scanner-card.tsx` | the home scanner (text box, upload, examples, validation, scan) |
| `ResultView` | `scan/result-view.tsx` | the full result view (section 9) |

Navigation data (menus, footer columns) is in `web/components/site/nav.ts`.
Plan data is in `web/components/site/plans.ts`.

## 9. Result view contract

`ResultView` shows a scan result: the document with highlights on the left and the result
panel on the right. Below 1024px the panel comes first and the document follows.
`/scan` uses it. The dashboard scan page uses it too.

```ts
import { ResultView } from "@/components/scan";
import type { DetectResult } from "@/lib/scan/types";

interface ResultViewProps {
  text: string;                     // the scanned text; engine offsets index into it
  result: DetectResult | null;      // JSON from POST /v1/detect (null while scanning)
  status?: "running" | "done" | "error";       // default "done"
  error?: { code: string; message: string } | null;
  sourceCheck?: SourceCheckResult;  // hallucination result, opens the Hallucination tab
  tabs?: ResultTab[];               // extra tabs; a built-in key replaces that tab
  aiSegments?: AiSegment[];         // extra or replacement segments of the AI tab
  aiExtra?: ReactNode;              // content at the end of the AI tab
  initialTab?: string;              // "ai" | "feedback" | "plagiarism" | "hallucination" | your key
  onRescan?: (text: string) => void;   // shows the Re-scan button
  onTextChange?: (text: string) => void;
  editable?: boolean;               // default true
  documentHeader?: ReactNode;       // above the document text
  panelOnly?: boolean;              // hide the document pane
  className?: string;
  scanId?: string;                  // labels store id: the AI tab records thumbs ratings (only /scan, dashboard)
  labelSurface?: "scan_page" | "dashboard";
  sourceAnswer?: SourceAnswer | null;  // before-verdict answer: the "You said" line on the AI tab
  onAnswerUndone?: () => void;      // after "Undo" on the "You said" line
}
```

Built-in tabs: `ai` (Advanced), `feedback`, `plagiarism`, `hallucination`.
Built-in AI-tab segments: `sentences`, `patterns` (coming soon), `vocab`.

A tab gets a `ResultTabContext`:

| Field | Meaning |
|---|---|
| `text`, `currentText` | scanned text, and the text after edits |
| `result` | the `DetectResult` or null |
| `setMarks(marks \| null)` | set the document highlights for this tab (null = default AI highlights) |
| `focusRange(start, end, scroll?)` | flash a range of the document and scroll to it. `scroll`: "always" (default), "beside" (a row that opens details: no scroll below 1024px, add `<ShowInText>` to the details), "never" (hover, focus) |
| `setTab(key)` | switch tabs |
| `activeMarkId`, `setActiveMarkId` | the mark that the user clicked (sentence marks use `s-<index>`) |
| `sourceCheck` | hallucination result, if any |
| `scanId`, `labelSurface`, `sourceAnswer`, `onAnswerUndone` | labels store fields (docs/ENGINE.md "Labels store"); without `scanId` a thumbs rating is a local toast only |

A `Mark` is `{ start, end, color?, underline?, label?, id? }`.
Offsets are engine offsets (Python code points). The view converts them to UTF-16.

Example (dashboard scan page):

```tsx
"use client";
import { ResultView } from "@/components/scan";
import type { ResultTab } from "@/components/scan";

const notesTab: ResultTab = {
  key: "notes",
  label: "Notes",
  render: (ctx) => <p className="p-6 text-body-md">{ctx.result?.stats.words} words scanned.</p>,
};

export function SavedScan({ scan }: { scan: { text: string; result: DetectResult } }) {
  return (
    <ResultView
      className="h-[calc(100dvh-56px)]"
      text={scan.text}
      result={scan.result}
      tabs={[notesTab]}
      onRescan={(t) => rescan(t)}
    />
  );
}
```

Give `ResultView` a fixed height on desktop (for example `h-[calc(100dvh-56px)]`).
The two panes scroll on their own.

### Package slots

The result view also merges tabs and segments from two package-owned files:

| File | Owner | Typical use |
|---|---|---|
| `web/components/source-check/scan-extensions.tsx` | source-check | replace the `plagiarism` or `hallucination` tab |
| `web/components/writing-studio/scan-extensions.tsx` | writing-studio | the `VocabPanel` as the `vocab` segment, a `feedback` tab |

Each file exports `scanExtensions: ScanExtensions` (`{ tabs?, aiSegments? }`). Order of merge:
built-in, then source-check, then writing-studio, then the `tabs` / `aiSegments` props. The last
item with a key wins. In these files, import from exact files (for example
`@/components/scan/types`), not from the `@/components/scan` barrel. The barrel imports the
result view, which imports these files.

## 10. Engine access from the web app

All browser calls go through one proxy route:

```
/api/engine/<path>  ->  $LITMUS_ENGINE_URL/v1/<path>
```

- All methods (GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD).
- Multipart bodies and streamed responses pass through without buffering.
- When the engine does not answer: HTTP 502 `{"error":{"code":"engine_unreachable",...}}`.

Client helpers in `web/lib/scan/engine.ts`:

| Function | Call |
|---|---|
| `engineFetch(path, { method, json, body, signal, headers })` | any engine path; throws `EngineError` (code, message, status) |
| `detect(text)` | `POST /v1/detect` |
| `extract(file)` | `POST /v1/extract` (multipart field `file`) |
| `examples()` | `GET /v1/examples` |
| `health()` | `GET /v1/health` |
| `loadedFeatures()` | set of loaded feature router keys (cached 15 s) |

Use `loadedFeatures().has("<key>")` to show a neutral "not installed" state when your router is not loaded.

### Scan store and hand-off

- `web/lib/scan/store.ts`: `startScan({ text, title?, kind? })`, `useScan()`, `getScan()`.
  The current scan lives in memory and in `sessionStorage` key `litmus:current-scan`.
- Hand-off between pages: `handoffText(text, from)` writes `sessionStorage["litmus:handoff"] = { text, from, at }`.
  A page that accepts text (for example `/grammar-check`) reads this key once on load and removes it.
  The result view uses it for the Proofread button (`/grammar-check`) and the Feedback tab (`/expert-feedback`).

### Source-check hook (shapes the UI already renders)

`web/lib/scan/source-check.ts` calls these routes when the `source-check` router is loaded:

| Route | Request | Response type |
|---|---|---|
| `POST /v1/source-check/citations` | `{ text }` | `CitationsResponse { references[], flagged_sentences? }` |
| `POST /v1/source-check/claims` | `{ text }` | `ClaimsResponse { claims[{ start, end, claim, verdict, evidence? }] }` |
| `POST /v1/source-check/plagiarism` | `{ text }` | `PlagiarismResponse { similarity, matched_words, passages[], sources[], missing_citations? }` |
| `POST /v1/source-check/sources` | `{ text }` | list of sources (used by "Get relevant sources") |

The scanner card's "Hallucination Detector" mode calls `runSourceCheck(text)` and opens `/scan`
on the Hallucination tab. Without the router the tab shows "not installed yet".

## 11. Local LLM: `engine/llm_provider.py`

```python
from llm_provider import chat, LLMError, status

r = chat([{"role": "user", "content": "Say hi"}])                  # ChatResult
r.content, r.model, r.prompt_tokens, r.output_tokens, r.duration_ms

r = chat(messages, model="qwen2.5:3b",
         json_schema={"type": "object", "properties": {"score": {"type": "integer"}}, "required": ["score"]})
r.data                                                              # parsed JSON

for piece in chat(messages, stream=True):                           # generator of str
    ...
```

Signature: `chat(messages, model=None, json_schema=None, stream=False, timeout=120.0, options=None, keep_alive=None)`.

- `model`: default `LITMUS_LLM_MODEL` (`qwen2.5:7b`). Use `qwen2.5:3b` for fast, short jobs.
- `json_schema`: Ollama structured output. Temperature is 0 unless you set `options`.
- `options`: Ollama options, for example `{"num_ctx": 8192, "num_predict": 512}`.
- `status()`: `{ ok, url, default_model, models, default_model_installed }`. It never raises.
- Only the Python standard library is used.

Errors (`LLMError` has `code`, `message`, `status`, `details`). `LLMError` is a subclass of the
engine's `DetectError`, so the engine returns the normal error JSON when a router does not catch it.

| Code | HTTP | Cause |
|---|---|---|
| `llm_unavailable` | 503 | Ollama does not answer at `LITMUS_LLM_URL` |
| `llm_model_missing` | 503 | the model is not pulled |
| `llm_timeout` | 504 | no answer in `timeout` seconds |
| `llm_bad_json` | 502 | `json_schema` given, reply is not JSON |
| `llm_error` | 502 | other Ollama error |

Self-test: `cd engine && ~/ai-detector-eval/.venv/bin/python llm_provider.py`.

## 12. Git

- Commit `web/` (no `node_modules`, no `.next*`), `engine/` source (no `models/`, `logs/`), `scripts/`, `docs/`.
- Never commit `data/`, logs, model files or `.env` files.
- Never use `git add -f`.
- The repo is local only. Do not push and do not add a remote.

## 13. Foundation status

| Part | State | Test |
|---|---|---|
| Next.js app, tokens, fonts | done | `pnpm typecheck` clean; production build passes |
| Engine proxy `/api/engine/*` | done | curl: health, detect, multipart extract, 404, 422; streamed response arrives in pieces (stub server) |
| Site shell: header + both mega menus, announcement bar, footer, mobile menu | done | screenshots 1440x900 and 390x844 compared with the reference |
| Home page (all sections, original copy and graphics) | done | full-page screenshots compared with the reference at both sizes |
| Scanner card | done | headless: examples, txt/pdf/docx upload, 250-character error, loading state |
| Result view `/scan` | done | headless scans: GPT example (AI), human .docx (human), mixed example (mixed) |
| Hallucination Detector mode + tabs | UI done, engine hook ready | shows "not installed yet" until the source-check router loads |
| Placeholder routes, `/dashboard`, 404 and error pages | done | every route returns 200; unknown route returns 404 |
| `engine/llm_provider.py` | done | plain, JSON and stream calls on qwen2.5:3b; plain call on qwen2.5:7b; error paths |

Not done by the foundation (owned by packages): all placeholder pages, the dashboard, the
source-check and writing-studio engines, "AI Patterns" (coming soon), Google Drive import
(disabled button with a tooltip), and the "AI paraphrased" probability (not measured by the engine).
