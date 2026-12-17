"""Text extraction from uploaded files: .txt, .md, .pdf (pypdf), .docx (python-docx).

Returns {"text", "format", "pages" or "paragraphs": [{index, start, end}], "chars", "words", "warnings"}.
Offsets index into the returned text.
"""
import io
import re

from . import segment


class ExtractError(Exception):
    def __init__(self, code, message, status=422):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


TEXT_EXT = {"txt", "md", "markdown", "text"}
SUPPORTED = sorted(TEXT_EXT | {"pdf", "docx"})


def _decode(data):
    for enc in ("utf-8-sig", "utf-16") if data[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig",):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            pass
    return data.decode("latin-1")


def _clean(t):
    t = t.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    t = re.sub(r"[ \t]+\n", "\n", t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


def _kind(filename, content_type):
    ext = (filename or "").rsplit(".", 1)[-1].lower() if "." in (filename or "") else ""
    if ext in TEXT_EXT or ext in ("pdf", "docx"):
        return ext
    ct = (content_type or "").lower()
    if "pdf" in ct:
        return "pdf"
    if "wordprocessingml" in ct:
        return "docx"
    if ct.startswith("text/"):
        return "txt"
    return ext or "unknown"


def _blocks(text, kind, extra=None):
    out = {"text": text, "format": kind, "chars": len(text), "words": len(segment.words(text))}
    out.update(extra or {})
    return out


def extract(data: bytes, filename: str = "", content_type: str = ""):
    kind = _kind(filename, content_type)
    if kind not in SUPPORTED:
        raise ExtractError("unsupported_file_type", f"Supported file types: {', '.join(SUPPORTED)}.", 415)
    warnings = []
    if kind in TEXT_EXT:
        text = _clean(_decode(data))
        paras = [{"index": p.paragraph, "start": p.start, "end": p.end} for p in segment.paragraphs(text)]
        res = _blocks(text, "md" if kind in ("md", "markdown") else "txt", {"paragraphs": paras})
    elif kind == "pdf":
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                try:
                    reader.decrypt("")
                except Exception:
                    raise ExtractError("extraction_failed", "The PDF is encrypted.")
            parts, pages, pos = [], [], 0
            for i, page in enumerate(reader.pages):
                t = _clean(page.extract_text() or "")
                if parts:
                    pos += 2  # the "\n\n" between pages
                pages.append({"index": i, "start": pos, "end": pos + len(t)})
                parts.append(t)
                pos += len(t)
            text = "\n\n".join(parts)
        except ExtractError:
            raise
        except Exception as e:
            raise ExtractError("extraction_failed", f"Could not read the PDF ({type(e).__name__}).")
        if not text.strip():
            warnings.append("no_text_layer")  # scanned PDF: no OCR in this version
        res = _blocks(text, "pdf", {"pages": pages})
    else:  # docx
        try:
            import docx
            d = docx.Document(io.BytesIO(data))
            items = [p.text for p in d.paragraphs]
            for table in d.tables:
                for row in table.rows:
                    items.append(" | ".join(c.text for c in row.cells))
        except Exception as e:
            raise ExtractError("extraction_failed", f"Could not read the DOCX file ({type(e).__name__}).")
        paras, parts, pos = [], [], 0
        for t in items:
            t = t.strip()
            if not t:
                continue
            if parts:
                pos += 2
            paras.append({"index": len(paras), "start": pos, "end": pos + len(t)})
            parts.append(t)
            pos += len(t)
        text = "\n\n".join(parts)
        res = _blocks(text, "docx", {"paragraphs": paras})
    if not res["text"].strip():
        msg = "No text found in the file."
        if kind == "pdf":
            msg += " Scanned PDFs need OCR, which this version does not do."
        raise ExtractError("empty_document", msg)
    res["warnings"] = warnings
    return res
