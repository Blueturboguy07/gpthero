# GPTHero detection engine

The engine is a small FastAPI service around the open-source Vanguard AI-text detector
(`ShantanuT01/vanguard-ai-text-detector`: ModernBERT-large, one output logit, sigmoid = P(AI), MIT license).
It returns a document verdict (human, mixed or AI), sentence and paragraph scores, and writing statistics.
All numbers in this file were measured on 2026-12-13 on this Mac (Apple silicon, MPS).

Summary of quality (details below):

| What | Number | Data |
|---|---|---|
| "AI, high confidence" on human text | 0.9% of human texts | benchmark, same data as the fit |
| "AI, high confidence" on AI text | 78.8% of AI texts | benchmark, same data as the fit |
| Sentence-level AUROC | 0.90 (all test docs), 0.88 (inside mixed docs) | spliced test docs |
| Mixed documents called "mixed" | 62% | 160 spliced test docs |
| Pure human documents called "mixed" / "ai" | 3.4% / 0% | 118 test docs |
| Pure AI documents called "mixed" / "human" | 17% / 6.6% | 122 test docs |
| Latency, 500 words, warm | 0.96 s | live service |

Sentence-level quality is **moderate**: good at finding AI paragraphs next to human paragraphs, weak at single
sentences and at AI text that sits inside a human paragraph (see "Sentence-level scores").

## Run

```bash
engine/run.sh      # start on http://127.0.0.1:8787 (background, --reload, pid file, logs in engine/logs/)
engine/stop.sh     # stop it
engine/run.sh      # a second call prints "already running" and does nothing
```

| Setting | Default | Meaning |
|---|---|---|
| `LITMUS_PYTHON` | `~/ai-detector-eval/.venv/bin/python` | interpreter (arm64 Python 3.12 with `engine/requirements.txt`) |
| `LITMUS_PORT` | `8787` | port (host is always 127.0.0.1) |
| `LITMUS_PRELOAD` | unset | `1` loads the model at start instead of on the first detection call |
| `LITMUS_DEVICE` | `auto` | `auto` = MPS when available, else CPU; `cpu` forces the CPU |
| `LITMUS_MODEL_CACHE` | `engine/models` | Hugging Face cache folder for the weights (git-ignored, 1.58 GB) |
| `LITMUS_MIN_CHARS`, `LITMUS_MIN_WORDS`, `LITMUS_MAX_CHARS`, `LITMUS_MAX_BATCH` | 250, 40, 60000, 20 | input limits |

- `run.sh` writes `engine/logs/engine.pid` and does not start a second copy. Log: `engine/logs/engine.log`
  (the previous log is kept as `engine.log.1`).
- When the weights are in `engine/models`, `run.sh` sets `HF_HUB_OFFLINE=1`: no calls to the Hugging Face Hub.
- Uvicorn runs with `--reload` on `engine/` (Python files only; `models/`, `logs/`, `tests/`, `scripts/` are
  excluded). A reload restarts the worker, so the next detection call loads the model again (2-4 s).
  JSON files in `engine/data/` are read once per worker: after a re-fit, run `stop.sh` and `run.sh`.
- The model loads lazily on the first detection call (first call about 4-6 s) and stays loaded. One inference
  runs at a time (a lock); requests wait for each other. Device: MPS, CPU fallback when the MPS smoke test fails.
- CORS: any `http(s)://localhost:<port>`, `127.0.0.1:<port>` or `[::1]:<port>` origin.
- Clean install: `uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r engine/requirements.txt`,
  then `LITMUS_PYTHON=$PWD/.venv/bin/python engine/run.sh`. Without cached weights, the first detection call
  downloads them (1.58 GB) and blocks until the download ends.

## Endpoints

All errors use one shape: `{"error": {"code": "...", "message": "...", "details": {...}}}`.

| Method and path | Purpose |
|---|---|
| `GET /v1/health` | service state: model loaded or not, device, version, limits, feature routers (loaded and broken) |
| `POST /v1/detect` | one text: document verdict, sentences, paragraphs, writing statistics |
| `POST /v1/detect/batch` | up to 20 texts, processed one after another; one result or error per item |
| `POST /v1/extract` | multipart `file` (.txt, .md, .pdf, .docx) to text with page or paragraph offsets |
| `GET /v1/examples` | six example texts for the scanner chips |
| `GET /v1/calibration` | thresholds and benchmark rates behind the verdicts (for an "about the detector" page) |
| `/v1/<key>/...` | feature routers from `engine/features/<key>/router.py` |
| `GET /docs` | interactive OpenAPI page (FastAPI) |

### Error codes

| HTTP | code | When |
|---|---|---|
| 400 | `invalid_request` | body is not valid JSON, `text` is missing or not a string, an option is out of range, empty batch, no `file` field |
| 413 | `text_too_long` | more than 60,000 characters |
| 413 | `batch_too_large` | more than 20 texts in one batch |
| 413 | `file_too_large` | upload larger than 15 MB |
| 415 | `unsupported_file_type` | file type other than txt, md, pdf, docx |
| 422 | `text_too_short` | fewer than 250 characters or fewer than 40 words (after trimming spaces) |
| 422 | `empty_document` | the file has no text (for example a scanned PDF without a text layer: no OCR) |
| 422 | `extraction_failed` | the file cannot be read (broken or encrypted PDF, broken DOCX) |
| 503 | `model_unavailable` | the model could not be loaded |
| 404 | `not_found` | unknown path |
| 500 | `internal_error` | unexpected failure (details in `engine/logs/engine.log`) |

