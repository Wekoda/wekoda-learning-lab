"""CLI de ingestão: `uv run python -m wekoda_ingest <comando>` (rodar em tools/ingest, com WEKODA_DATA_DIR definido).

Fluxo (docs/INGESTION.md): registrar fonte → evidência (legenda, documento, Watch) → knowledge.db → check.
"""
from __future__ import annotations

import argparse
import hashlib
import re
import json
import sys
from pathlib import Path

from . import store
from .adapters import document, podcast_rss, subtitle, watch, youtube
from .check import check
from .model import Source

CONTENT = store.REPO / "content"


def _kebab(v: str) -> str:
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", v):
        raise argparse.ArgumentTypeError("id da fonte em kebab-case (ex.: coffee-break-german)")
    return v


def _db(a):
    return store.connect(a.db) if getattr(a, "db", None) else store.connect()


def _ingest(db, source_id: str, adapter: str, segs, provenance: str, tool_version: str | None = None) -> dict:
    started = store.now_iso()
    try:
        r = store.replace_segments(db, source_id, segs, provenance_prefix=provenance)
        store.log_run(db, source_id, adapter, "ok", json.dumps(r), started, tool_version)
        return r
    except Exception as e:
        store.log_run(db, source_id, adapter, "failed", str(e), started, tool_version)
        raise


def cmd_register(a):
    data = json.loads(Path(a.file).read_text(encoding="utf-8"))
    s = Source.from_content_json(data)
    s.notes = a.notes
    db = _db(a)
    store.upsert_source(db, s)
    print(f"fonte registrada: {s.id} ({s.license}, {s.usage_mode})")


def cmd_register_all(a):
    db = _db(a)
    n = 0
    for f in sorted((CONTENT / "sources").glob("*.json")):
        store.upsert_source(db, Source.from_content_json(json.loads(f.read_text(encoding="utf-8"))))
        n += 1
    print(f"{n} fontes de content/sources registradas")


def cmd_subtitle(a):
    segs = subtitle.segments_from_file(Path(a.file), a.provenance, kind=a.kind)
    print(store.dumps(_ingest(_db(a), a.source, "subtitle", segs, a.provenance)))


def cmd_html(a):
    segs = document.html_segments(Path(a.file).read_text(encoding="utf-8", errors="replace"), a.provenance)
    print(store.dumps(_ingest(_db(a), a.source, "document-html", segs, a.provenance)))


def cmd_pdf(a):
    segs = document.pdf_segments(Path(a.file), a.provenance, a.first, a.last)
    print(store.dumps(_ingest(_db(a), a.source, "document-pdf", segs, a.provenance)))


def cmd_text(a):
    segs = document.text_segments(Path(a.file).read_text(encoding="utf-8"), a.provenance)
    print(store.dumps(_ingest(_db(a), a.source, "user_text", segs, a.provenance)))


def cmd_rss_list(a):
    meta, eps = podcast_rss.parse_feed(podcast_rss.fetch(a.feed))
    print(store.dumps({"feed": meta, "episodes": [e.__dict__ for e in eps[: a.limit]]}))


def _watch_and_ingest(db, target: str, a, provenance: str, adapter: str) -> dict:
    run_dir, out = watch.run(target, lang=a.lang, detail=a.detail, start=a.start, end=a.end,
                             timestamps=a.timestamps, resolution=a.resolution)
    try:
        segs = watch.parse_output(run_dir, out, provenance)
        r = _ingest(db, a.source, adapter, segs, provenance, tool_version="watch")
    finally:
        if not a.keep:
            r_freed = watch.cleanup(run_dir)
            print(f"pasta da execução apagada ({r_freed / 1e6:.1f} MB)", file=sys.stderr)
    return r


def cmd_rss_episode(a):
    db = _db(a)
    meta, eps = podcast_rss.parse_feed(podcast_rss.fetch(a.feed))
    ep = eps[a.index] if a.guid is None else next(e for e in eps if e.guid == a.guid)
    print(f"episódio: {ep.title} ({ep.published_at})", file=sys.stderr)
    # cada episódio tem a própria proveniência: reingerir um não apaga a evidência dos outros
    ep_key = hashlib.sha1((ep.guid or ep.media_url or ep.title).encode("utf-8")).hexdigest()[:12]
    if ep.transcript_url and (ep.transcript_type or "").endswith(("vtt", "srt", "subrip")):
        text = podcast_rss.fetch(ep.transcript_url, 5_000_000).decode("utf-8", errors="replace")
        prov = f"podcast-transcript:{a.lang}:ep-{ep_key}"
        print(store.dumps(_ingest(db, a.source, "podcast_rss", subtitle.segments_from_text(text, prov), prov)))
        return
    if not ep.media_url:
        raise SystemExit("episódio sem arquivo de mídia no feed")
    tmp = watch.new_run_dir(f"rss-{a.source}")
    try:
        path = podcast_rss.download(ep.media_url, tmp, "episodio")
        print(store.dumps(_watch_and_ingest(db, str(path), a, f"watch-local:whisperx:{a.lang}:ep-{ep_key}", "podcast_rss+watch")))
    finally:
        if not a.keep:
            watch.cleanup(tmp)


