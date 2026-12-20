# GPTHero

GPTHero is an open-source AI detector and writing workspace that runs on your own computer.
It tells you if a text is human, AI or a mix, and it shows the sentences behind the result.
It also checks a text for copied passages and for invented sources, and it gives writing feedback
from a local language model.

- Detector: the open Vanguard model with calibrated thresholds.
- Benchmark: AUROC 0.958 on 11,315 texts (5,442 human, 5,873 AI from 20 models).
- High-confidence AI verdicts on human texts: 0.9%.
- Local version: no account, no upload to a cloud service, no API key.
- Hosted version: the same app on a server, with Sign in with publik. See "Hosted version" below.

## What works

Each line below was run with real input on 2026-12-13.

| Area | Routes | What it does |
|---|---|---|
| AI detector | `/`, `/scan` | Scans 250 to 60,000 characters. Verdict, AI / mixed / human split, sentence highlights, Advanced statistics, AI Vocab view. PDF, DOCX and TXT upload. |
| Plagiarism | `/plagiarism-checker` | Searches the open web with keyless search, matches passages (winnowing + seed-extend), shows sources and matched words. |
| Humanizer | `/humanizer` | Runs the same AI detection as the scanner. A "Humanize this text" button in the result rewrites the text and scans it again. |
| Grammar | `/grammar-check`, `/grammar-check/editor` | Harper rules in the browser plus the local model; Accept and Dismiss per issue. |
| AI vocabulary | `/ai-vocabulary` | Marks 6,435 words and phrases that language models use much more often than people. |
| Expert feedback | `/expert-feedback`, `/expert-feedback/review`, `/expert-feedback/grade` | Rubric review with scores per criterion and comments tied to sentences. 16 reviewer templates, custom reviewers, batch grading. |
| Writing replay | `/authorship`, `/authorship/write`, `/writing-report?id=...`, `/replay` | Records typing in the GPTHero editor and plays it back with a typing analysis (heuristic). |
| Dashboard | `/dashboard`, `/dashboard/scans`, `/dashboard/settings/*` | Full scan with AI, plagiarism and feedback checks in one run; scan history; usage; printable report. |
| Live detection | `/live-detection` | Transcribes tab audio, microphone or an audio file in the browser (Whisper tiny) and scans the transcript. |
| AI Vision | `/ai-vision` | Share of AI text in a sample of public Bluesky and Hacker News posts (sampler is off by default). |
| How it works | `/how-it-works` | Interactive view of the scores of a real scan. |
| Developers | `/developers` | Endpoint list and a live "Try the API" box against the local engine. |
| Site pages | `/pricing`, `/faq`, `/educators`, `/students`, `/writers`, `/recruiters`, `/research`, `/integrations` and the legal pages | Product and help pages. Forms save to `data/site-pages/messages.jsonl`. |

## Parts

| Folder | What it is |
|---|---|
| `web/` | Next.js web app (site pages, scanner, result view, writing studio, dashboard) |
| `engine/` | FastAPI engine with the detector (`docs/ENGINE.md`) and feature routers in `engine/features/` |
| `engine/llm_provider.py` | the only interface to the local LLM (Ollama, `qwen2.5:7b`) |
| `scripts/` | `dev.sh` (start everything), `shot.sh` (headless screenshots) |
| `docs/` | build guide (`docs/BUILD.md`), engine API (`docs/ENGINE.md`) |
| `data/` | local data written at run time (scans, messages); not in git |

## Run it