Real example (`POST /v1/detect {"text": "Only a few words."}`, HTTP 422):

```json
{"error": {"code": "text_too_short", "message": "Text needs at least 250 characters and 40 words.",
           "details": {"chars": 17, "words": 4, "min_chars": 250, "min_words": 40}}}
```

## POST /v1/detect

Request:

```json
{"text": "…at least 250 characters and 40 words…",
 "options": {"sentences": true, "paragraphs": true, "stats": true, "context": null}}
```

All options are optional. `sentences`, `paragraphs`, `stats` (default `true`) switch parts of the response off
(the sentence windows still run, because the mixed verdict needs them). `context` (0-6) overrides the number of
neighbor sentences in the sentence windows; the fitted sentence model assumes 2, so use it only for experiments.

Real response for the "AI + Human" example (first paragraph from a US government report, second paragraph
written by an AI model). Lists are cut after 3 items, and the paragraph texts are shortened here:

```json
{
 "document": {
  "raw_score": 0.988761, "raw_logit": 4.477, "ai_probability": 0.7087,
  "class": "mixed",
  "class_probabilities": {"human": 0.0524, "mixed": 0.8201, "ai": 0.1275},
  "confidence": "high",
  "result_key": "result.mixed",
  "result_message": "This text likely mixes AI-generated and human-written parts.",
  "ai_share": 0.4806, "windows": 1
 },
 "sentences": [
  {"text": "For example, a 1-year delay would reduce the BRAC Commission’s projected savings by about $90 million, whereas a 4-year delay would reduce savings by about $796 million.",
   "start": 0, "end": 169, "paragraph": 0, "ai_probability": 0.2212, "label": "human", "highlight": false},
  {"text": "The BRAC Commission expected $845.6 million, or 86.8 percent, of the $973.8 million implementation period savings to be achieved through personnel reductions.",
   "start": 170, "end": 328, "paragraph": 0, "ai_probability": 0.258, "label": "human", "highlight": false},
  {"text": "It expected that closing the Sacramento and San Antonio centers would eliminate 6,316 military and civilian positions.",
   "start": 329, "end": 447, "paragraph": 0, "ai_probability": 0.2721, "label": "human", "highlight": false},
  "... 9 more"
 ],
 "paragraphs": [
  {"text": "For example, a 1-year delay … every year thereafter.", "start": 0, "end": 897, "sentences": [0, 6],
   "ai_probability": 0.2451, "label": "human", "highlight": false},
  {"text": "GAO reviewed the extent to which Title I assistance … administrative capacity.", "start": 899, "end": 1841,
   "sentences": [6, 12], "ai_probability": 0.9489, "label": "ai", "highlight": true}
 ],
 "stats": {
  "words": 283, "characters": 1841, "characters_no_spaces": 1570, "sentences": 12, "paragraphs": 2,
  "avg_words_per_sentence": 23.58, "sentence_length_sd": 6.32, "burstiness": 0.268,
  "longest_sentence_words": 34, "shortest_sentence_words": 14, "avg_word_length": 5.4,
  "type_token_ratio": 0.548, "mattr_50": 0.806, "flesch_reading_ease": 31.3, "flesch_kincaid_grade": 14.7,
  "reading_time_seconds": 72, "speaking_time_seconds": 114,
  "ai_vocab": {"hits": [{"word": "sustainable", "count": 1, "ratio": 5.8, "offsets": [[966, 977]]},
                        {"word": "infrastructure", "count": 1, "ratio": 4.7, "offsets": [[1603, 1617]]}],
               "total": 2, "per_1000_words": 7.07}
 },
 "meta": {"model": "ShantanuT01/vanguard-ai-text-detector",
          "model_version": "ShantanuT01/vanguard-ai-text-detector+cal-2026-12-13",
          "sentence_method": {"name": "ctx", "k": 2, "clip_paragraph": false},
          "seconds": 0.519, "model_calls": 15, "tokens": 337, "mean_sentence_probability": 0.5833}
}
```

`document` for the "GPT" example (pure AI) and the "Human" example (public-domain book passage):

```json
{"raw_score": 1.0, "raw_logit": 24.5305, "ai_probability": 0.995, "class": "ai",
 "class_probabilities": {"human": 0.0047, "mixed": 0.0547, "ai": 0.9406}, "confidence": "high",
 "result_key": "result.ai.high", "result_message": "This text is very likely AI generated.", "ai_share": 1.0, "windows": 1}

{"raw_score": 0.000282, "raw_logit": -8.1739, "ai_probability": 0.0299, "class": "human",
 "class_probabilities": {"human": 0.9409, "mixed": 0.0301, "ai": 0.029}, "confidence": "high",
 "result_key": "result.human.high", "result_message": "This text is very likely human written.", "ai_share": 0.0, "windows": 1}
```

Response fields:

