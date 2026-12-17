"""Text keys for the labels store: normalization, SHA-256 and MinHash.

Plain Python (hashlib), no extra package.
- normalize(): Unicode NFC, trim, every run of white space becomes one space.
- sha256(): hex SHA-256 of the normalized text (UTF-8).
- minhash(): 128 hash functions over word 5-grams of the lower-cased normalized text.
  Each 5-gram gets one 64-bit value (blake2b); hash function i is (a_i * x + b_i) mod (2^61 - 1), cut to 32 bits.
  The 128 (a, b) pairs come from a fixed seed, so a stored MinHash stays comparable across runs.
- jaccard(): the share of equal MinHash slots, an estimate of the Jaccard similarity of the 5-gram sets.
"""
from __future__ import annotations

import hashlib
import re
import struct
import unicodedata

NUM_HASHES = 128
SHINGLE_WORDS = 5
_PRIME = (1 << 61) - 1
_MASK32 = (1 << 32) - 1
_WS = re.compile(r"\s+")
_WORD = re.compile(r"\w+", re.UNICODE)


def _params() -> list[tuple[int, int]]:
    out = []
    for i in range(NUM_HASHES):
        h = hashlib.blake2b(f"gpthero-minhash-v1:{i}".encode(), digest_size=16).digest()
        a = int.from_bytes(h[:8], "little") % (_PRIME - 1) + 1
        b = int.from_bytes(h[8:], "little") % _PRIME
        out.append((a, b))
    return out


_AB = _params()


def normalize(text: str) -> str:
    return _WS.sub(" ", unicodedata.normalize("NFC", text or "")).strip()


def sha256(text: str) -> str:
    return hashlib.sha256(normalize(text).encode("utf-8")).hexdigest()


def words(text: str) -> list[str]:
    return _WORD.findall(normalize(text).lower())


def shingles(text: str, k: int = SHINGLE_WORDS) -> set[str]:
    w = words(text)
    if not w:
        return set()
    if len(w) < k:
        return {" ".join(w)}
    return {" ".join(w[i:i + k]) for i in range(len(w) - k + 1)}


def _h64(s: str) -> int:
    return int.from_bytes(hashlib.blake2b(s.encode("utf-8"), digest_size=8).digest(), "little")


def minhash(text: str) -> list[int]:
    xs = [_h64(s) for s in shingles(text)]
    if not xs:
        return [_MASK32] * NUM_HASHES
    p = _PRIME
    return [min((a * x + b) % p for x in xs) & _MASK32 for a, b in _AB]


def pack(sig: list[int]) -> bytes:
    return struct.pack(f"<{NUM_HASHES}I", *sig)


def unpack(blob: bytes) -> list[int]:
    return list(struct.unpack(f"<{NUM_HASHES}I", blob))


def jaccard(a: list[int] | bytes, b: list[int] | bytes) -> float:
    if isinstance(a, (bytes, bytearray)):
        a = unpack(a)
    if isinstance(b, (bytes, bytearray)):
        b = unpack(b)
    return sum(1 for x, y in zip(a, b) if x == y) / NUM_HASHES
