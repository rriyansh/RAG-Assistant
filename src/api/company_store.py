"""Single-node company storage with server-side membership and bounded corpora."""
from __future__ import annotations

import heapq
import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import HTTPException

SCHEMA = """
CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS company_members (
    company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    subject TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    PRIMARY KEY (company_id, subject)
);
CREATE INDEX IF NOT EXISTS company_member_subject ON company_members(subject);
CREATE TABLE IF NOT EXISTS company_documents (
    id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    title TEXT NOT NULL, size_bytes INTEGER NOT NULL, chunk_count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS company_document_tenant ON company_documents(company_id);
CREATE TABLE IF NOT EXISTS company_chunks (
    document_id TEXT NOT NULL REFERENCES company_documents(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, body TEXT NOT NULL,
    PRIMARY KEY (document_id, position)
);
"""
MAX_COMPANIES_PER_ACCOUNT = 10
MAX_MEMBERS = 50
MAX_DOCUMENTS = 64
MAX_CHUNKS_PER_COMPANY = 12_000


@contextmanager
def database(*, write: bool = False):
    directory = Path(os.getenv("RESO_COMPANY_DATA_DIR", "data/company"))
    path = directory / "companies.sqlite3"
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Create with restrictive permissions before SQLite ever opens the file.
    fd = os.open(path, os.O_CREAT | os.O_WRONLY, 0o600)
    os.close(fd)
    path.chmod(0o600)
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("PRAGMA secure_delete = ON")
        db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def _company_id(value: str) -> str:
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError) as exc:
        raise HTTPException(404, "Company not found") from exc


def _membership(db, company_id: str, subject: str, *, owner_only: bool = False) -> str:
    row = db.execute(
        "SELECT role FROM company_members WHERE company_id = ? AND subject = ?",
        (_company_id(company_id), subject),
    ).fetchone()
    # The same response for a missing company and a non-member prevents enumeration.
    if not row:
        raise HTTPException(404, "Company not found")
    if owner_only and row["role"] != "owner":
        raise HTTPException(403, "Only the company owner can make this change")
    return row["role"]


def require_company_membership(company_id: str, subject: str, *, owner_only: bool = False) -> str:
    with database() as db:
        return _membership(db, company_id, subject, owner_only=owner_only)


def list_companies(subject: str) -> list[dict]:
    with database() as db:
        return [dict(row) for row in db.execute(
            """SELECT c.id, c.name, m.role FROM companies c JOIN company_members m ON c.id = m.company_id
               WHERE m.subject = ? ORDER BY c.name, c.id""", (subject,)
        )]


def create_company(subject: str, name: str) -> dict:
    with database(write=True) as db:
        count = db.execute("SELECT count(*) FROM companies WHERE created_by = ?", (subject,)).fetchone()[0]
        if count >= MAX_COMPANIES_PER_ACCOUNT:
            raise HTTPException(409, "Company creation limit reached")
        cid = str(uuid4())
        db.execute("INSERT INTO companies VALUES (?, ?, ?)", (cid, name, subject))
        db.execute("INSERT INTO company_members VALUES (?, ?, 'owner')", (cid, subject))
        return {"id": cid, "name": name, "role": "owner"}


def remove_company(company_id: str, subject: str) -> None:
    cid = _company_id(company_id)
    with database(write=True) as db:
        _membership(db, cid, subject, owner_only=True)
        db.execute("DELETE FROM companies WHERE id = ?", (cid,))


def list_members(company_id: str, subject: str) -> list[dict]:
    cid = _company_id(company_id)
    with database() as db:
        _membership(db, cid, subject, owner_only=True)
        return [dict(row) for row in db.execute(
            "SELECT subject, role FROM company_members WHERE company_id = ? ORDER BY role DESC, subject",
            (cid,),
        )]