| Field | Meaning |
|---|---|
| `document.raw_score` | Vanguard sigmoid output (long texts: sigmoid of the token-weighted mean of the window logits) |
| `document.raw_logit` | the logit behind `raw_score` |
| `document.ai_probability` | calibrated P(AI) (benchmark map, 50/50 prior) |
| `document.class` | `human`, `mixed` or `ai` (the largest class probability) |
| `document.class_probabilities` | `{human, mixed, ai}`, sums to 1: human = (1 - P)(1 - m), mixed = m, ai = P(1 - m), with P = `ai_probability`, m = P(mixed) |
| `document.confidence` | `high`, `moderate` or `uncertain` (rules below) |
| `document.result_key` | message key for the UI: `result.ai.high`, `result.ai.moderate`, `result.ai.uncertain`, `result.mixed`, `result.human.high`, `result.human.moderate`, `result.human.uncertain` |
| `document.result_message` | a default English sentence for the key |
| `document.ai_share` | share of words in sentences with P(AI) ≥ 0.5 |
| `document.windows` | model windows for the document score (1 up to about 1,000 tokens, about 750 words) |
| `sentences[]` | `text`, `start`, `end` (`text[start:end]` is the sentence), `paragraph` (index), `ai_probability`, `label` (`ai` when P ≥ 0.5, else `human`), `highlight` (P ≥ 0.579) |
| `paragraphs[]` | `text`, `start`, `end`, `sentences` ([first, last + 1] sentence indexes), `ai_probability` (word-weighted mean of its sentences), `label`, `highlight` |
| `stats` | `words`, `characters`, `characters_no_spaces`, `sentences`, `paragraphs`, `avg_words_per_sentence`, `sentence_length_sd`, `burstiness` (sd / mean sentence length), `longest_sentence_words`, `shortest_sentence_words`, `avg_word_length`, `type_token_ratio`, `mattr_50` (moving-average type-token ratio, 50-word window), `flesch_reading_ease`, `flesch_kincaid_grade`, `reading_time_seconds` (238 wpm), `speaking_time_seconds` (150 wpm), `ai_vocab` (see below) |
| `meta` | model, `model_version` (model repo, or `local:<folder>` for a local model folder, + `+cal-<calibration fitted date>`; stored with each label), sentence method, server seconds, model calls, tokens, mean sentence probability |

- Offsets are Python string indexes (Unicode code points). JavaScript strings use UTF-16 code units, so text
  with characters outside the Basic Multilingual Plane (for example emoji) needs an index conversion in the UI.
  Carriage returns are kept: offsets refer to the exact text that was sent.
- Sentences: split after `.`, `!`, `?` (and closing quotes) when the next word starts with a capital letter, a
  digit or a quote. Common abbreviations (Dr., U.S., e.g., a.m., initials) and decimals do not end a sentence.
  A line break always ends a sentence. Paragraphs: blocks separated by a blank line; when the text has no blank
  line, each line is a paragraph.
- `ai_vocab`: 154 words that the benchmark AI texts use at least 4 times as often as the human texts (document
  frequency, in AI texts of at least 6 of the 14 text types, mostly lower case), for example "underscores",
  "fostering", "pivotal", "robust", "crucial". List: `engine/data/ai_vocab.json` (built by
  `engine/scripts/build_ai_vocab.py`). Some topic words remain in the list (for example "climate", "transit").
  It is a writing hint, not a detector: it does not change any score.

## POST /v1/detect/batch

Send `texts` (a list of strings) or `items` (`[{id, text}]`), plus `options` (same as `/v1/detect`). Texts are
processed one after another. Each result has `index`, `id`, `ok`, and `result` (same JSON as `/v1/detect`) or
`error`. Real example (shortened):

```json
{"items": [{"id": "essay-1", "text": "..."}, {"id": "note-2", "text": "Too short to check."}],
 "options": {"sentences": false, "paragraphs": false, "stats": false}}
```

```json
{"count": 2, "ok_count": 1, "seconds": 0.496,
 "results": [
  {"index": 0, "id": "essay-1", "ok": true,
   "result": {"document": {"raw_score": 0.999999, "raw_logit": 13.5703, "ai_probability": 0.994, "class": "ai",
                           "class_probabilities": {"human": 0.005, "mixed": 0.1688, "ai": 0.8262},
                           "confidence": "high", "result_key": "result.ai.high",
                           "result_message": "This text is very likely AI generated.", "ai_share": 0.4292, "windows": 1},
              "meta": {"seconds": 0.495, "model_calls": 26, "tokens": 304, "...": "..."}}},
  {"index": 1, "id": "note-2", "ok": false,
   "error": {"code": "text_too_short", "message": "Text needs at least 250 characters and 40 words.",
             "details": {"chars": 19, "words": 4, "min_chars": 250, "min_words": 40}}}]}
```

## POST /v1/extract

Multipart form with one field `file`. Types: `.txt`, `.md` / `.markdown` (decoded as UTF-8, else Latin-1),
`.pdf` (pypdf text layer; `pages[]` with offsets), `.docx` (python-docx paragraphs and table rows;
`paragraphs[]` with offsets). The type comes from the file name, else from the content type. Offsets index into
the returned `text`. `meets_min_length` tells whether the text is long enough for `/v1/detect`. Real example
(a two-paragraph DOCX):

