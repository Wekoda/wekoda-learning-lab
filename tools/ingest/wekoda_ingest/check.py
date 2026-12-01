"""validate-knowledge: confere fontes, direitos, evidência e referências das lições.

Erros bloqueiam (saída 1); avisos não. Sem banco (`--no-db`), só confere o que está no Git.
"""
from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
from pathlib import Path

from .model import Source, ValidationError, is_user_source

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
            warnings.extend(s.warnings())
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

    flags, failed, running = [], [], []
    if db is not None:
        flags = [dict(r) for r in db.execute("SELECT source_id, excerpt FROM injection_flag ORDER BY id")]
        failed = [dict(r) for r in db.execute("SELECT source_id, adapter, message, started_at FROM ingestion_run WHERE status='failed' ORDER BY id DESC LIMIT 20")]
        # execução que nunca terminou (processo morto, Ctrl+C fora do tratamento): a evidência pode estar incompleta
        running = [dict(r) for r in db.execute(
            "SELECT id, source_id, adapter, stage, input_ref, started_at FROM ingestion_run WHERE status='running' ORDER BY id")]
        for r in running:
            warnings.append(f"execução {r['id']} ({r['adapter']}, {r['source_id'] or 'sem fonte'}, {r['input_ref'] or '-'}) ficou em "
                            f"'running' desde {r['started_at']} na etapa {r['stage'] or '?'}: foi interrompida? confira e rode de novo")
        # fonte que não permite ingestão (ficha: ingest ausente/forbidden) não pode ter evidência gravada
        for r in db.execute("SELECT source_id, COUNT(*) n FROM segment GROUP BY source_id"):
            sid = r["source_id"]
            s = sources.get(sid)
            platform = s.platform if s else (db_sources.get(sid) or {}).get("platform")
            ingest = s.ingest if s else (db_sources.get(sid) or {}).get("ingest")
            if not is_user_source(platform, sid) and ingest != "allowed":
                errors.append(f"fonte {sid} não permite ingestão (ingest={ingest or 'forbidden'}) mas tem {r['n']} segmento(s) no knowledge.db: apague-os")
        for r in db.execute("SELECT id, source_id FROM segment WHERE length(trim(text)) = 0 OR (end_s IS NOT NULL AND start_s IS NOT NULL AND end_s < start_s)"):
            errors.append(f"segmento {r['id']} de {r['source_id']} vazio ou com tempo invertido")
        for f_ in flags:
            warnings.append(f"injection_flag em {f_['source_id']}: {f_['excerpt'][:80]}")
    return {"sources": len(sources), "lessons": lessons, "errors": errors, "warnings": warnings,
            "injection_flags": len(flags), "failed_runs": failed, "running_runs": running}


def _check_ref(db, lid, r, src, errors, warnings):
    sid = r["sourceId"]
    has_segments = db.execute("SELECT COUNT(*) FROM segment WHERE source_id = ?", (sid,)).fetchone()[0]
    loc_sql, loc_args = "", ()
    if r.get("startS") is not None:
        end = r.get("endS", r["startS"])
        if src.get("duration_s") and max(r["startS"], end) > src["duration_s"]:
            errors.append(f"{lid}: tempo {r['startS']}–{end}s além da duração de {sid} ({src['duration_s']}s)")
        loc_sql, loc_args = " AND start_s IS NOT NULL AND start_s <= ? AND COALESCE(end_s, start_s) >= ?", (end, r["startS"])
        if has_segments:
            covered = _coverage(db, sid, r["startS"], end)
            if covered is None:
                errors.append(f"{lid}: nenhum segmento de {sid} cobre {r['startS']}s")
            elif covered < end:
                errors.append(f"{lid}: a evidência de {sid} cobre só até {covered:.0f}s do trecho {r['startS']}–{end}s")
    if r.get("page") is not None and has_segments:
        loc_sql, loc_args = " AND page = ?", (r["page"],)
        if not db.execute("SELECT 1 FROM segment WHERE source_id = ? AND page = ? LIMIT 1", (sid, r["page"])).fetchone():
            warnings.append(f"{lid}: página {r['page']} de {sid} sem segmento no banco")
    if r.get("quote") and has_segments:
        # a citação precisa estar no trecho citado (tempo/página), não em qualquer lugar da fonte
        q = _norm(r["quote"])
        rows = [t[0] for t in db.execute(f"SELECT text FROM segment WHERE source_id = ?{loc_sql} ORDER BY start_s, page, id", (sid, *loc_args))]
        if not any(q in _norm(t) for t in rows) and q not in " ".join(_norm(t) for t in rows):
            where = " no trecho citado" if loc_sql else ""
            errors.append(f"{lid}: citação não encontrada{where} na evidência de {sid}: {r['quote'][:60]}…")
    if not has_segments:
        warnings.append(f"{lid}: {sid} ainda sem evidência no knowledge.db")


def _coverage(db, sid, start, end):
    """Até onde a evidência cobre [start, end] sem buracos (> 2 s). None se nada cobre o início."""
    segs = db.execute(
        "SELECT start_s, COALESCE(end_s, start_s) e FROM segment WHERE source_id = ? AND start_s IS NOT NULL AND COALESCE(end_s, start_s) >= ? AND start_s <= ? ORDER BY start_s",
        (sid, start, end)).fetchall()
    reach = None
    for s_, e in segs:
        if reach is None:
            if s_ > start + 2:
                return None
            reach = e
        elif s_ <= reach + 2:
            reach = max(reach, e)
        else:
            break
    return reach
