"""knowledge.db: abertura, migrações (mesma tabela _migration do src/db/migrate.ts) e gravação."""
from __future__ import annotations

import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from . import __version__
from .model import Segment, Source, is_user_source
from .safety import suspicious

# tool_version padrão das execuções: o próprio pipeline (adaptadores de texto, legenda, HTML, registro).
# Quem usa ferramenta externa (Poppler, Watch) grava a versão dela.
TOOL_VERSION = f"wekoda_ingest {__version__}"
REVIEW_STATUSES = ("unreviewed", "reviewed", "rejected")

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
                              duration_s,published_at,retrieved_at,rights_checked_at,notes,ingest,feed_transcript,asr_json)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET url=excluded.url, title=excluded.title, author=excluded.author,
             platform=excluded.platform, language=excluded.language, discipline=excluded.discipline, level=excluded.level,
             license=excluded.license, usage_mode=excluded.usage_mode, reliability=excluded.reliability,
             duration_s=COALESCE(excluded.duration_s, source.duration_s), published_at=COALESCE(excluded.published_at, source.published_at),
             retrieved_at=excluded.retrieved_at, rights_checked_at=excluded.rights_checked_at, notes=COALESCE(excluded.notes, source.notes),
             ingest=excluded.ingest, feed_transcript=excluded.feed_transcript, asr_json=excluded.asr_json""",
        (s.id, s.url, s.title, s.author, s.platform, s.language, s.discipline, s.level, s.license, s.usage_mode,
         s.reliability, s.duration_s, s.published_at, now_iso(), s.rights_checked_at, s.notes, s.ingest, s.feed_transcript,
         json.dumps(s.asr, ensure_ascii=False, sort_keys=True) if s.asr else None),
    )


def source_row(db: sqlite3.Connection, source_id: str) -> dict | None:
    r = db.execute("SELECT * FROM source WHERE id = ?", (source_id,)).fetchone()
    return dict(r) if r else None


def source_asr(src: dict | None) -> dict | None:
    """Bloco `asr` da ficha registrado no banco (source.asr_json), ou None."""
    raw = (src or {}).get("asr_json")
    return json.loads(raw) if raw else None


def attribution(src: dict) -> str:
    """Atribuição legível: "Título — Autor (URL)"."""
    who = f" — {src['author']}" if src.get("author") else ""
    return f"{src['title']}{who} ({src['url']})"


def require_ingest_allowed(db: sqlite3.Connection, source_id: str) -> dict:
    """Checagem única antes de gravar qualquer segmento (e antes de baixar ou transcrever).

    Exige fonte registrada, com direitos conferidos (rights_checked_at) e com ingestão permitida na ficha
    (`ingest = 'allowed'`). `usage_mode` (uso no conteúdo) não libera nada sozinho: uma fonte link-only só é
    ingerida se a ficha declarar `ingest: "allowed"` (caso documentado: áudio do feed oficial do Coffee Break
    German, transcrito localmente). Exceção: fonte do próprio Paulo — platform 'user' E id com prefixo paulo-/user-
    (`is_user_source`); 'user' sem o prefixo (ficha antiga no banco) passa pelas checagens normais."""
    src = source_row(db, source_id)
    if not src:
        raise PermissionError(f"fonte não registrada: {source_id} (rode register antes)")
    if is_user_source(src["platform"], src["id"]):
        return src
    if not src.get("rights_checked_at"):
        raise PermissionError(f"fonte {source_id} sem direitos conferidos (rightsCheckedAt): leia os termos antes de ingerir")
    if src.get("ingest") != "allowed":
        raise PermissionError(
            f"fonte {source_id} não permite ingestão no knowledge.db (ingest={src.get('ingest')}, usageMode={src['usage_mode']}): "
            "só referência/link. Para liberar, confira os termos e declare \"ingest\": \"allowed\" na ficha (e rode register)")
    return src


require_authorized = require_ingest_allowed  # nome antigo


def start_run(db: sqlite3.Connection, adapter: str, *, source_id: str | None = None, input_ref: str | None = None,
              content_sha256: str | None = None, tool_version: str | None = None, model: str | None = None,
              device: str | None = None, compute_type: str | None = None, stage: str | None = None,
              profile: str | None = None) -> int:
    """Abre uma execução ('running'), com cópia da licença e da atribuição da fonte neste momento.
    `tool_version` nunca fica nula: sem ferramenta externa, é a versão do próprio pipeline (TOOL_VERSION)."""
    src = source_row(db, source_id) if source_id else None
    cur = db.execute(
        """INSERT INTO ingestion_run(source_id, adapter, tool_version, status, stage, input_ref, content_sha256, license,
                                     attribution, model, device, compute_type, profile, started_at)
           VALUES (?,?,?,'running',?,?,?,?,?,?,?,?,?,?)""",
        (source_id if src else None, adapter, tool_version or TOOL_VERSION, stage, input_ref, content_sha256,
         src["license"] if src else None, attribution(src) if src else None, model, device, compute_type, profile, now_iso()))
    return cur.lastrowid


def update_run(db: sqlite3.Connection, run_id: int, **cols) -> None:
    allowed = {"stage", "content_sha256", "tool_version", "model", "device", "compute_type", "input_ref", "profile"}
    cols = {k: v for k, v in cols.items() if k in allowed}
    if cols:
        db.execute(f"UPDATE ingestion_run SET {', '.join(f'{k} = ?' for k in cols)} WHERE id = ?", (*cols.values(), run_id))


def finish_run(db: sqlite3.Connection, run_id: int, status: str, message: str = "", *, stage: str | None = None,
               meta: dict | None = None, finished: str | None = None) -> None:
    db.execute(
        """UPDATE ingestion_run SET status = ?, message = ?, stage = COALESCE(?, stage),
             meta_json = COALESCE(?, meta_json), finished_at = ? WHERE id = ?""",
        (status, message[:2000], stage, json.dumps(meta, ensure_ascii=False) if meta is not None else None,
         finished or now_iso(), run_id))


def log_run(db: sqlite3.Connection, source_id: str | None, adapter: str, status: str, message: str, started: str | None = None,
            tool_version: str | None = None, *, stage: str | None = None, input_ref: str | None = None, **kw) -> int:
    """Registra uma execução já terminada (atalho para start_run + finish_run)."""
    rid = start_run(db, adapter, source_id=source_id, input_ref=input_ref, tool_version=tool_version, stage=stage,
                    **{k: kw[k] for k in ("content_sha256", "model", "device", "compute_type", "profile") if k in kw})
    if started:
        db.execute("UPDATE ingestion_run SET started_at = ? WHERE id = ?", (started, rid))
    finish_run(db, rid, status, message, meta=kw.get("meta"), finished=kw.get("finished"))
    return rid


def replace_segments(db: sqlite3.Connection, source_id: str, segments: list[Segment], *, provenance_prefix: str | None = None,
                     run_id: int | None = None) -> dict:
    """Grava os segmentos de uma passada. Reingerir a mesma proveniência substitui a anterior (idempotente).
    `run_id` liga cada segmento à execução (e por ela à licença, atribuição e configuração usadas)."""
    if not segments:
        # nada novo: não apaga a evidência que já existe
        raise ValueError("nenhum segmento produzido; a evidência anterior foi mantida")
    for s in segments:
        s.validate()
    if not db.execute("SELECT 1 FROM source WHERE id = ?", (source_id,)).fetchone():
        raise ValueError(f"fonte não registrada: {source_id}")
    require_ingest_allowed(db, source_id)  # salvaguarda: nenhum caminho grava segmento sem a checagem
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
                "INSERT INTO segment(source_id, kind, start_s, end_s, page, text, provenance, run_id, meta_json) VALUES (?,?,?,?,?,?,?,?,?)",
                (source_id, s.kind, s.start_s, s.end_s, s.page, s.text, s.provenance, run_id,
                 json.dumps(s.meta, ensure_ascii=False) if s.meta else None),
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


def record_pages(db: sqlite3.Connection, source_id: str, provenance: str, pages: list[dict]) -> None:
    """Estado de cada página do PDF (text / needs_ocr / blank). Substitui o registro anterior da mesma proveniência."""
    db.execute("BEGIN")
    try:
        db.execute("DELETE FROM document_page WHERE source_id = ? AND provenance = ?", (source_id, provenance))
        db.executemany(
            "INSERT INTO document_page(source_id, provenance, page, label, status, chars, extractor) VALUES (?,?,?,?,?,?,?)",
            [(source_id, provenance, p["page"], p.get("label"), p["status"], p["chars"], p["extractor"]) for p in pages])
        db.execute("COMMIT")
    except Exception:
        db.execute("ROLLBACK")
        raise


def pages_needing_ocr(db: sqlite3.Connection, source_id: str | None = None) -> list[dict]:
    sql = "SELECT source_id, provenance, page, label, chars FROM document_page WHERE status = 'needs_ocr'"
    args: tuple = ()
    if source_id:
        sql += " AND source_id = ?"
        args = (source_id,)
    return [dict(r) for r in db.execute(sql + " ORDER BY source_id, page", args)]


def has_segments(db: sqlite3.Connection, source_id: str, provenance: str, run_id: int | None = None) -> int:
    """Segmentos daquela (fonte, proveniência). Com `run_id`, só os gravados por aquela execução: assim um registro
    de item/transcrição só conta se os segmentos ainda são os que ele gravou (não os de outro arquivo)."""
    if run_id is None:
        return db.execute("SELECT COUNT(*) FROM segment WHERE source_id = ? AND provenance = ?", (source_id, provenance)).fetchone()[0]
    return db.execute("SELECT COUNT(*) FROM segment WHERE source_id = ? AND provenance = ? AND run_id = ?",
                      (source_id, provenance, run_id)).fetchone()[0]


# ------------------------------------------------------------------ duplicidade e cache ------------------------------

def find_item(db: sqlite3.Connection, item_key: str, variants: list[str]) -> dict | None:
    """Item já ingerido (mesma chave de conteúdo e uma das variantes) cujos segmentos ainda estão no banco e foram
    gravados pela execução que registrou o item (segment.run_id = ingested_item.run_id)."""
    for v in variants:
        r = db.execute("SELECT * FROM ingested_item WHERE item_key = ? AND variant = ?", (item_key, v)).fetchone()
        if r and has_segments(db, r["source_id"], r["provenance"], r["run_id"]):
            return dict(r)
    return None


def record_item(db: sqlite3.Connection, *, item_key: str, variant: str, source_id: str, provenance: str, adapter: str,
                input_ref: str | None = None, run_id: int | None = None) -> None:
    db.execute(
        """INSERT INTO ingested_item(item_key, variant, source_id, provenance, adapter, input_ref, run_id) VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(item_key, variant) DO UPDATE SET source_id=excluded.source_id, provenance=excluded.provenance,
             adapter=excluded.adapter, input_ref=excluded.input_ref, run_id=excluded.run_id, created_at=excluded.created_at""",
        (item_key, variant, source_id, provenance, adapter, input_ref, run_id))


# Chave de cache = configuração EFETIVA (o perfil é só metadado): o mesmo large-v3/de/cpu/int8 serve para o perfil
# `de`, para `--model large-v3 --lang de` (manual) e para uma transcrição legada (antes da 0004).
TRANSCRIPTION_KEY = ("media_sha256", "model", "language", "clip_start", "clip_end", "device", "compute_type", "chunk_s",
                     "batch_size")
# Versão da Watch (ex.: '0.3.2') também entra, mas como curinga: '' = desconhecida e casa com qualquer versão
# (registro legado, ou WEKODA_WATCH_CMD sem a pasta do plugin). Versões conhecidas e diferentes não casam.
_INT_KEYS = ("chunk_s", "batch_size")


def _key_args(key: dict) -> tuple:
    return tuple((key.get(k) or (0 if k in _INT_KEYS else "")) for k in TRANSCRIPTION_KEY)


# Comparação da chave: NULL (registro antigo) conta como '' (ou 0 nos inteiros), como em _key_args.
_KEY_WHERE = " AND ".join(f"COALESCE({k}, {'0' if k in _INT_KEYS else repr('')}) = ?" for k in TRANSCRIPTION_KEY)
_VERSION_WHERE = "(COALESCE(watch_version, '') = '' OR ? = '' OR watch_version = ?)"


def find_transcription(db: sqlite3.Connection, key: dict) -> list[dict]:
    """Transcrições já gravadas com a mesma configuração efetiva (arquivo, modelo, idioma forçado ou 'auto', trecho,
    device, compute type, trechos, batch size e versão da Watch quando conhecida dos dois lados) cujos segmentos
    (gravados por aquela execução) ainda estão no banco. O perfil não entra."""
    v = key.get("watch_version") or ""
    rows = db.execute(f"SELECT * FROM transcription WHERE {_KEY_WHERE} AND {_VERSION_WHERE} ORDER BY id DESC",
                      (*_key_args(key), v, v)).fetchall()
    return [dict(r) for r in rows if has_segments(db, r["source_id"], r["provenance"], r["run_id"])]


def _archive_reviews(db: sqlite3.Connection, rows: list, replaced_by_run: int | None) -> list[dict]:
    """Revisões humanas de transcrições que vão ser substituídas: ficam registradas em ingestion_run ('asr-review',
    etapa 'archive') com quem, quando e a nota, em vez de sumir com o registro."""
    out = []
    for r in rows:
        if r["review_status"] == "unreviewed":
            continue
        info = {k: r[k] for k in ("id", "provenance", "model", "profile", "review_status", "reviewed_by", "reviewed_at", "review_note")}
        log_run(db, r["source_id"], "asr-review", "ok",
                f"revisão anterior arquivada: transcrição {r['id']} ({r['review_status']} por {r['reviewed_by']} em {r['reviewed_at']}) "
                f"substituída pela execução {replaced_by_run}; a nova começa unreviewed",
                stage="archive", input_ref=r["provenance"], model=r["model"], profile=r["profile"],
                meta={"archived_review": info, "replaced_by_run": replaced_by_run})
        out.append(info)
    return out


def record_transcription(db: sqlite3.Connection, *, source_id: str, provenance: str, key: dict, engine: str, segments: int,
                         run_id: int | None = None, media_bytes: int | None = None, wall_s: float | None = None,
                         audio_duration_s: float | None = None, language_requested: str | None = None,
                         language_detected: str | None = None, model_version: str | None = None,
                         tool_version: str | None = None, config: dict | None = None, quality: dict | None = None,
                         profile: str | None = None) -> tuple[int, list[dict]]:
    """Registra a transcrição gerada: sempre kind='asr' e review_status='unreviewed' (revisão só por ação humana,
    `review_transcription`). Outra transcrição com a mesma (fonte, proveniência) teve os segmentos substituídos
    agora, então seu registro de cache sai; o mesmo para outra com a mesma chave na mesma fonte. Se alguma delas
    tinha revisão humana, a revisão é arquivada em ingestion_run (na mesma transação) e devolvida para o aviso.
    Devolve (id, revisões arquivadas)."""
    k = dict(zip(TRANSCRIPTION_KEY, _key_args(key)))
    v = key.get("watch_version") or ""
    rtf = round(wall_s / audio_duration_s, 3) if wall_s is not None and audio_duration_s else None
    dumps_ = lambda o: json.dumps(o, ensure_ascii=False, sort_keys=True) if o else None  # noqa: E731
    db.execute("BEGIN")
    try:
        old = db.execute(f"""SELECT * FROM transcription WHERE source_id = ? AND (provenance = ?
                                OR ({_KEY_WHERE} AND COALESCE(watch_version, '') = ?))""",
                         (source_id, provenance, *k.values(), v)).fetchall()
        archived = _archive_reviews(db, old, run_id)
        db.executemany("DELETE FROM transcription WHERE id = ?", [(r["id"],) for r in old])
        cur = db.execute(
            """INSERT INTO transcription(source_id, provenance, run_id, media_sha256, media_bytes, model, language, clip_start,
                                         clip_end, profile, device, compute_type, chunk_s, batch_size, watch_version, engine,
                                         kind, segments, wall_s, audio_duration_s, rtf, language_requested, language_detected,
                                         model_version, tool_version, config_json, quality_json, review_status)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'asr',?,?,?,?,?,?,?,?,?,?,'unreviewed')""",
            (source_id, provenance, run_id, k["media_sha256"], media_bytes, k["model"], k["language"], k["clip_start"],
             k["clip_end"], profile or "manual", k["device"] or None, k["compute_type"] or None, k["chunk_s"], k["batch_size"],
             v, engine, segments, wall_s, audio_duration_s, rtf, language_requested, language_detected, model_version,
             tool_version, dumps_(config), dumps_(quality)))
        db.execute("COMMIT")
    except Exception:
        db.execute("ROLLBACK")
        raise
    return cur.lastrowid, archived


def review_transcription(db: sqlite3.Connection, transcription_id: int, status: str, reviewer: str,
                         note: str | None = None) -> dict:
    """Muda o status de revisão de uma transcrição ASR (comando `asr-review`, com o nome de quem conferiu com o áudio).
    "reviewed" não muda kind: continua 'asr'. A mudança e o registro em ingestion_run vão na mesma transação.

    Recusar nomes que parecem de agente é POLÍTICA, não garantia: o código não tem como provar que foi uma pessoa.
    A regra (CLAUDE.md, regra 7) é que agentes não rodam este comando; o nome e a hora ficam registrados."""
    if status not in REVIEW_STATUSES:
        raise ValueError(f"status de revisão inválido: {status!r} ({', '.join(REVIEW_STATUSES)})")
    who = (reviewer or "").strip()
    if not who:
        raise ValueError("informe quem revisou (--reviewer)")
    if re.search(r"agent|claude|assistant|\bbot\b|\bia\b|\bai\b", who.lower()):
        raise PermissionError(f"revisão de ASR é ação humana: {who!r} parece um agente. Quem confere com o áudio é o Paulo")
    row = db.execute("SELECT * FROM transcription WHERE id = ?", (transcription_id,)).fetchone()
    if not row:
        raise ValueError(f"transcrição {transcription_id} não existe")
    previous = {k: row[k] for k in ("review_status", "reviewed_by", "reviewed_at", "review_note")}
    db.execute("BEGIN")
    try:
        if status == "unreviewed":
            db.execute("UPDATE transcription SET review_status='unreviewed', reviewed_by=NULL, reviewed_at=NULL, review_note=? WHERE id = ?",
                       (note, transcription_id))
        else:
            db.execute("UPDATE transcription SET review_status=?, reviewed_by=?, reviewed_at=?, review_note=? WHERE id = ?",
                       (status, who, now_iso(), note, transcription_id))
        log_run(db, row["source_id"], "asr-review", "ok", f"transcrição {transcription_id}: {row['review_status']} → {status} por {who}",
                stage="review", input_ref=row["provenance"], model=row["model"], profile=row["profile"],
                meta={"transcription_id": transcription_id, "from": row["review_status"], "to": status, "reviewer": who,
                      "note": note, "previous": previous})
        db.execute("COMMIT")
    except Exception:
        db.execute("ROLLBACK")
        raise
    return dict(db.execute("SELECT * FROM transcription WHERE id = ?", (transcription_id,)).fetchone())


def load_segments(db: sqlite3.Connection, source_id: str, provenance: str) -> list[Segment]:
    return [Segment(kind=r["kind"], text=r["text"], provenance=r["provenance"], start_s=r["start_s"], end_s=r["end_s"], page=r["page"],
                    meta=json.loads(r["meta_json"]) if r["meta_json"] else None)
            for r in db.execute("SELECT * FROM segment WHERE source_id = ? AND provenance = ? ORDER BY start_s, page, id",
                                (source_id, provenance))]


def segment_trace(db: sqlite3.Connection, segment_id: int) -> dict | None:
    """Rastreabilidade de um segmento: fonte, licença/atribuição atuais e as da execução que o gravou."""
    r = db.execute(
        """SELECT s.id, s.source_id, s.kind, s.provenance, s.start_s, s.end_s, s.page, s.meta_json AS segment_meta,
                  src.url, src.title, src.author, src.license, src.usage_mode, src.rights_checked_at,
                  r.id AS run_id, r.adapter, r.input_ref, r.content_sha256, r.license AS run_license, r.attribution AS run_attribution,
                  r.model, r.device, r.compute_type, r.profile, r.tool_version, r.started_at, r.meta_json AS run_meta,
                  t.id AS transcription_id, t.review_status, t.reviewed_by, t.reviewed_at, t.model_version,
                  t.language AS transcription_language, t.language_detected, t.rtf
           FROM segment s JOIN source src ON src.id = s.source_id LEFT JOIN ingestion_run r ON r.id = s.run_id
           LEFT JOIN transcription t ON t.source_id = s.source_id AND t.provenance = s.provenance AND t.run_id = s.run_id
           WHERE s.id = ?""", (segment_id,)).fetchone()
    if not r:
        return None
    d = dict(r)
    for k in ("run_meta", "segment_meta"):
        if d.get(k):
            d[k] = json.loads(d[k])
    return d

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
        "transcriptions": q("SELECT COUNT(*) FROM transcription"),
        "transcriptions_by_review": {r[0]: r[1] for r in db.execute(
            "SELECT review_status, COUNT(*) FROM transcription GROUP BY review_status")},
        "pdf_pages_needing_ocr": q("SELECT COUNT(*) FROM document_page WHERE status = 'needs_ocr'"),
        "runs": {r[0]: r[1] for r in db.execute("SELECT status, COUNT(*) FROM ingestion_run GROUP BY status")},
        "by_source": [dict(r) for r in db.execute(
            "SELECT source_id, kind, provenance, COUNT(*) n FROM segment GROUP BY source_id, kind, provenance ORDER BY source_id")],
    }


def dumps(o) -> str:
    return json.dumps(o, ensure_ascii=False, indent=2)