```bash
curl -s -F file=@essay.docx http://127.0.0.1:8787/v1/extract
```

```json
{"text": "A first paragraph in a Word file.\n\nA second paragraph in the same file.", "format": "docx",
 "chars": 71, "words": 14,
 "paragraphs": [{"index": 0, "start": 0, "end": 33}, {"index": 1, "start": 35, "end": 71}],
 "warnings": [], "filename": "essay.docx", "bytes": 36616, "meets_min_length": false}
```

A PDF returns `"pages": [{"index": 0, "start": 0, "end": 91}, ...]` instead of `paragraphs` (pages are joined
with a blank line). No OCR: a scanned PDF gives `422 empty_document`.

## GET /v1/health

```json
{"ok": true, "version": "0.1.0",
 "model": {"loaded": true, "device": "mps", "repo": "ShantanuT01/vanguard-ai-text-detector", "load_seconds": 2.14, "error": null},
 "uptime_seconds": 201.3,
 "limits": {"min_chars": 250, "min_words": 40, "max_chars": 60000, "max_batch": 20, "max_upload_bytes": 15728640,
            "file_types": ["docx", "markdown", "md", "pdf", "text", "txt"]},
 "features": {"loaded": [], "broken": []}}
```

`model.loaded` is `false` until the first detection call. `features.broken` lists `{key, error}` for feature
routers that failed to load.

## GET /v1/examples

Six texts from the benchmark data, each with `key`, `label`, `kind`, `text`, `words` and `source`:

| key | label | kind | Source | Engine verdict |
|---|---|---|---|---|
| `human` | Human | human | Project Gutenberg book passage (public domain), 211 words | human, high |
| `gpt` | GPT | ai | openai/gpt-6-luna, persuasive essay, plain prompt, 157 words | ai, high |
| `claude` | Claude | ai | anthropic/claude-sonnet-5.5, blog post, casual prompt, 230 words | ai, high |
| `gemini` | Gemini | ai | google/gemini-4-hydrogen, explainer, persona prompt, 231 words | ai, moderate |
| `mixed` | AI + Human | mixed | US government report paragraph (public domain) + openai/gpt-6.1-terra paragraph, 271 words | mixed, high |
| `paraphrased` | Paraphrased | paraphrased | google/gemma-4-31b-it rewrite of a public-domain passage, 161 words | ai, high |

The paraphrased example was chosen among rewrites that Vanguard flags. Most AI paraphrases are harder: at the
1% false-alarm threshold the benchmark finds only 34% of "rewrite" texts. Built by `engine/scripts/build_examples.py`.

## Calibration and thresholds (document level)

Vanguard's raw score is badly calibrated: on the benchmark, texts with a raw score of 0.5-0.9 are only 35% AI.
`engine/scripts/fit_calibration.py` fits a monotonic map from the raw score to a probability and stores it in
`engine/data/calibration.json` (41 points, about 3 KB).

- Data: the ai-detector-eval benchmark, 5,442 human texts (14 text types) and 5,873 AI texts (20 models, 6
  prompt styles), raw Vanguard scores from `scores/vanguard.jsonl`.
- Method: isotonic regression (pool adjacent violators) on logit(raw score), class-balanced weights, so the
  output assumes a 50/50 prior. Linear interpolation between points; output clipped to [0.005, 0.995].
- **No separate holdout.** The map and all thresholds below come from the same benchmark that they are
  reported on. Expect somewhat worse rates on new text types and new AI models.
- In-sample Brier score (class-balanced): 0.068 calibrated, 0.089 raw.

| Raw score range | Texts | Share AI (benchmark) | Mean calibrated P(AI) |
|---|---|---|---|
| 0 - 0.01 | 2,496 | 2.8% | 3.0% |
| 0.01 - 0.5 | 2,565 | 15.0% | 14.9% |
| 0.5 - 0.9 | 779 | 35.3% | 34.9% |
| 0.9 - 0.99 | 522 | 57.9% | 58.4% |
| 0.99 - 0.999 | 308 | 79.2% | 77.2% |
| 0.999 - 1 | 4,645 | 99.0% | 99.0% |

Document confidence (thresholds on the raw score; the calibrated P(AI) reaches 0.5 at raw 0.9217):

| Verdict | Rule | Human texts flagged | AI texts found |
|---|---|---|---|
| AI, high confidence | raw ≥ 0.998733 | **0.9%** | 78.8% |
| AI, moderate or high | raw ≥ 0.929988 | 5.0% | 86.6% |
| AI, any confidence | calibrated P(AI) ≥ 0.5 (raw ≥ 0.9217) | 5.5% | 86.9% |

| Verdict | Rule | AI texts missed | Human texts cleared |
|---|---|---|---|
| Human, high confidence | raw ≤ 0.005896 | 1.0% | 40.8% |
| Human, moderate or high | raw ≤ 0.232723 | 5.0% | 75.1% |

- The class is the largest of the three class probabilities. A text can only be `ai` when P(AI) ≥ 0.5, so the
  rows above are upper bounds for the final verdicts: the mixed class can only move texts out of `ai`.