def add_member(company_id: str, owner: str, subject: str) -> dict:
    cid = _company_id(company_id)
    with database(write=True) as db:
        _membership(db, cid, owner, owner_only=True)
        existing = db.execute(
            "SELECT role FROM company_members WHERE company_id = ? AND subject = ?", (cid, subject)
        ).fetchone()
        if existing:
            return {"subject": subject, "role": existing["role"]}
        count = db.execute("SELECT count(*) FROM company_members WHERE company_id = ?", (cid,)).fetchone()[0]
        if count >= MAX_MEMBERS:
            raise HTTPException(409, "Company member limit reached")
        db.execute("INSERT INTO company_members VALUES (?, ?, 'member')", (cid, subject))
        return {"subject": subject, "role": "member"}


def remove_member(company_id: str, owner: str, subject: str) -> None:
    cid = _company_id(company_id)
    with database(write=True) as db:
        _membership(db, cid, owner, owner_only=True)
        if subject == owner:
            raise HTTPException(409, "Company owner cannot be removed")
        db.execute("DELETE FROM company_members WHERE company_id = ? AND subject = ? AND role = 'member'", (cid, subject))


def list_documents(company_id: str, subject: str) -> list[dict]:
    cid = _company_id(company_id)
    with database() as db:
        _membership(db, cid, subject)
        return [dict(row) for row in db.execute(
            "SELECT id, title, size_bytes, chunk_count FROM company_documents WHERE company_id = ? ORDER BY title, id",
            (cid,),
        )]


def add_document(company_id: str, subject: str, title: str, size_bytes: int, chunks: list[str]) -> dict:
    cid = _company_id(company_id)
    with database(write=True) as db:
        _membership(db, cid, subject, owner_only=True)
        count, used = db.execute(
            "SELECT count(*), coalesce(sum(chunk_count), 0) FROM company_documents WHERE company_id = ?", (cid,)
        ).fetchone()
        if count >= MAX_DOCUMENTS or used + len(chunks) > MAX_CHUNKS_PER_COMPANY:
            raise HTTPException(409, "Company document storage limit reached")
        did = str(uuid4())
        db.execute("INSERT INTO company_documents VALUES (?, ?, ?, ?, ?)", (did, cid, title, size_bytes, len(chunks)))
        db.executemany("INSERT INTO company_chunks VALUES (?, ?, ?)", ((did, i, text) for i, text in enumerate(chunks)))
        return {"id": did, "title": title, "size_bytes": size_bytes, "chunk_count": len(chunks)}


def remove_document(company_id: str, subject: str, document_id: str) -> None:
    cid = _company_id(company_id)
    with database(write=True) as db:
        _membership(db, cid, subject, owner_only=True)
        cursor = db.execute(
            "DELETE FROM company_documents WHERE company_id = ? AND id = ?", (cid, document_id)
        )
        if not cursor.rowcount:
            raise HTTPException(404, "Document not found")


_STOP_WORDS = set("a an and are as at be by can could did do does for from had has have how i in is it its me my of on or our should tell than that the their them they this to us was were what when where which who why will with would you your".split())


def retrieve(company_id: str, subject: str, question: str) -> list[dict]:
    cid = _company_id(company_id)
    # Use tenant-local keyword scoring only. No global corpus statistics or shared query cache.
    words = list(dict.fromkeys(
        w for w in re.findall(r"[^\W_]+", question.casefold()) if len(w) >= 2 and w not in _STOP_WORDS
    ))[:16]
    with database() as db:
        _membership(db, cid, subject)
        if not words:
            return []
        rows = db.execute(
            """SELECT d.id AS document_id, d.title, c.position, c.body AS text
               FROM company_documents d JOIN company_chunks c ON d.id = c.document_id
               WHERE d.company_id = ?""", (cid,)
        )
        def scored():
            for row in rows:
                body = row["text"].casefold()
                title = row["title"].casefold()
                score = sum((2 if w in title else 0) + min(body.count(w), 3) for w in words)
                if score:
                    yield score, row
        best = heapq.nsmallest(6, scored(), key=lambda item: (-item[0], item[1]["document_id"], item[1]["position"]))
        return [dict(row) for _, row in best]
