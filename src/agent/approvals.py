"""A short-lived, single-use grant for one exact local agent action."""
from __future__ import annotations

import hashlib
import json
import secrets
import threading
import time
from collections import OrderedDict
from typing import Any

from src.utils.workspace import api_mode, session_id

TTL_SECONDS = 300
MAX_GRANTS = 4096
_lock = threading.Lock()
_grants: OrderedDict[str, tuple[float, str]] = OrderedDict()


def action_signature(question: str, assistant: str, server: str, tool: str, args: dict[str, Any]) -> str | None:
    workspace = session_id.get()
    if not workspace:
        # Non-request callers without a workspace must never receive usable approvals.
        return None
    data = json.dumps([workspace, api_mode.get(), question, assistant, server, tool, args],
                      sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def resolve(actions: list[str | None], submitted: set[str]) -> list[tuple[int, str | None]]:
    """Return unapproved positions/new grants, or atomically consume the entire approved batch."""
    if not actions:
        return []
    now = time.monotonic()
    with _lock:
        while _grants and next(iter(_grants.values()))[0] <= now:
            _grants.popitem(last=False)
        unused = set(submitted)
        chosen = []
        missing = []
        for i, action in enumerate(actions):
            token = next((value for value in unused if action is not None and _grants.get(value, (0, None))[1] == action), None)
            if token is None:
                missing.append((i, action))
            else:
                unused.remove(token)
                chosen.append(token)
        if not missing:
            for token in chosen:
                del _grants[token]
            return []
        pending = []
        for i, action in missing:
            token = None
            if action is not None:
                if len(_grants) >= MAX_GRANTS:
                    _grants.popitem(last=False)
                token = "reso_approval_" + secrets.token_urlsafe(32)
                _grants[token] = (now + TTL_SECONDS, action)
            pending.append((i, token))
        return pending