- Confidence is also capped by the winning class probability: below 0.5 it is `uncertain`, below 0.7 at most
  `moderate`. The cap can only lower the confidence, so "AI, high confidence" stays at or under 0.9% of the
  human benchmark texts.
- Mixed confidence: m ≥ 0.8 `high`, m ≥ 0.6 `moderate`, else `uncertain` (and the same cap).
- Per text type, the benchmark false alarms at the 1% threshold are highest for poetry (7.3%), native-speaker
  student essays (3.0%) and emails (1.2%) (`~/ai-detector-eval/results/analysis-final.txt`).

Parity check (`engine/scripts/check_parity.py 300`): the engine's document score on 299 benchmark texts equals
the stored benchmark score (largest difference 0.000001). Verdicts on these single, unmixed texts (in-sample):

| Truth (texts) | ai | mixed | human |
|---|---|---|---|
| human (150) | 9 (2 high, 3 moderate, 4 uncertain) | 4 | 137 |
| AI (149) | 128 (108 high) | 10 | 11 |

## Sentence-level scores

Vanguard gives one score for a whole text. Sentence scores come from extra model calls on parts of the text.

### Methods tested

| Method | What the model scores for sentence i |
|---|---|
| `doc` | nothing new: every sentence gets the document logit (baseline) |
| `single` (ctx0) | the sentence alone |
| `ctx-k` | the sentence with k neighbor sentences on each side (k = 1, 2, 3) |
| `ctx-k-clip` | the same window, cut at the paragraph border |
| `para` | the paragraph that holds the sentence |
| `loo` | leave-one-out: logit(document) - logit(document without sentence i) |
| combos | logistic regression on [window logit, paragraph logit, document logit], fitted on dev |

### Test data: spliced documents

`engine/scripts/eval_sentences.py` builds documents from benchmark texts of the same text type (poetry left out):
contiguous sentence runs from human and AI texts joined as HA, AH, HAH, AHA (mixed; AI share 30-70%) or HH, AA,
H, A (pure), 220-520 words, joined with a blank line (paragraph break) or a space (same paragraph). Every
sentence has a known label. Source texts are split into dev and test halves by an md5 of their id, so dev and
test documents never share a source text.

- Main set: 240 dev + 240 test documents (160 mixed + 80 pure each), all methods scored (about 40,000 model
  windows, 18 minutes on MPS).
- Extra set: 160 more pure documents per split, scored only with ctx-2, ctx-3, para and doc, for the mixed model.
- Metrics: sentence AUROC pooled over sentences (`mixed docs` = only sentences in mixed documents, `all docs` =
  mixed and pure documents); within-doc AUROC = mean over mixed documents.
- Note: in many benchmark AI texts the paragraphs are shorter than in the human texts, so methods that use the
  paragraph also profit from layout, not only from wording.

### Results (main set; method chosen on dev, reported on test)

| Method | dev AUROC (mixed docs) | test AUROC (mixed docs) | test AUROC (all docs) | test within-doc AUROC | test, paragraph-joined | test, space-joined | Model time for 500 words |
|---|---|---|---|---|---|---|---|
| doc | 0.521 | 0.514 | 0.695 | 0.500 | 0.527 | 0.514 | 0.13 s |
| para | 0.792 | 0.812 | 0.847 | 0.831 | 0.917 | 0.680 | 0.17 s |
| single (ctx0) | 0.765 | 0.768 | 0.765 | 0.785 | 0.789 | 0.744 | 0.22 s |
| ctx1 | 0.829 | 0.845 | 0.855 | 0.873 | 0.881 | 0.806 | 0.47 s |
| ctx2 | 0.839 | 0.857 | 0.877 | 0.901 | 0.894 | 0.821 | 0.82 s |
| ctx3 | 0.831 | 0.842 | 0.874 | 0.901 | 0.883 | 0.804 | 1.06 s |
| ctx1-clip | 0.826 | 0.837 | 0.843 | 0.861 | 0.876 | 0.790 | - |
| ctx2-clip | 0.833 | 0.851 | 0.863 | 0.882 | 0.901 | 0.790 | - |
| ctx3-clip | 0.834 | 0.847 | 0.864 | 0.882 | 0.910 | 0.770 | - |
| loo (40 docs per split) | 0.797 | 0.786 | 0.786 | 0.785 | 0.813 | 0.752 | 4.48 s |

On the same 40 test documents, `loo` reaches 0.786 against 0.845 for ctx2-clip and 0.822 for para; it is also
over the 3-second budget. Leave-one-out is weak because the document logit saturates: removing one sentence
from a clearly AI text barely moves it. (Model times: 520-word text with 37 sentences, `logs/method_latency.json`.)

| Combo (logistic, fitted on dev) | dev AUROC (mixed docs) | test AUROC (mixed docs) | test AUROC (all docs) |
|---|---|---|---|
| ctx1 + para + doc | 0.840 | 0.860 | 0.875 |
| **ctx2 + para + doc (chosen)** | 0.855 | **0.880** | **0.887** |
| ctx3 + para + doc | 0.856 | 0.878 | 0.886 |
| ctx2-clip + para + doc | 0.827 | 0.845 | 0.866 |
| ctx3-clip + para + doc | 0.829 | 0.840 | 0.864 |
| ctx2-clip + doc | 0.826 | 0.842 | 0.864 |

