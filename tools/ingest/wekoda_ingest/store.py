"""knowledge.db: abertura, migrações (mesma tabela _migration do src/db/migrate.ts) e gravação."""
from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from .model import Segment, Source
from .safety import suspicious

REPO = Path(__file__).resolve().parents[3]
MIGRATIONS = REPO / "db" / "migrations" / "knowledge"


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def data_dir() -> Path:
    d = os.environ.get("WEKODA_DATA_DIR")
    if not d:
        raise SystemExit("Defina WEKODA_DATA_DIR (no PC do Paulo: D:\\WekodaData).")
    return Path(d)


def connect(path: Path | str | None = None, migrations: Path = MIGRATIONS) -> sqlite3.Connection:
    if path is None:
        p = data_dir()
        p.mkdir(parents=True, exist_ok=True)
        path = p / "knowledge.db"
    db = sqlite3.connect(str(path), isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    if str(path) != ":memory:":
        db.execute("PRAGMA journal_mode = WAL")
    migrate(db, migrations)
    return db


def migrate(db: sqlite3.Connection, migrations: Path = MIGRATIONS) -> list[str]:
    db.execute(
        "CREATE TABLE IF NOT EXISTS _migration (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))"
    )
    done = {r[0] for r in db.execute("SELECT name FROM _migration")}
    applied = []
    for f in sorted(migrations.glob("*.sql")):
        if f.name in done:
            continue
        db.execute("BEGIN")
        try:
            # executescript faria COMMIT implícito; executamos instrução por instrução.
            for stmt in _split_sql(f.read_text(encoding="utf-8")):
                db.execute(stmt)
            db.execute("INSERT INTO _migration(name) VALUES (?)", (f.name,))
            db.execute("COMMIT")
        except Exception as e:
            db.execute("ROLLBACK")
            raise RuntimeError(f"migração knowledge/{f.name} falhou: {e}") from e
        applied.append(f.name)
    return applied


def _split_sql(sql: str) -> list[str]:
    """Divide o script em instruções completas (respeita blocos BEGIN…END de gatilhos)."""
    out, buf = [], ""
    for line in sql.splitlines(keepends=True):
        if line.strip().startswith("--") and not buf.strip():
            continue
        buf += line
        if sqlite3.complete_statement(buf):
            if buf.strip():
                out.append(buf.strip())
            buf = ""
    if buf.strip():
        out.append(buf.strip())
    return out


def upsert_source(db: sqlite3.Connection, s: Source) -> None:
    s.validate()
    db.execute(
        """INSERT INTO source(id,url,title,author,platform,language,discipline,level,license,usage_mode,reliability,
                              duration_s,published_at,retrieved_at,rights_checked_at,notes)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET url=excluded.url, title=excluded.title, author=excluded.author,
             platform=excluded.platform, language=excluded.language, discipline=excluded.discipline, level=excluded.level,
             license=excluded.license, usage_mode=excluded.usage_mode, reliability=excluded.reliability,
             duration_s=COALESCE(excluded.duration_s, source.duration_s), published_at=COALESCE(excluded.published_at, source.published_at),
             retrieved_at=excluded.retrieved_at, rights_checked_at=excluded.rights_checked_at, notes=COALESCE(excluded.notes, source.notes)""",
        (s.id, s.url, s.title, s.author, s.platform, s.language, s.discipline, s.level, s.license, s.usage_mode,
         s.reliability, s.duration_s, s.published_at, now_iso(), s.rights_checked_at, s.notes),
    )


def replace_segments(db: sqlite3.Connection, source_id: str, segments: list[Segment], *, provenance_prefix: str | None = None) -> dict:
    """Grava os segmentos de uma passada. Reingerir a mesma proveniência substitui a anterior (idempotente)."""
    if not segments:
        # nada novo: não apaga a evidência que já existe
        raise ValueError("nenhum segmento produzido; a evidência anterior foi mantida")
    for s in segments:
        s.validate()
    if not db.execute("SELECT 1 FROM source WHERE id = ?", (source_id,)).fetchone():
        raise ValueError(f"fonte não registrada: {source_id}")
    flags = 0
    db.execute("BEGIN")
    try:
        provs = {provenance_prefix} if provenance_prefix else {s.provenance for s in segments}
        for p in provs:
            # os avisos de injeção dos segmentos substituídos saem junto (senão ficam órfãos no check)
            db.execute("DELETE FROM injection_flag WHERE segment_id IN (SELECT id FROM segment WHERE source_id = ? AND provenance = ?)", (source_id, p))
            db.execute("DELETE FROM segment WHERE source_id = ? AND provenance = ?", (source_id, p))
        for s in segments:
            cur = db.execute(
                "INSERT INTO segment(source_id, kind, start_s, end_s, page, text, provenance) VALUES (?,?,?,?,?,?,?)",
                (source_id, s.kind, s.start_s, s.end_s, s.page, s.text, s.provenance),
            )
            hit = suspicious(s.text)
            if hit:
                db.execute("INSERT INTO injection_flag(source_id, segment_id, excerpt) VALUES (?,?,?)", (source_id, cur.lastrowid, hit))
                flags += 1
        db.execute("COMMIT")
    except Exception:
        db.execute("ROLLBACK")
        raise
    return {"segments": len(segments), "injection_flags": flags}


def log_run(db: sqlite3.Connection, source_id: str, adapter: str, status: str, message: str, started: str, tool_version: str | None = None) -> None:
    db.execute(
        "INSERT INTO ingestion_run(source_id, adapter, tool_version, status, message, started_at, finished_at) VALUES (?,?,?,?,?,?,?)",
        (source_id, adapter, tool_version, status, message[:2000], started, now_iso()),
    )


def add_note(db: sqlite3.Connection, source_id: str, kind: str, text: str, author: str, concept_id: str | None = None, segment_id: int | None = None) -> int:
    cur = db.execute(
        "INSERT INTO curation_note(source_id, segment_id, concept_id, kind, text, author) VALUES (?,?,?,?,?,?)",
        (source_id, segment_id, concept_id, kind, text, author),
    )
    return cur.lastrowid


def _fts_query(query: str) -> str:
    """O tokenizador tira acentos (ä→a) mas não troca ß por ss: busca as duas grafias de cada palavra."""
    terms = []
    for w in query.split():
        if '"' in w or w.upper() in {"AND", "OR", "NOT"}:
            terms.append(w)
            continue
        alts = {w, w.replace("ß", "ss"), w.replace("ss", "ß")}
        terms.append("(" + " OR ".join(f'"{a}"' for a in sorted(alts)) + ")" if len(alts) > 1 else f'"{w}"')
    return " ".join(terms)


def search(db: sqlite3.Connection, query: str, limit: int = 20, source_id: str | None = None) -> list[dict]:
    # Só trechos fixos são concatenados; a consulta e o filtro vão como parâmetros.
    sql = """SELECT s.id, s.source_id, s.kind, s.start_s, s.end_s, s.page, snippet(segment_fts, 0, '[', ']', '…', 16) AS snip
             FROM segment_fts JOIN segment s ON s.id = segment_fts.rowid
             WHERE segment_fts MATCH ?""" + (" AND s.source_id = ?" if source_id else "") + " ORDER BY rank LIMIT ?"
    q = _fts_query(query)
    args = (q, source_id, limit) if source_id else (q, limit)
    return [dict(r) for r in db.execute(sql, args)]


def stats(db: sqlite3.Connection) -> dict:
    q = lambda sql: db.execute(sql).fetchone()[0]  # noqa: E731
    return {
        "sources": q("SELECT COUNT(*) FROM source"),
        "segments": q("SELECT COUNT(*) FROM segment"),
        "chars": q("SELECT COALESCE(SUM(LENGTH(text)),0) FROM segment"),
        "injection_flags": q("SELECT COUNT(*) FROM injection_flag"),
        "runs": {r[0]: r[1] for r in db.execute("SELECT status, COUNT(*) FROM ingestion_run GROUP BY status")},
        "by_source": [dict(r) for r in db.execute(
            "SELECT source_id, kind, provenance, COUNT(*) n FROM segment GROUP BY source_id, kind, provenance ORDER BY source_id")],
    }


def dumps(o) -> str:
    return json.dumps(o, ensure_ascii=False, indent=2)
