"""File extraction: txt, md, pdf, docx, and the error codes."""
import io

PARA1 = "The first paragraph talks about rivers and the towns that grew along them over many years."
PARA2 = "The second paragraph is about bridges, ferries and the people who crossed the water every day."


def make_pdf(pages):
    """A minimal valid PDF with one line of Helvetica text per page (no PDF library needed)."""
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    kids = []
    for text in pages:
        stream = f"BT /F1 11 Tf 40 750 Td ({text}) Tj ET".encode()
        objs.append(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream")
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {len(objs)} 0 R "
                    f"/Resources << /Font << /F1 3 0 R >> >> >>")
        kids.append(len(objs))
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>"
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(out.tell())
        body = o if isinstance(o, bytes) else o.encode()
        out.write(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def make_docx(paras):
    import docx
    d = docx.Document()
    for p in paras:
        d.add_paragraph(p)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def post(client, name, data, ctype="application/octet-stream"):
    return client.post("/v1/extract", files={"file": (name, data, ctype)})


def test_txt(client):
    r = post(client, "a.txt", (PARA1 + "\r\n\r\n" + PARA2).encode(), "text/plain")
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["format"] == "txt"
    assert j["text"] == PARA1 + "\n\n" + PARA2
    assert len(j["paragraphs"]) == 2
    p = j["paragraphs"][1]
    assert j["text"][p["start"]:p["end"]] == PARA2


def test_md(client):
    r = post(client, "notes.md", ("# Title\n\n" + PARA1).encode())
    assert r.status_code == 200
    assert r.json()["format"] == "md"
    assert PARA1 in r.json()["text"]


def test_pdf_pages(client):
    r = post(client, "doc.pdf", make_pdf([PARA1, PARA2]), "application/pdf")
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["format"] == "pdf"
    assert len(j["pages"]) == 2
    for page, want in zip(j["pages"], (PARA1, PARA2)):
        assert j["text"][page["start"]:page["end"]].strip() == want


def test_docx_paragraphs(client):
    r = post(client, "doc.docx", make_docx([PARA1, "", PARA2]))
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["format"] == "docx"
    assert [j["text"][p["start"]:p["end"]] for p in j["paragraphs"]] == [PARA1, PARA2]


def test_unsupported_type(client):
    r = post(client, "image.png", b"\x89PNG\r\n\x1a\n0000")
    assert r.status_code == 415
    assert r.json()["error"]["code"] == "unsupported_file_type"


def test_empty_file(client):
    r = post(client, "empty.txt", b"")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "empty_document"


def test_broken_pdf(client):
    r = post(client, "broken.pdf", b"%PDF-1.4 this is not a real pdf")
    assert r.status_code == 422
    assert r.json()["error"]["code"] in ("extraction_failed", "empty_document")


def test_missing_file_field(client):
    r = client.post("/v1/extract", data={"x": "1"})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "invalid_request"