Selection rule (fixed before looking at test): the best dev AUROC; within 0.005 of the best, the smaller
window. ctx3 + para + doc had the best dev AUROC (0.8565) and ctx2 + para + doc was within 0.002 (0.8546), so
the engine uses **ctx-2 + paragraph + document**. Shipped model (`engine/data/sentence_model.json`), on logits:
P(AI) = sigmoid(0.2507·ctx2 + 0.1129·para − 0.0266·doc − 0.0583).

Highlight threshold: P ≥ 0.579 = the 97th percentile of sentence scores in pure human dev documents (so about 3%
of sentences in human documents light up).

### Mixed verdict

P(mixed) = m comes from a logistic model on four document statistics of the sentence probabilities: `balance`
(min of AI share and human share by words), `min_run` (the shorter of the longest AI run and the longest human
run, as a share of words), `spread` (logit of the 90th minus the 10th percentile sentence score) and `p_doc_mid`
(1 − |2P − 1|). It is fitted on the 400 dev documents (main + extra). The class weight of "mixed" (its prior)
is the largest value whose dev false-mixed rate on pure documents is at most 10%:

| Mixed prior | Dev pure docs called mixed | Dev mixed docs called mixed |
|---|---|---|
| 0.333 | 11.7% | 68.1% |
| **0.30 (chosen)** | 10.0% | 61.3% |
| 0.25 | 7.9% | 56.9% |
| 0.20 | 3.8% | 50.0% |
| 0.15 | 2.9% | 39.4% |
| 0.10 | 1.7% | 23.1% |

### End to end on test (400 documents, the shipped `detect()` code path)

| Truth | → mixed | → ai | → human | Docs |
|---|---|---|---|---|
| mixed | **99 (62%)** | 35 | 26 | 160 |
| pure AI | 21 (17%) | 93 | 8 | 122 |
| pure human | 4 (3.4%) | 0 | 114 | 118 |

| Measure | Test value |
|---|---|
| 3-class document accuracy | 76.5% |
| Mixed found as mixed, paragraph-joined / space-joined | 66.7% / 56.2% |
| Sentence AUROC, all docs / inside mixed docs | 0.898 / 0.880 |
| Highlight precision / recall (AI sentences) | 93.2% / 66.4% |
| Sentences highlighted in pure human docs | 3.4% |
| Sentences highlighted in pure AI docs | 69% |

Plain statement: sentence-level quality is moderate. The engine finds AI paragraphs next to human paragraphs
well (paragraph-joined AUROC about 0.9), but it misses about a third of AI sentences, it finds a mixed document
only about 6 times in 10, and it calls about 1 in 6 fully AI documents "mixed". Single short sentences carry
little signal (ctx0 AUROC 0.77). The numbers come from spliced documents (whole runs of AI and human text with a
clean border), not from real edited documents, where AI and human text interleave inside sentences.

A tested alternative that the engine does not use: P(sentence) = P(ai class) + m · local P. It lights up 86% of
the sentences in AI documents (instead of 69%), but inside mixed documents the AUROC drops from 0.88 to 0.78
and the highlight precision from 89% to 70%.

## Latency

Live service, MPS, model warm (`engine/tests/test_latency.py`, `engine/logs/latency.json`):

| Text | Wall time (median) | Model calls | Document windows |
|---|---|---|---|
| 520 words | **0.96 s** (runs 0.96, 0.96, 0.95) | 41 | 1 |
| 1,012 words | 2.15 s | 67 | 2 |
| 2,500 words | 5.18 s | 154 | 6 |

- Budget: about 3 s for 500 words. Measured: 0.96 s. First call after a start or reload: add about 4 s.
- Model load: 2-4 s from the local cache. Throughput: about 5,000 tokens per second on MPS.
- Requests run one at a time; a batch of 20 texts of 500 words takes about 20 s.
- The upper limit (60,000 characters, about 10,000 words) takes about 20-25 s (estimate from the rate above,
  not measured).

## Tests

`engine/tests` (pytest). Most tests call the live service at `LITMUS_URL` (default `http://127.0.0.1:8787`);
`test_pipeline_unit.py` and `test_features.py` run without the service (a fake model and a temporary features
folder).

```bash
~/ai-detector-eval/.venv/bin/python -m pytest -v engine/tests -p no:cacheprovider
```

Output of the last run (2026-12-13):