def cmd_watch(a):
    # a Watch local transcreve com WhisperX: a evidência é ASR, não legenda
    prov = a.provenance or f"watch-local:whisperx:{a.lang}:{Path(a.target).stem[:40]}"
    print(store.dumps(_watch_and_ingest(_db(a), a.target, a, prov, "watch")))


def cmd_youtube_meta(a):
    print(store.dumps({"canonical": youtube.canonical(a.url), **youtube.oembed(a.url)}))


def cmd_note(a):
    nid = store.add_note(_db(a), a.source, a.kind, a.text, a.author, a.concept)
    print(f"nota {nid} gravada")


def cmd_search(a):
    for r in store.search(_db(a), a.query, a.limit, a.source):
        where = f"{r['start_s']:.0f}s" if r["start_s"] is not None else (f"p.{r['page']}" if r["page"] else "")
        print(f"[{r['source_id']} {where}] {r['snip']}")


def cmd_stats(a):
    print(store.dumps(store.stats(_db(a))))


def cmd_check(a):
    rep = check(_db(a) if not a.no_db else None, CONTENT)
    print(store.dumps(rep))
    sys.exit(1 if rep["errors"] else 0)


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="python -m wekoda_ingest", description=__doc__)
    p.add_argument("--db", help="caminho do knowledge.db (padrão: $WEKODA_DATA_DIR/knowledge.db)")
    sub = p.add_subparsers(dest="cmd", required=True)

    def src(sp, prov_default=None):
        sp.add_argument("--source", required=True, type=_kebab, help="id da fonte já registrada")
        if prov_default is not None:
            sp.add_argument("--provenance", default=prov_default)
        return sp

    s = sub.add_parser("migrate"); s.set_defaults(fn=lambda a: print(store.connect(a.db) and "ok"))
    s = sub.add_parser("register", help="registra content/sources/<id>.json no banco"); s.add_argument("file"); s.add_argument("--notes"); s.set_defaults(fn=cmd_register)
    s = sub.add_parser("register-all", help="registra todas as fichas de content/sources"); s.set_defaults(fn=cmd_register_all)
    s = src(sub.add_parser("subtitle", help=".srt/.vtt → segmentos"), "subtitle-file"); s.add_argument("file"); s.add_argument("--kind", default="caption", choices=["caption", "asr"]); s.set_defaults(fn=cmd_subtitle)
    s = src(sub.add_parser("html", help="página HTML salva → segmentos"), "document-html"); s.add_argument("file"); s.set_defaults(fn=cmd_html)
    s = src(sub.add_parser("pdf", help="PDF → segmentos com página (precisa de pdftotext)"), "document-pdf"); s.add_argument("file"); s.add_argument("--first", type=int); s.add_argument("--last", type=int); s.set_defaults(fn=cmd_pdf)
    s = src(sub.add_parser("text", help="texto colado/.md → segmentos"), "user-text"); s.add_argument("file"); s.set_defaults(fn=cmd_text)
    s = sub.add_parser("rss-list", help="lista episódios de um feed oficial"); s.add_argument("feed"); s.add_argument("--limit", type=int, default=20); s.set_defaults(fn=cmd_rss_list)

    def watch_opts(sp):
        sp.add_argument("--lang", required=True, choices=["de", "en", "pt"])
        sp.add_argument("--detail", default="transcript")
        sp.add_argument("--start"); sp.add_argument("--end"); sp.add_argument("--timestamps"); sp.add_argument("--resolution", type=int)
        sp.add_argument("--keep", action="store_true", help="não apagar a pasta da execução (só para depurar)")
        return sp

    s = watch_opts(src(sub.add_parser("rss-episode", help="baixa o arquivo oficial do episódio, transcreve com a Watch local e grava"))); s.add_argument("feed"); s.add_argument("--index", type=int, default=0); s.add_argument("--guid"); s.set_defaults(fn=cmd_rss_episode)
    s = watch_opts(src(sub.add_parser("watch", help="Watch local num arquivo ou URL autorizada"))); s.add_argument("target"); s.add_argument("--provenance"); s.set_defaults(fn=cmd_watch)
    s = sub.add_parser("youtube-meta", help="metadados públicos (oEmbed), sem baixar"); s.add_argument("url"); s.set_defaults(fn=cmd_youtube_meta)
    s = src(sub.add_parser("note", help="nota de curadoria")); s.add_argument("--kind", required=True, choices=["summary", "concept", "question", "conflict", "error"]); s.add_argument("--text", required=True); s.add_argument("--author", default="paulo"); s.add_argument("--concept"); s.set_defaults(fn=cmd_note)
    s = sub.add_parser("search", help="busca FTS5 nos segmentos"); s.add_argument("query"); s.add_argument("--source"); s.add_argument("--limit", type=int, default=20); s.set_defaults(fn=cmd_search)
    s = sub.add_parser("stats"); s.set_defaults(fn=cmd_stats)
    s = sub.add_parser("check", help="validate-knowledge: fontes, direitos, segmentos e referências das lições"); s.add_argument("--no-db", action="store_true"); s.set_defaults(fn=cmd_check)

    a = p.parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main()
