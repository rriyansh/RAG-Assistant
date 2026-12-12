"""Extract bounded PDF and DOCX document text without network access."""
from __future__ import annotations

import io
import json
import sys

MAX_BYTES = 2_000_000
MAX_TEXT = 400_000
MAX_PAGES = 120


def _read_docx(source: bytes) -> list[str]:
    from zipfile import ZipFile

    from defusedxml import ElementTree

    member = "word/document.xml"
    xml_limit = 2_000_000
    with ZipFile(io.BytesIO(source)) as archive:
        entries = archive.infolist()
        matches = [item for item in entries if item.filename == member]
        if len(entries) > 256 or len(matches) != 1:
            raise ValueError("Invalid DOCX document")
        document = matches[0]
        if document.flag_bits & 1 or document.file_size > xml_limit:
            raise ValueError("Encrypted or oversized DOCX document")
        # No extraction, relationship traversal, embedded objects, or external content.
        with archive.open(document) as reader:
            markup = reader.read(xml_limit + 1)
        if len(markup) > xml_limit:
            raise ValueError("DOCX XML exceeds limit")
    word = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    doc = ElementTree.fromstring(markup, forbid_dtd=True, forbid_entities=True, forbid_external=True)
    if doc.tag != word + "document":
        raise ValueError("Invalid DOCX text document")
    body = doc.find(word + "body")
    if body is None:
        raise ValueError("The DOCX has no body")
    paragraphs: list[str] = []
    total = 0
    for paragraph in body.iter(word + "p"):
        parts = []
        for child in paragraph.iter():
            if child.tag == word + "t" and child.text:
                parts.append(child.text)
            elif child.tag in {word + "tab", word + "br"}:
                parts.append(" ")
        text = "".join(parts).strip()
        if text:
            total += len(text) + 2
            if total > MAX_TEXT:
                raise ValueError("Extracted text exceeds limit")
            paragraphs.append(text)
    return ["\n\n".join(paragraphs)]


def main() -> None:
    # Document extraction requires POSIX resource limits. Fail closed on unsupported platforms.
    import resource

    for kind, ceiling in (
        (resource.RLIMIT_AS, 384 * 1024 * 1024),
        (resource.RLIMIT_CPU, 7),
        (resource.RLIMIT_CORE, 0),
    ):
        _, hard = resource.getrlimit(kind)
        enforced = ceiling if hard == resource.RLIM_INFINITY else min(ceiling, hard)
        resource.setrlimit(kind, (enforced, enforced))

    source = sys.stdin.buffer.read(MAX_BYTES + 1)
    if len(source) > MAX_BYTES:
        raise ValueError("File too large")
    if sys.argv[1:] == ["docx"]:
        sys.stdout.buffer.write(json.dumps(_read_docx(source), ensure_ascii=False).encode("utf-8"))
        return
    if sys.argv[1:]:
        raise ValueError("Unsupported parser mode")

    from pypdf import PdfReader

    pdf = PdfReader(io.BytesIO(source))
    if pdf.is_encrypted or len(pdf.pages) > MAX_PAGES:
        raise ValueError("Encrypted or oversized PDF")
    pages: list[str] = []
    total = 0
    for page in pdf.pages:
        content = page.extract_text() or ""
        total += len(content) + 1
        if total > MAX_TEXT:
            raise ValueError("Extracted text exceeds limit")
        pages.append(content)
    sys.stdout.buffer.write(json.dumps(pages, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Parent returns a generic parse error; parser output and document data are not logged.
        sys.exit(2)