```
tests/test_api_contract.py::test_health PASSED                           [  2%]
tests/test_api_contract.py::test_examples PASSED                         [  5%]
tests/test_api_contract.py::test_detect_shape PASSED                     [  7%]
tests/test_api_contract.py::test_detect_offsets_with_crlf PASSED         [ 10%]
tests/test_api_contract.py::test_detect_options_off PASSED               [ 13%]
tests/test_api_contract.py::test_batch PASSED                            [ 15%]
tests/test_calibration.py::test_map_monotonic_and_bounded PASSED         [ 18%]
tests/test_calibration.py::test_ai_high_threshold_under_one_percent PASSED [ 21%]
tests/test_calibration.py::test_known_ai_text_is_ai PASSED               [ 23%]
tests/test_calibration.py::test_known_human_text_is_human PASSED         [ 26%]
tests/test_errors.py::test_too_short PASSED                              [ 28%]
tests/test_errors.py::test_whitespace_only PASSED                        [ 31%]
tests/test_errors.py::test_too_long PASSED                               [ 34%]
tests/test_errors.py::test_missing_text PASSED                           [ 36%]
tests/test_errors.py::test_wrong_type PASSED                             [ 39%]
tests/test_errors.py::test_bad_json PASSED                               [ 42%]
tests/test_errors.py::test_bad_option PASSED                             [ 44%]
tests/test_errors.py::test_batch_empty PASSED                            [ 47%]
tests/test_errors.py::test_batch_too_large PASSED                        [ 50%]
tests/test_errors.py::test_not_found PASSED                              [ 52%]
tests/test_errors.py::test_cors_localhost PASSED                         [ 55%]
tests/test_extract.py::test_txt PASSED                                   [ 57%]
tests/test_extract.py::test_md PASSED                                    [ 60%]
tests/test_extract.py::test_pdf_pages PASSED                             [ 63%]
tests/test_extract.py::test_docx_paragraphs PASSED                       [ 65%]
tests/test_extract.py::test_unsupported_type PASSED                      [ 68%]
tests/test_extract.py::test_empty_file PASSED                            [ 71%]
tests/test_extract.py::test_broken_pdf PASSED                            [ 73%]
tests/test_extract.py::test_missing_file_field PASSED                    [ 76%]
tests/test_features.py::test_feature_loading PASSED                      [ 78%]
tests/test_latency.py::test_latency PASSED                               [ 81%]
tests/test_mixed.py::test_mixed_example PASSED                           [ 84%]
tests/test_mixed.py::test_human_then_ai_built_from_examples PASSED       [ 86%]
tests/test_pipeline_unit.py::test_short_doc_one_window PASSED            [ 89%]
tests/test_pipeline_unit.py::test_long_doc_uses_windows PASSED           [ 92%]
tests/test_pipeline_unit.py::test_pack_windows_cover_everything PASSED   [ 94%]
tests/test_pipeline_unit.py::test_segment_offsets_and_abbreviations PASSED [ 97%]
tests/test_pipeline_unit.py::test_validate_limits PASSED                 [100%]

============================= 38 passed in 18.34s ==============================
```

What the tests cover: response shapes and exact offsets (also with CRLF line ends), class probabilities summing
to 1, batch with a failing item, the six examples, known AI texts → `ai`, known human text → `human` with no
highlight, the mixed example → `mixed` with the AI paragraph scored higher, txt/md/pdf/docx extraction with
offsets, every error code, CORS for localhost only, feature router loading (good, broken, missing `router`,
reserved key, folder name with a dash), long-text windows, and the 500-word latency (hard limit 6 s).

## Limits

- English only. The benchmark and the sentence splitter are English; other languages are not measured.
- Minimum 250 characters and 40 words; maximum 60,000 characters. Short texts are unreliable even above the
  minimum.
- Long texts: windows of up to 1,000 tokens (whole sentences, about 50% overlap), document logit = token-weighted
  mean. Calibration was fitted on single texts of about 200-250 words; long texts are not separately measured.
- Paraphrased or "humanized" AI text: weak (34% found at the 1% threshold for AI rewrites of human text).
- Text types with more false alarms: poetry, student essays, emails (see above). Non-native English essays: 0.9%
  at the 1% threshold on the benchmark.
- AI models newer than the benchmark are not measured. The weakest model in the benchmark (openai/gpt-6.2-sol) is
  found only 37% of the time at the 1% threshold.
- Sentence and mixed results are moderate (see above). The mixed verdict is fitted on spliced documents only.
- No OCR for scanned PDFs. No language detection. No streaming. One inference at a time.
- All document thresholds come from one benchmark without a separate holdout (the sentence and mixed models do
  have a dev/test split of source texts).

## Files

| Path | What |
|---|---|
| `engine/main.py` | FastAPI app, routes, error handlers, feature router loading |
| `engine/litmus_engine/model.py` | lazy model load, device choice, lock, batched scoring |
| `engine/litmus_engine/detect.py` | pipeline: windows, sentence features, classes, response |
| `engine/litmus_engine/calibration.py` | runtime use of the JSON maps and thresholds |
| `engine/litmus_engine/segment.py` | paragraph and sentence splitting with offsets |
| `engine/litmus_engine/stats.py` | writing statistics and AI-vocabulary hits |
| `engine/litmus_engine/extract.py` | txt, md, pdf, docx extraction |
| `engine/litmus_engine/features.py` | feature router auto-include |
| `engine/features/labels/` | labels store: router, SQLite schema, text keys (see "Labels store") |
| `engine/data/calibration.json` | document calibration map and thresholds |
| `engine/data/sentence_model.json` | sentence model, highlight threshold, mixed model |
| `engine/data/sentence_eval.json` | all sentence-level numbers in this file |
| `engine/data/parity_check.json` | engine vs benchmark score check |
| `engine/data/examples.json`, `engine/data/ai_vocab.json` | scanner examples, AI vocabulary |
| `engine/scripts/fit_calibration.py` | re-fit the document calibration |
| `engine/scripts/eval_sentences.py` | `build`, `build_extra`, `score` (resumable), `fit` |
| `engine/scripts/build_examples.py`, `build_ai_vocab.py`, `check_parity.py`, `api_examples.py` | data and checks |

