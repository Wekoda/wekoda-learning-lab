"""validate-knowledge: confere fontes, direitos, evidência e referências das lições.

Erros bloqueiam (saída 1); avisos não. Sem banco (`--no-db`), só confere o que está no Git.
"""
from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
from pathlib import Path

from .model import Source, ValidationError

PUBLISHED = {"in_review", "validated"}


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.casefold())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^\w]+", " ", s).strip()


def _lessons(content: Path):
    for f in sorted(content.rglob("*.json")):
        if "sources" in f.parts or f.name == "track.json":
            continue
        yield f, json.loads(f.read_text(encoding="utf-8"))


def check(db: sqlite3.Connection | None, content: Path) -> dict:
    errors: list[str] = []
    warnings: list[str] = []
    sources: dict[str, Source] = {}
    for f in sorted((content / "sources").glob("*.json")):
        try:
            s = Source.from_content_json(json.loads(f.read_text(encoding="utf-8")))
            if f.stem != s.id:
                errors.append(f"{f.name}: nome do arquivo difere do id {s.id}")
            sources[s.id] = s
        except (ValidationError, KeyError) as e:
            errors.append(f"{f.name}: {e}")

    db_sources = {}
    if db is not None:
        db_sources = {r["id"]: dict(r) for r in db.execute("SELECT * FROM source")}
        for sid in sources:
            if sid not in db_sources:
                warnings.append(f"fonte {sid} não está no knowledge.db (rode register-all)")

    lessons = 0
    for f, l in _lessons(content):
        lessons += 1
        lid, status = l.get("id", f.stem), l.get("status")
        refs = list(l.get("sourceRefs", [])) + [c["sourceRef"] for c in l.get("cards", []) if c.get("sourceRef")]
        for r in refs:
            s = sources.get(r["sourceId"])
            if not s:
                errors.append(f"{lid}: fonte inexistente {r['sourceId']}")
                continue
            if status in PUBLISHED and not s.rights_checked_at:
                errors.append(f"{lid} ({status}): fonte {s.id} sem direitos conferidos (rightsCheckedAt)")
            if status == "validated" and s.validation != "validated":
                errors.append(f"{lid} (validated): fonte {s.id} ainda está {s.validation}")
            if r.get("quote"):
                if s.usage_mode == "link-only":
                    errors.append(f"{lid}: citação literal de {s.id}, que é link-only")
                if len(re.findall(r"[.!?](\s|$)", r["quote"])) > 2:
                    errors.append(f"{lid}: citação de {s.id} com mais de 2 frases")
            if db is not None and r["sourceId"] in db_sources:
                _check_ref(db, lid, r, db_sources[r["sourceId"]], errors, warnings)

    flags, failed = [], []
    if db is not None:
        flags = [dict(r) for r in db.execute("SELECT source_id, excerpt FROM injection_flag ORDER BY id")]
        failed = [dict(r) for r in db.execute("SELECT source_id, adapter, message, started_at FROM ingestion_run WHERE status='failed' ORDER BY id DESC LIMIT 20")]
        for r in db.execute("SELECT id, source_id FROM segment WHERE length(trim(text)) = 0 OR (end_s IS NOT NULL AND start_s IS NOT NULL AND end_s < start_s)"):
            errors.append(f"segmento {r['id']} de {r['source_id']} vazio ou com tempo invertido")
        for f_ in flags:
            warnings.append(f"injection_flag em {f_['source_id']}: {f_['excerpt'][:80]}")
    return {"sources": len(sources), "lessons": lessons, "errors": errors, "warnings": warnings,
            "injection_flags": len(flags), "failed_runs": failed}


def _check_ref(db, lid, r, src, errors, warnings):
    sid = r["sourceId"]
    has_segments = db.execute("SELECT COUNT(*) FROM segment WHERE source_id = ?", (sid,)).fetchone()[0]
    if r.get("startS") is not None:
        if src.get("duration_s") and r["startS"] > src["duration_s"]:
            errors.append(f"{lid}: tempo {r['startS']}s além da duração de {sid} ({src['duration_s']}s)")
        if has_segments:
            end = r.get("endS", r["startS"])
            hit = db.execute(
                "SELECT 1 FROM segment WHERE source_id = ? AND start_s IS NOT NULL AND start_s <= ? AND COALESCE(end_s, start_s) >= ? LIMIT 1",
                (sid, end, r["startS"])).fetchone()
            if not hit:
                errors.append(f"{lid}: nenhum segmento de {sid} cobre {r['startS']}s")
    if r.get("page") is not None and has_segments:
        if not db.execute("SELECT 1 FROM segment WHERE source_id = ? AND page = ? LIMIT 1", (sid, r["page"])).fetchone():
            warnings.append(f"{lid}: página {r['page']} de {sid} sem segmento no banco")
    if r.get("quote") and has_segments:
        q = _norm(r["quote"])
        texts = (_norm(t[0]) for t in db.execute("SELECT text FROM segment WHERE source_id = ?", (sid,)))
        if not any(q in t for t in texts):
            # a citação pode atravessar dois segmentos: tenta a concatenação
            joined = " ".join(_norm(t[0]) for t in db.execute("SELECT text FROM segment WHERE source_id = ? ORDER BY start_s, page, id", (sid,)))
            if q not in joined:
                errors.append(f"{lid}: citação não encontrada na evidência de {sid}: {r['quote'][:60]}…")
    if not has_segments:
        warnings.append(f"{lid}: {sid} ainda sem evidência no knowledge.db")