Requirements: Node.js 22+, pnpm, Python 3.12 with the packages in `engine/requirements.txt` and
`engine/features/*/requirements.txt`, and [Ollama](https://ollama.com) with `qwen2.5:7b` for the writing
features (grammar model pass, expert feedback, claim checks).

```bash
cd web && pnpm install && cd ..
LITMUS_PYTHON=/path/to/python scripts/dev.sh
```

Then open http://127.0.0.1:3100. The engine runs on port 8787 (`GET /v1/health` lists the loaded feature routers).
Stop the engine with `engine/stop.sh`.

### Docker Compose (self-hosted)

```bash
cp .env.example .env
docker compose up -d --build
```

- Uses `engine/Dockerfile.selfhost` (CPU PyTorch + calibrated 8-bit ONNX backend, auto-downloading and quantizing Vanguard into the persistent `gpthero_models` volume on first boot) and `web/Dockerfile`.
- Preserves saved scans (`/dashboard/scans`) and LLM settings in the persistent `gpthero_data` volume.
- Tune long-document CPU scan speed with `LITMUS_MAX_SENT_WINDOWS` (default `40`; set `0` to score every sentence individually).
- Configure **Ollama**, **DeepSeek**, or any **OpenAI-compatible** API directly in the UI under **Settings → Models & API** (`/dashboard/settings/models`).

## Checks

```bash
cd web
pnpm typecheck
pnpm lint
NEXT_DIST_DIR=.next-build pnpm exec next build
cd .. && python -m pytest -q engine/tests
```

## Limits

- AI detection gives a probability, not proof. Paraphrased AI text is harder to catch
  (about one in three in our benchmark). Do not use one result as the only evidence against a person.
- Plagiarism finds verbatim and near-verbatim text only. Keyless web search can be slow or rate-limited.
- Claim checks, expert feedback and the grammar model pass use a local 7B model. They can be wrong.
  A review takes about 30 to 60 seconds on an Apple silicon laptop.
- The typing score of the writing report is a heuristic. It is not proof.
- No browser extension, no Google Docs recording, no LMS connector (Canvas, Google Classroom).
  The pages mark these as planned.
- Live detection was tested with an audio file only (no microphone or tab audio in a headless browser).
- AI Vision has a small sample (224 posts from 2 sources).
- The local version has no accounts and no payments. The hosted version uses publik for both.
- The "AI Patterns" tab of the result view is marked COMING SOON.
- Not built: blog, press page, research-collaboration form, LMS sub-pages.

## Open-source parts

| Part | Use in GPTHero | License |
|---|---|---|
| Vanguard (`ShantanuT01/vanguard-ai-text-detector`) | detector weights | MIT |
| noplag-engine (`winnowing.py`, `seed_extend.py`, `normalize.py`, vendored in `engine/features/source-check/vendor/`, with NOTICE) | plagiarism matching | Apache-2.0 |
| RefExists, veracite (rules ported, licenses in the same `vendor/` folder) | citation checks | MIT |
| berenslab/llm-excess-vocab, sam-paech/slop-forensics | AI vocabulary list | MIT |
| sam-paech/antislop-sampler | AI vocabulary list | Apache-2.0 |
| Qwen2.5 7B Instruct (through Ollama) | local LLM | Apache-2.0 |
| onnx-community/whisper-tiny.en (OpenAI Whisper) | speech to text in the browser | MIT |
| Harper (`harper.js`) | grammar rules | Apache-2.0 |
| Next.js, React, Tailwind CSS, Tiptap, d3, Recharts, lucide, clsx, citation-js | web app | MIT or ISC (see each package) |
| Transformers.js (`@huggingface/transformers`) | runs Whisper in the browser | Apache-2.0 |
| FastAPI, Starlette, Pydantic, Uvicorn, PyTorch, Transformers, scikit-learn, NumPy, pypdf, python-docx, textstat, rapidfuzz, ddgs, trafilatura, httpx, websockets | engine | MIT, BSD or Apache-2.0 (see each package) |
| Inter, JetBrains Mono | fonts | SIL Open Font License 1.1 |

Data sources (public APIs, no key): Crossref, OpenAlex, arXiv, DataCite, Open Library, Wikipedia,
Bluesky (public Jetstream feed) and the Hacker News API. Their terms apply to the data they return.

## Hosted version

The same code runs on a server (two Vercel projects: `web/` and `engine/`).

- The engine uses an 8-bit ONNX copy of the detector on a CPU (`LITMUS_BACKEND=onnx`, no PyTorch).
  `engine/scripts/quantize_model.py` makes the copy and tests it against the 32-bit model.
  `engine/data/calibration-int8.json` holds its own thresholds.
- A hosted engine accepts only requests with its key (`LITMUS_ENGINE_SECRET`).
- The web app is in hosted mode when `PUBLIK_APP_TOKEN` is set. Then each person signs in with
  [publik](https://publikhq.com). Scans go through the publik API (`POST /api/v1/detect`), and the
  language-model features use the publik chat API with the person's own publik key.
  publik bills the person's plan or balance by use.
- Scan history in the hosted version is temporary.

## License

MIT. See `LICENSE`. Each vendored part keeps its own license file in its folder.
The detector weights (Vanguard) are MIT. The fonts are under the SIL Open Font License 1.1.
