"""Run the bounded PDF parser in a disposable child process (no network calls)."""
from __future__ import annotations

import io
import json
import sys

MAX_BYTES = 2_000_000
MAX_TEXT = 400_000
MAX_PAGES = 120


def main() -> None:
    # Company PDF ingestion requires POSIX resource limits. Fail closed on unsupported platforms.
    import resource

    for kind, ceiling in (
        (resource.RLIMIT_AS, 384 * 1024 * 1024),
        (resource.RLIMIT_CPU, 7),
        (resource.RLIMIT_CORE, 0),
    ):
        _, hard = resource.getrlimit(kind)
        enforced = ceiling if hard == resource.RLIM_INFINITY else min(ceiling, hard)
        resource.setrlimit(kind, (enforced, enforced))

    from pypdf import PdfReader

    source = sys.stdin.buffer.read(MAX_BYTES + 1)
    if len(source) > MAX_BYTES:
        raise ValueError("File too large")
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