Re-fit everything: `fit_calibration.py`, then `eval_sentences.py all` (the work files go to
`~/.litmus-work/engine/eval`, outside the repo, because they hold benchmark text; about 25
minutes on MPS), then `stop.sh` and `run.sh`.

## Feature routers

Other parts of GPTHero add server features without editing the core:

1. Create `engine/features/<key>/router.py` (key: `[a-z0-9][a-z0-9_-]*`; `detect`, `extract`, `health`,
   `examples`, `calibration`, `docs` are reserved).
2. Define `router = fastapi.APIRouter()` in it. The engine mounts it under `/v1/<key>`.
3. Uvicorn `--reload` picks up the new folder. Check `GET /v1/health` → `features.loaded` / `features.broken`.

A router that fails to import (syntax error, missing package, no `router`) is skipped and listed in
`features.broken` with the error text. The other routes keep working. Inside a feature, call the detector with
`from litmus_engine.detect import detect` (same JSON as `POST /v1/detect`) or `litmus_engine.model.score_logits`.
See `engine/features/README.md`.

## Labels store (feature router `labels`)

The local training store for the feedback controls of the web app (design: `the design notes` sections
4 and 5). Code: `engine/features/labels/` (`router.py`, `store.py`, `textkey.py`). Data:
`engine/features/labels/data/labels.sqlite` (WAL, `secure_delete` on, git-ignored) and `data/salt` (random, made
on first use). Tests: `engine/tests/test_labels.py` (no service and no model needed).

| Method and path | Body or query | Effect |
|---|---|---|
| `POST /v1/labels/scans` | `scan_id`, `parent_scan_id?`, `install_id`, `surface` (`scan_page`, `dashboard`), `input_kind` (`paste`, `upload`, `example`, `rescan`, `editor`), `text`, `document` (`raw_score`, `ai_probability`, `class`, `confidence`, `ai_share`), `model_version`, `answer?` | Writes `scans` (hash, MinHash, counts, scores; never the text) and, when the row showed, `asks`. Writes `samples.text` only when every rule below holds. The same `scan_id` again is a no-op. |
| `POST /v1/labels/answers` | `scan_id`, `install_id`, `op`: `undo`, `set` (a late answer, refused with 422 when `verdict_visible` is 1), `followup` (`ai_tool`, `edit_level`) | `undo` deletes the `asks` row and a kept text of the scan and writes the event `answer_undone`. |
| `POST /v1/labels/ratings` | `rating_id?` (upsert key), `scan_id`, `install_id`, `value` (`right`, `wrong`, `cleared`), `reason?`, `note?` (280 characters), `surface`, `verdict`, `confidence`, `score_cal` | Writes one `ratings` row. Never a label, never a `samples` row. The note is kept only with a `train` consent. |
| `GET /v1/labels/consent?install_id=` | | `{scope, version, given_at, adult_confirmed, asks_off}`; `scope` is `null`, `train` or `declined`. |
| `POST /v1/labels/consent` | `install_id`, `scope?`, `version?`, `adult_confirmed?`, `asks_off?` | `train` needs `adult_confirmed: true`. `declined` after `train` clears every kept text of the install and writes tombstones (`consent_withdrawn`). |
| `GET /v1/labels/mine?install_id=` | | Counts for "See what is stored": `scans`, `answers`, `ratings`, `texts`, `notes`, and the consent. |
| `DELETE /v1/labels/mine?install_id=` | | Deletes every scan, answer, rating, sample and event of the install, writes a tombstone (`user_request`) for each text hash, then checkpoints the WAL. The consent and the question setting stay. |
| `GET /v1/labels/info` | | Store status, no user data. |

Rules that `store.py` enforces:

- `user_key` = SHA-256(salt + install id). The install id is a random UUID in the browser (`litmus:labels:install-id`).
- Text keys (`textkey.py`): Unicode NFC, trim, single spaces; SHA-256 of that; MinHash with 128 hash functions over
  lower-case word 5-grams (blake2b + `(a·x + b) mod 2^61-1`), stored as 128 × uint32. Plain Python, no package.
- `samples.text` is written only with an open `train` consent with `adult_confirmed = 1`, an answer `self`, `ai`
  or `mixed`, `verdict_visible = 0`, and no tombstone for the text hash. `not_mine`, a skipped row, a re-scan and a
  rating never keep text. A kept sample starts as `quarantine` for 7 days (`eligible_at`); `holdout` = SHA-256
  (`family_id`) mod 100 < 20; `audit` with chance 0.05.
- Changes to the schema of plan section 5.2: `ratings` also has `user_key`, `surface`, `verdict`, `confidence` and
  `score_cal` (section 4.8 lists them, and a dashboard rating has no `scans` row). Foreign keys are not enforced.

The web client is `web/lib/scan/labels.ts`: every call has a 2-second timeout, and scan records and ratings are
fire and forget, so a label error never blocks or slows a scan. Test flag: `localStorage["litmus:labels:test-break"]
= "1"` sends every label call to a path that does not exist (scans must still work). Localhost only: a hosted
version needs sign-in on these routes.
