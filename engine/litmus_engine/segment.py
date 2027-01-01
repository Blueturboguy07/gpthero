"""Split text into paragraphs and sentences with character offsets into the original string.

Rules:
- Paragraphs: blocks separated by a blank line. When the text has no blank line, every non-empty line is a paragraph.
- Sentences: split inside each line after . ! ? (and closing quotes or brackets) when the next character starts a new
  sentence. Common abbreviations, initials and decimal numbers do not end a sentence. A line break always ends a sentence.
- Every offset is a Python string index: text[start:end] is the exact span.
"""
import re
from dataclasses import dataclass

# "etc" is left out on purpose: it ends sentences more often than not
ABBREV = {
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "mt", "vs", "e.g", "i.e", "cf", "al", "fig", "figs",
    "nos", "vol", "vols", "pp", "eds", "inc", "ltd", "co", "corp", "dept", "univ", "sen", "rep", "rev", "lt",
    "col", "sgt", "capt", "cmdr", "adm", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct",
    "nov", "dec", "approx", "u.s", "u.k", "u.n", "e.u", "ph.d", "b.a", "m.a", "a.m", "p.m", "eq", "refs", "viz",
    "ave", "blvd",
}

# candidate end: run of . ! ? (or an ellipsis char), then optional closing quotes/brackets, then whitespace
_END = re.compile(r'([.!?…]+)(["\'”’)\]]*)(\s+)')
_NEXT_START = re.compile(r'["\'“‘(\[]*[A-Z0-9À-ɏ]')
_WORD = re.compile(r"[A-Za-z0-9À-ɏ]+(?:['’][A-Za-z]+)*")


@dataclass
class Span:
    start: int
    end: int
    text: str
    paragraph: int = 0


def _is_abbrev(line: str, dot_pos: int) -> bool:
    """True when the period at dot_pos belongs to an abbreviation, an initial or a number."""
    j = dot_pos
    while j > 0 and not line[j - 1].isspace() and line[j - 1] not in "(\"'“":
        j -= 1
    tok = line[j:dot_pos].lower().rstrip(".")
    if not tok:
        return False
    if tok in ABBREV:
        return True
    if len(tok) == 1 and tok.isalpha():  # an initial such as "J. Smith"
        return True
    if re.fullmatch(r"(?:[a-z]\.)+[a-z]", tok):  # u.s, e.g, ph.d
        return True
    return False


def _split_line(text: str, a: int, b: int):
    """Sentence spans inside text[a:b] (one line, no newline)."""
    line = text[a:b]
    out, s = [], 0
    for m in _END.finditer(line):
        punct = m.group(1)
        end = m.end(2)  # sentence ends after closing quotes
        nxt = m.end(3)
        if nxt >= len(line):
            continue
        if not _NEXT_START.match(line, nxt):
            continue
        if punct == "." and _is_abbrev(line, m.start(1)):
            continue
        out.append((s, end))
        s = nxt
    out.append((s, len(line)))
    spans = []
    for x, y in out:
        while x < y and line[x].isspace():
            x += 1
        while y > x and line[y - 1].isspace():
            y -= 1
        if y > x:
            spans.append((a + x, a + y))
    return spans


def paragraphs(text: str):
    """Paragraph spans."""
    if re.search(r"\n[ \t]*\n", text):
        parts = [(m.start(), m.end()) for m in re.finditer(r"(?:[^\n]|\n(?![ \t]*\n))+", text)]
    else:
        parts = [(m.start(), m.end()) for m in re.finditer(r"[^\n]+", text)]
    out = []
    for a, b in parts:
        while a < b and text[a].isspace():
            a += 1
        while b > a and text[b - 1].isspace():
            b -= 1
        if b > a:
            out.append(Span(a, b, text[a:b], len(out)))
    return out


def sentences(text: str, paras=None):
    """Sentence spans, each tagged with its paragraph index. Very short fragments join the previous sentence."""
    paras = paras if paras is not None else paragraphs(text)
    out = []
    for p in paras:
        pos = p.start
        for line in text[p.start:p.end].split("\n"):
            a, b = pos, pos + len(line)
            pos = b + 1
            for x, y in _split_line(text, a, b):
                frag = text[x:y]
                if out and out[-1].paragraph == p.paragraph and len(_WORD.findall(frag)) == 0:
                    prev = out[-1]  # punctuation-only fragment: join it to the previous sentence
                    out[-1] = Span(prev.start, y, text[prev.start:y], prev.paragraph)
                    continue
                out.append(Span(x, y, frag, p.paragraph))
    return out


def words(text: str):
    return _WORD.findall(text)


def other_script(text: str) -> bool:
    """Most letters are not Latin (Russian, Chinese, Arabic ...): words() does not see them."""
    letters = [c for c in text if c.isalpha()]
    return 2 * sum(c > "\u024f" and not "\u1e00" <= c <= "\u1eff" for c in letters) > len(letters)
