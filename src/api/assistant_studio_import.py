"""Bounded Studio document reader; run only as a short-lived subprocess."""
from __future__ import annotations

import json
import sys
from pathlib import PurePath

MAX_FILE = 2_000_000
MAX_TEXT = 120_000
CHUNK_SIZE = 1_250
OVERLAP = 120


def main() -> int:
    try:
        import resource
    except ImportError:
        pass  # Windows relies on the parent process deadline and parser limits.
    else:
        for limit, ceiling in (
            (resource.RLIMIT_AS, 640 * 1024 * 1024),
            (resource.RLIMIT_CPU, 25),
            (resource.RLIMIT_CORE, 0),
        ):
            _, hard = resource.getrlimit(limit)
            enforced = ceiling if hard == resource.RLIM_INFINITY else min(hard, ceiling)
            resource.setrlimit(limit, (enforced, enforced))

    from fastapi import HTTPException
    from src.api.studio_import import extract, image_preview

    filename = sys.argv[1]
    data = sys.stdin.buffer.read(MAX_FILE + 1)
    if not 0 < len(data) <= MAX_FILE:
        return 2
    try:
        text = extract(filename, data)
        if len(text) > MAX_TEXT:
            return 2
        items = []
        step = CHUNK_SIZE - OVERLAP
        for start in range(0, len(text), step):
            end = start + CHUNK_SIZE
            section = text[start:end].strip()
            if section:
                items.append({"title": filename, "text": section})
            if end >= len(text):
                break
        if items and PurePath(filename).suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
            preview = image_preview(data)
            if len(preview) <= 160_000:
                items[0]["thumbnail"] = preview
    except HTTPException as error:
        return 3 if error.status_code == 503 else 2
    except Exception:
        return 2
    # Return only processed text and a re-encoded JPEG, never the input file.
    sys.stdout.write(json.dumps(items, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
