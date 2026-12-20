"""Paths and settings. Every value can be changed with an environment variable."""
import os
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ENGINE_DIR / "data"
FEATURES_DIR = ENGINE_DIR / "features"

MODEL_REPO = os.environ.get("LITMUS_MODEL_REPO", "ShantanuT01/vanguard-ai-text-detector")
MODEL_CACHE = Path(os.environ.get("LITMUS_MODEL_CACHE", str(ENGINE_DIR / "models")))
# "auto" = MPS when available, else CPU. Set "cpu" to force the CPU.
DEVICE = os.environ.get("LITMUS_DEVICE", "auto")

MAX_MODEL_TOKENS = 1024          # Vanguard was trained and benchmarked with at most 1024 tokens
WINDOW_TOKENS = int(os.environ.get("LITMUS_WINDOW_TOKENS", "1000"))  # content tokens per document window
# Cap on per-sentence context windows in a single scan (keeps long CPU scans fast; 0 = score every sentence).
MAX_SENT_WINDOWS = int(os.environ.get("LITMUS_MAX_SENT_WINDOWS", "40"))
MIN_CHARS = int(os.environ.get("LITMUS_MIN_CHARS", "250"))
MIN_WORDS = int(os.environ.get("LITMUS_MIN_WORDS", "40"))
MAX_CHARS = int(os.environ.get("LITMUS_MAX_CHARS", "60000"))
MAX_BATCH = int(os.environ.get("LITMUS_MAX_BATCH", "20"))
MAX_UPLOAD_BYTES = int(os.environ.get("LITMUS_MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))

# Detector backend. "torch" = PyTorch (Apple GPU or CPU, 32-bit weights, the default on a computer).
# "onnx" = ONNX Runtime on the CPU with the 8-bit copy of the model (no PyTorch needed; used when hosted).
ONNX_DIR = Path(os.environ.get("LITMUS_ONNX_DIR", str(ENGINE_DIR / "models" / "onnx")))
ONNX_MODEL = ONNX_DIR / "vanguard-int8.onnx"
ONNX_TOKENIZER = ONNX_DIR / "tokenizer.json"
# Hosted run (a serverless function): the code folder is read-only, so every store writes under one
# temporary folder. LITMUS_DATA_DIR sets it; on Vercel it is /tmp/gpthero unless set.
HOSTED = os.environ.get("LITMUS_HOSTED", "") == "1" or bool(os.environ.get("VERCEL"))
BACKEND = os.environ.get("LITMUS_BACKEND", "").strip().lower() or ("onnx" if HOSTED else "torch")
WRITABLE_ROOT = os.environ.get("LITMUS_DATA_DIR") or ("/tmp/gpthero" if HOSTED else "")


# Shared secret of a hosted engine. When it is set, every request must carry "Authorization: Bearer <secret>".
# A hosted engine without a secret answers 503: it never runs open on the internet.
ENGINE_SECRET = os.environ.get("LITMUS_ENGINE_SECRET", "").strip()


def data_path(default, key):
    """Path of a store file. `default` is the path on a computer; a hosted run uses WRITABLE_ROOT/<key>/<name>."""
    default = Path(default)
    if not WRITABLE_ROOT:
        return default
    return Path(WRITABLE_ROOT) / key / default.name


# The calibration that matches the backend: the 8-bit copy has its own file when one was fitted.
_CAL_ONNX = DATA_DIR / "calibration-int8.json"
CALIBRATION_FILE = _CAL_ONNX if (BACKEND == "onnx" and _CAL_ONNX.exists()) else DATA_DIR / "calibration.json"
EXAMPLES_FILE = DATA_DIR / "examples.json"
AI_VOCAB_FILE = DATA_DIR / "ai_vocab.json"
