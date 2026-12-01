"""CLI de ingestão: `uv run python -m wekoda_ingest <comando>` (rodar em tools/ingest, com WEKODA_DATA_DIR definido).

Fluxo (docs/INGESTION.md): registrar fonte → evidência (legenda, documento, Watch) → knowledge.db → check.
Cada execução fica em `ingestion_run` (status, etapa, licença e atribuição da fonte, configuração); cada segmento
aponta para a execução que o gravou. Em lote, um item que falha é registrado e os demais seguem; o código de
saída é 1 se algum item falhou.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from pathlib import Path

from . import store, transcribe
from .adapters import document, podcast_rss, subtitle, watch, youtube
from .check import check
from .model import Segment, Source

CONTENT = store.REPO / "content"


def _kebab(v: str) -> str:
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", v):
        raise argparse.ArgumentTypeError("id da fonte em kebab-case (ex.: coffee-break-german)")
    return v


def _db(a):
    if getattr(a, "_conn", None) is None:
        a._conn = store.connect(a.db) if getattr(a, "db", None) else store.connect()
    return a._conn


def _err(msg: str) -> None:
    print(msg, file=sys.stderr)


class Skip(Exception):
    """Item não processado de propósito (duplicado, em cache): não é falha."""


class Run:
    """Uma execução registrada em ingestion_run: etapa atual, sucesso, falha ou item pulado."""

    def __init__(self, db, adapter: str, source_id: str | None, **kw):
        self.db, self.stage_name = db, kw.get("stage") or "start"
        self.id = store.start_run(db, adapter, source_id=source_id, **kw)

    def stage(self, name: str, **cols) -> None:
        self.stage_name = name
        store.update_run(self.db, self.id, stage=name, **cols)

    def ok(self, result: dict, meta: dict | None = None) -> dict:
        store.finish_run(self.db, self.id, "ok", json.dumps(result, ensure_ascii=False), meta=meta)
        return result

    def skip(self, msg: str) -> None:
        store.finish_run(self.db, self.id, "skipped", msg)
        raise Skip(msg)

    def fail(self, e: BaseException) -> None:
        store.finish_run(self.db, self.id, "failed", f"{type(e).__name__}: {e}", stage=self.stage_name)


def _do(run: Run, fn):
    """Executa fn(run) registrando falha (com a etapa) antes de propagar."""
    try:
        return fn(run)
    except Skip:
        raise
    except BaseException as e:
        run.fail(e)
        raise


def _batch(items, fn, label=lambda x: str(x)) -> int:
    """Processa cada item; falha de um não interrompe os outros. Devolve o número de falhas."""
    failures = 0
    for it in items:
        try:
            r = fn(it)
            if r is not None:
                print(store.dumps(r))
        except Skip as s:
            _err(f"pulado ({label(it)}): {s}")
        except KeyboardInterrupt:
            raise
        except Exception as e:  # noqa: BLE001 — lote: registra e segue
            failures += 1
            _err(f"FALHOU ({label(it)}): {type(e).__name__}: {e}")
    if failures:
        _err(f"{failures} item(ns) falharam; veja `stats`/`check` (ingestion_run com status failed)")
    return failures


def _exit(failures: int) -> None:
    if failures:
        sys.exit(1)


def _sha256(path: Path) -> str:
    return transcribe.file_sha256(path)


def _ingest_file(db, a, path: Path, adapter: str, variant: str, provenance, make_segments, extra=None) -> dict:
    """Ingestão de um arquivo de texto (documento/legenda) com chave de conteúdo contra duplicidade.
    `provenance` pode ser texto ou função do sha256 do arquivo."""
    run = Run(db, adapter, a.source, input_ref=path.name, stage="hash")

    def go(run: Run):
        sha = _sha256(path)
        store.update_run(db, run.id, content_sha256=sha)
        prov = provenance(sha) if callable(provenance) else provenance
        key = f"sha256:{sha}"
        hit = store.find_item(db, key, [variant])
        if hit and not a.force:
            run.skip(f"mesmo conteúdo já ingerido em {hit['source_id']} ({hit['provenance']}); use --force para regravar")
        run.stage("extract")
        segs, meta = make_segments(prov)
        run.stage("store")
        r = store.replace_segments(db, a.source, segs, provenance_prefix=prov, run_id=run.id)
        if extra:
            extra(run, meta, prov)
        provenance_ = prov
        store.record_item(db, item_key=key, variant=variant, source_id=a.source, provenance=provenance_, adapter=adapter,
                          input_ref=path.name, run_id=run.id)
        return run.ok({"file": path.name, "provenance": provenance_, **r}, meta=meta)

    return _do(run, go)


# --------------------------------------------------------------------------------------------- comandos


def cmd_register(a):
    data = json.loads(Path(a.file).read_text(encoding="utf-8"))
    s = Source.from_content_json(data)
    s.notes = a.notes
    db = _db(a)
    store.upsert_source(db, s)
    print(f"fonte registrada: {s.id} ({s.license}, {s.usage_mode})")


def cmd_register_all(a):
    db = _db(a)
    ok = 0

    def one(f: Path):
        nonlocal ok
        try:
            store.upsert_source(db, Source.from_content_json(json.loads(f.read_text(encoding="utf-8"))))
            ok += 1
        except Exception as e:
            store.log_run(db, None, "register", "failed", f"{type(e).__name__}: {e}", stage="register", input_ref=f.name)
            raise

    failures = _batch(sorted((CONTENT / "sources").glob("*.json")), one, lambda f: f.name)
    print(f"{ok} fontes de content/sources registradas" + (f", {failures} com erro" if failures else ""))
    _exit(failures)


def cmd_subtitle(a):
    p = Path(a.file)
    print(store.dumps(_ingest_file(_db(a), a, p, "subtitle", f"subtitle:{a.kind}", a.provenance,
                                   lambda prov: (subtitle.segments_from_file(p, prov, kind=a.kind), None))))


def cmd_html(a):
    p = Path(a.file)
    print(store.dumps(_ingest_file(_db(a), a, p, "document-html", "document", a.provenance, lambda prov: (
        document.html_segments(p.read_text(encoding="utf-8", errors="replace"), prov), None))))


def cmd_text(a):
    p = Path(a.file)
    print(store.dumps(_ingest_file(_db(a), a, p, "user_text", "document", a.provenance,
                                   lambda prov: (document.text_segments(p.read_text(encoding="utf-8"), prov), None))))


def cmd_pdf(a):
    db = _db(a)

    if a.provenance and len(a.files) > 1:
        raise SystemExit("--provenance só com um arquivo (cada PDF precisa da própria proveniência)")

    def one(f: str):
        p = Path(f)
        prov = a.provenance or (lambda sha: f"document-pdf:sha-{sha[:12]}")
        holder: dict = {}

        def make(prov_):
            ex = document.pdf_extract(p, a.first, a.last, layout=a.layout)
            holder["pages"] = ex["pages"]
            meta = {"pdfinfo": ex["info"], "tool": ex["tool"], "pymupdf": ex["pymupdf"], "problems": ex["problems"],
                    "layout": a.layout, "first": a.first, "last": a.last,
                    "pages_needing_ocr": [x["page"] for x in ex["pages"] if x["status"] == "needs_ocr"],
                    "blank_pages": [x["page"] for x in ex["pages"] if x["status"] == "blank"],
                    "extractors": sorted({x["extractor"] for x in ex["pages"]})}
            return document.pdf_page_segments(ex["pages"], prov_), meta

        def extra(run, meta, prov_):
            store.record_pages(db, a.source, prov_, holder["pages"])
            if meta["pages_needing_ocr"]:
                _err(f"{p.name}: páginas sem camada de texto (precisam de OCR, não feito): {meta['pages_needing_ocr']}")

        variant = "document" if not (a.first or a.last) else f"document:p{a.first or 1}-{a.last or ''}"
        return _ingest_file(db, a, p, "document-pdf", variant, prov, make, extra)

    _exit(_batch(a.files, one, lambda f: Path(f).name))


def cmd_pdf_info(a):
    print(store.dumps(document.pdf_info(Path(a.file))))


def cmd_pdf_render(a):
    pages = document.parse_pages(a.pages)
    out = watch.new_run_dir("pdf")
    try:
        made = document.render_pages(Path(a.file), pages, out, dpi=a.dpi)
    except BaseException:
        watch.cleanup(out)
        raise
    print(store.dumps({"dir": str(out), "images": [str(m) for m in made],
                       "next": "descreva cada imagem e grave com visual-note; depois: clean-run " + str(out)}))


def cmd_clean_run(a):
    freed = watch.cleanup(Path(a.dir))
    print(f"pasta apagada ({freed / 1e6:.1f} MB)")


def cmd_visual_note(a):
    db = _db(a)
    if (a.page is None) == (a.at is None):
        raise SystemExit("informe --page N (PDF) ou --at TEMPO (vídeo/áudio)")
    if a.page is not None:
        prov = f"visual-note:p{a.page}"
        seg = Segment(kind="visual_note", text=a.text, provenance=prov, page=a.page)
    else:
        start = float(transcribe.norm_clip(a.at))
        end = float(transcribe.norm_clip(a.until)) if a.until else start
        prov = f"visual-note:t{start:g}"
        seg = Segment(kind="visual_note", text=a.text, provenance=prov, start_s=start, end_s=end)
    run = Run(db, "visual-note", a.source, input_ref=f"autor={a.author}", stage="store")
    r = _do(run, lambda run: run.ok(store.replace_segments(db, a.source, [seg.validate()], provenance_prefix=prov, run_id=run.id)))
    print(store.dumps({"provenance": prov, **r}))


def cmd_ocr_pending(a):
    print(store.dumps(store.pages_needing_ocr(_db(a), a.source)))


def cmd_rss_list(a):
    meta, eps = podcast_rss.parse_feed(podcast_rss.fetch(a.feed))
    print(store.dumps({"feed": meta, "episodes": [e.__dict__ for e in eps[: a.limit]]}))


def _asr(a) -> transcribe.AsrConfig:
    return transcribe.config(a.model, a.device, a.compute_type, a.batch_size)


def _transcribe(db, a, run: Run, media: Path, provenance: str, cfg: transcribe.AsrConfig) -> dict:
    """Transcreve `media` com a Watch local, a menos que a mesma chave (sha256 + modelo + idioma + trecho) já exista."""
    run.stage("hash")
    key = transcribe.cache_key(media, cfg.model, a.lang, a.start, a.end)
    store.update_run(db, run.id, content_sha256=key.media_sha256)
    visual = a.detail != "transcript" or a.timestamps  # passada visual: quem pede quer os quadros, não o cache
    hits = [] if (a.force or visual) else store.find_transcription(db, key.media_sha256, cfg.model, a.lang, key.clip_start, key.clip_end)
    common = dict(source_id=a.source, provenance=provenance, media_sha256=key.media_sha256, media_bytes=key.media_bytes,
                  model=cfg.model, language=a.lang, clip_start=key.clip_start, clip_end=key.clip_end, device=cfg.device,
                  compute_type=cfg.compute_type, engine=transcribe.ENGINE, run_id=run.id)
    if hits:
        same = next((h for h in hits if h["source_id"] == a.source), None)
        if same:
            run.skip(f"já transcrito com {cfg.model}/{a.lang} ({same['provenance']}, {same['created_at']}); use --force para refazer")
        h = hits[0]
        run.stage("reuse")
        segs = [Segment(kind=transcribe.GENERATED_KIND, text=s.text, provenance=provenance, start_s=s.start_s, end_s=s.end_s)
                for s in store.load_segments(db, h["source_id"], h["provenance"])]
        r = store.replace_segments(db, a.source, segs, provenance_prefix=provenance, run_id=run.id)
        store.record_transcription(db, segments=len(segs), wall_s=None, **common)
        return run.ok({"reused_from": {"source": h["source_id"], "provenance": h["provenance"]}, "provenance": provenance, **r})
    run.stage("transcribe")
    t0 = time.perf_counter()
    run_dir, out = watch.run(str(media), lang=a.lang, asr=cfg, detail=a.detail, start=a.start, end=a.end,
                             timestamps=a.timestamps, resolution=a.resolution)
    try:
        wall = round(time.perf_counter() - t0, 3)
        run.stage("parse")
        segs = watch.parse_output(run_dir, out, provenance)
        run.stage("store")
        r = store.replace_segments(db, a.source, segs, provenance_prefix=provenance, run_id=run.id)
        store.record_transcription(db, segments=len(segs), wall_s=wall, **common)
    finally:
        if not a.keep:
            freed = watch.cleanup(run_dir)
            _err(f"pasta da execução apagada ({freed / 1e6:.1f} MB)")
    return run.ok({"provenance": provenance, "model": cfg.model, "wall_s": wall, **r})


def _asr_run(db, adapter, a, cfg, input_ref) -> Run:
    return Run(db, adapter, a.source, input_ref=input_ref, tool_version="watch", model=cfg.model, device=cfg.device,
               compute_type=cfg.compute_type, stage="precheck")


def cmd_watch(a):
    db = _db(a)
    store.require_authorized(db, a.source)  # Watch só com arquivo local de fonte registrada e com direitos conferidos
    cfg = _asr(a)

    def one(target: str):
        stem = Path(target).stem[:40]
        prov = a.provenance or f"watch-local:whisperx-{cfg.model}:{a.lang}:{stem}"
        run = _asr_run(db, "watch", a, cfg, Path(target).name)

        def go(run: Run):
            watch.build_args(target, lang=a.lang)  # recusa URL/YouTube/arquivo inexistente antes de calcular hash
            return _transcribe(db, a, run, Path(target), prov, cfg)
        return _do(run, go)

    if a.provenance and len(a.targets) > 1:
        raise SystemExit("--provenance só com um arquivo (cada arquivo precisa da própria proveniência)")
    _exit(_batch(a.targets, one, lambda t: Path(t).name))


def cmd_rss_episode(a):
    db = _db(a)
    store.require_authorized(db, a.source)  # antes de baixar qualquer coisa
    cfg = _asr(a)
    meta, eps = podcast_rss.parse_feed(podcast_rss.fetch(a.feed))
    if a.guid:
        chosen = [e for e in eps if e.guid == a.guid]
        if not chosen:
            raise SystemExit(f"guid não encontrado no feed: {a.guid}")
    else:
        idx = [int(x) for x in str(a.index).split(",") if x.strip()]
        chosen = [eps[i] for i in idx]
    feed_key = hashlib.sha1(a.feed.encode("utf-8")).hexdigest()[:12]

    def one(ep: podcast_rss.Episode):
        _err(f"episódio: {ep.title} ({ep.published_at})")
        # cada episódio tem a própria proveniência: reingerir um não apaga a evidência dos outros
        ep_key = hashlib.sha1((ep.guid or ep.media_url or ep.title).encode("utf-8")).hexdigest()[:12]
        item_key = f"rss:{feed_key}:{hashlib.sha1((ep.guid or ep.media_url or ep.title).encode('utf-8')).hexdigest()}"
        variant_asr = f"asr:{cfg.model}:{a.lang}"
        run = _asr_run(db, "podcast_rss", a, cfg, f"{a.feed} guid={ep.guid}")

        def go(run: Run):
            hit = None if a.force else store.find_item(db, item_key, ["official-transcript", variant_asr])
            if hit:
                run.skip(f"episódio já ingerido ({hit['variant']}, {hit['provenance']}); use --force para refazer")
            if ep.transcript_url:
                # transcrição oficial publicada pelo autor no feed: tem preferência e dispensa transcrever
                run.stage("download-transcript")
                raw = podcast_rss.fetch(ep.transcript_url, 5_000_000)
                prov = f"podcast-transcript:{a.lang}:ep-{ep_key}"
                run.stage("parse")
                segs = podcast_rss.transcript_segments(raw, ep.transcript_type, prov)
                run.stage("store")
                r = store.replace_segments(db, a.source, segs, provenance_prefix=prov, run_id=run.id)
                store.record_item(db, item_key=item_key, variant="official-transcript", source_id=a.source, provenance=prov,
                                  adapter="podcast_rss", input_ref=ep.guid, run_id=run.id)
                return run.ok({"episode": ep.title, "official_transcript": True, "provenance": prov, **r})
            if not ep.media_url:
                raise RuntimeError("episódio sem arquivo de mídia no feed")
            run.stage("download")
            tmp = watch.new_run_dir(f"rss-{a.source}")
            try:
                path = podcast_rss.download(ep.media_url, tmp, "episodio")
                prov = f"watch-local:whisperx-{cfg.model}:{a.lang}:ep-{ep_key}"
                r = _transcribe(db, a, run, path, prov, cfg)
                store.record_item(db, item_key=item_key, variant=variant_asr, source_id=a.source, provenance=prov,
                                  adapter="podcast_rss+watch", input_ref=ep.guid, run_id=run.id)
                return r
            finally:
                if not a.keep:
                    watch.cleanup(tmp)
        return _do(run, go)

    _exit(_batch(chosen, one, lambda e: e.title[:60]))


def cmd_benchmark(a):
    from . import benchmark
    db = _db(a)
    items = benchmark.load_manifest(Path(a.manifest)) if a.manifest else []
    refs = dict(r.split("=", 1) for r in a.ref or [])
    for f in a.files:
        if not a.lang:
            raise SystemExit("--lang é obrigatório para arquivos passados na linha de comando (ou use --manifest)")
        items.append(benchmark.Item(file=Path(f), lang=a.lang, ref=Path(refs[f]) if f in refs else None, source=a.source))
    if not items:
        raise SystemExit("nenhum arquivo: passe arquivos ou --manifest")
    for it in items:
        it.source = it.source or a.source
    models = [m.strip() for m in a.models.split(",") if m.strip()]

    def precheck(it):
        if not it.source:
            raise PermissionError("cada arquivo precisa de uma fonte registrada com direitos (--source ou 'source' no manifesto)")
        store.require_authorized(db, it.source)

    rep = benchmark.run_benchmark(items, models, device=a.device, compute_type=a.compute_type, keep=a.keep, precheck=precheck)
    for r in rep["results"]:
        if r.get("source") and store.source_row(db, r["source"]):
            store.log_run(db, r["source"], "benchmark", "ok" if r["ok"] else "failed",
                          json.dumps({k: r.get(k) for k in ("label", "wall_s", "peak_tree_bytes", "segments", "wer", "error")}, ensure_ascii=False),
                          input_ref=Path(r["file"]).name, stage=None if r["ok"] else "benchmark", model=r["model"],
                          device=r["device"], compute_type=r["compute_type"])
    if a.json:
        Path(a.json).write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
    md = benchmark.to_markdown(rep)
    if a.md:
        Path(a.md).write_text(md, encoding="utf-8")
    print(md)
    _exit(sum(1 for r in rep["results"] if not r["ok"]))


def cmd_youtube_meta(a):
    print(store.dumps({"canonical": youtube.canonical(a.url), **youtube.oembed(a.url)}))


def cmd_note(a):
    nid = store.add_note(_db(a), a.source, a.kind, a.text, a.author, a.concept)
    print(f"nota {nid} gravada")


def cmd_trace(a):
    t = store.segment_trace(_db(a), a.segment)
    if not t:
        raise SystemExit(f"segmento {a.segment} não existe")
    print(store.dumps(t))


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

    def src(sp, prov_default=None, force=False):
        sp.add_argument("--source", required=True, type=_kebab, help="id da fonte já registrada")
        if prov_default is not None:
            sp.add_argument("--provenance", default=prov_default)
        if force:
            sp.add_argument("--force", action="store_true", help="regravar mesmo se o conteúdo já foi ingerido")
        return sp

    s = sub.add_parser("migrate"); s.set_defaults(fn=lambda a: print(store.connect(a.db) and "ok"))
    s = sub.add_parser("register", help="registra content/sources/<id>.json no banco"); s.add_argument("file"); s.add_argument("--notes"); s.set_defaults(fn=cmd_register)
    s = sub.add_parser("register-all", help="registra todas as fichas de content/sources"); s.set_defaults(fn=cmd_register_all)
    s = src(sub.add_parser("subtitle", help=".srt/.vtt → segmentos"), "subtitle-file", force=True); s.add_argument("file"); s.add_argument("--kind", default="caption", choices=["caption", "asr"]); s.set_defaults(fn=cmd_subtitle)
    s = src(sub.add_parser("html", help="página HTML salva → segmentos"), "document-html", force=True); s.add_argument("file"); s.set_defaults(fn=cmd_html)
    s = src(sub.add_parser("pdf", help="PDF(s) → segmentos por página, metadados do pdfinfo, páginas sem texto marcadas"), force=True)
    s.add_argument("files", nargs="+"); s.add_argument("--first", type=int); s.add_argument("--last", type=int)
    s.add_argument("--layout", action="store_true", help="pdftotext -layout (tabelas); o padrão (ordem de leitura) é melhor para artigos em 2 colunas")
    s.add_argument("--provenance", help="padrão: document-pdf:sha-<12 primeiros do sha256>"); s.set_defaults(fn=cmd_pdf)
    s = sub.add_parser("pdf-info", help="metadados do PDF (pdfinfo), sem gravar"); s.add_argument("file"); s.set_defaults(fn=cmd_pdf_info)
    s = sub.add_parser("pdf-render", help="PNG de páginas escolhidas para análise visual (pasta descartável)"); s.add_argument("file")
    s.add_argument("--pages", required=True, help="ex.: 3,7,10-12"); s.add_argument("--dpi", type=int, default=150); s.set_defaults(fn=cmd_pdf_render)
    s = sub.add_parser("clean-run", help="apaga uma pasta de execução (só dentro de WEKODA_WATCH_OUT)"); s.add_argument("dir"); s.set_defaults(fn=cmd_clean_run)
    s = src(sub.add_parser("visual-note", help="descrição textual de equação/gráfico/tabela/quadro (segmento visual_note)"))
    s.add_argument("--page", type=int); s.add_argument("--at", help="tempo, ex.: 4:32"); s.add_argument("--until")
    s.add_argument("--text", required=True); s.add_argument("--author", default="paulo"); s.set_defaults(fn=cmd_visual_note)
    s = sub.add_parser("ocr-pending", help="páginas de PDF sem camada de texto (precisam de OCR)"); s.add_argument("--source"); s.set_defaults(fn=cmd_ocr_pending)
    s = src(sub.add_parser("text", help="texto colado/.md → segmentos"), "user-text", force=True); s.add_argument("file"); s.set_defaults(fn=cmd_text)
    s = sub.add_parser("rss-list", help="lista episódios de um feed oficial"); s.add_argument("feed"); s.add_argument("--limit", type=int, default=20); s.set_defaults(fn=cmd_rss_list)

    def asr_opts(sp):
        sp.add_argument("--model", help="small (padrão, desenvolvimento) ou large-v3 (definitivo); env WEKODA_ASR_MODEL")
        sp.add_argument("--device", help="cpu (padrão); env WEKODA_ASR_DEVICE")
        sp.add_argument("--compute-type", dest="compute_type", help="int8 (padrão); env WEKODA_ASR_COMPUTE_TYPE")
        sp.add_argument("--batch-size", dest="batch_size", type=int, help="WATCH_WHISPERX_BATCH_SIZE (padrão da Watch: 8)")
        return sp

    def watch_opts(sp):
        sp.add_argument("--lang", required=True, choices=["de", "en", "pt"])
        sp.add_argument("--detail", default="transcript")
        sp.add_argument("--start"); sp.add_argument("--end"); sp.add_argument("--timestamps"); sp.add_argument("--resolution", type=int)
        sp.add_argument("--keep", action="store_true", help="não apagar a pasta da execução (só para depurar)")
        sp.add_argument("--force", action="store_true", help="transcrever de novo mesmo com transcrição em cache")
        return asr_opts(sp)

    s = watch_opts(src(sub.add_parser("rss-episode", help="usa a transcrição oficial do feed ou baixa o arquivo oficial e transcreve com a Watch local")))
    s.add_argument("feed"); s.add_argument("--index", default="0", help="um ou vários: 0 ou 0,1,2"); s.add_argument("--guid"); s.set_defaults(fn=cmd_rss_episode)
    s = watch_opts(src(sub.add_parser("watch", help="Watch local em arquivo(s) local(is) de fonte autorizada")))
    s.add_argument("targets", nargs="+"); s.add_argument("--provenance"); s.set_defaults(fn=cmd_watch)
    s = sub.add_parser("benchmark", help="compara modelos de transcrição nos mesmos arquivos (tempo, memória, WER, timestamps)")
    s.add_argument("--device", help="cpu (padrão); env WEKODA_ASR_DEVICE")
    s.add_argument("--compute-type", dest="compute_type", help="int8 (padrão); env WEKODA_ASR_COMPUTE_TYPE")
    s.add_argument("files", nargs="*"); s.add_argument("--manifest", help="JSON com file/lang/ref/source/label")
    s.add_argument("--lang", choices=["de", "en", "pt"]); s.add_argument("--source", type=_kebab)
    s.add_argument("--models", default="small,large-v3"); s.add_argument("--ref", action="append", help="AUDIO=REFERENCIA.txt (repetível)")
    s.add_argument("--json", help="arquivo de saída JSON"); s.add_argument("--md", help="arquivo de saída Markdown")
    s.add_argument("--keep", action="store_true"); s.set_defaults(fn=cmd_benchmark)
    s = sub.add_parser("youtube-meta", help="metadados públicos (oEmbed), sem baixar"); s.add_argument("url"); s.set_defaults(fn=cmd_youtube_meta)
    s = src(sub.add_parser("note", help="nota de curadoria")); s.add_argument("--kind", required=True, choices=["summary", "concept", "question", "conflict", "error"]); s.add_argument("--text", required=True); s.add_argument("--author", default="paulo"); s.add_argument("--concept"); s.set_defaults(fn=cmd_note)
    s = sub.add_parser("trace", help="rastreabilidade de um segmento: fonte, licença, atribuição, execução"); s.add_argument("segment", type=int); s.set_defaults(fn=cmd_trace)
    s = sub.add_parser("search", help="busca FTS5 nos segmentos"); s.add_argument("query"); s.add_argument("--source"); s.add_argument("--limit", type=int, default=20); s.set_defaults(fn=cmd_search)
    s = sub.add_parser("stats"); s.set_defaults(fn=cmd_stats)
    s = sub.add_parser("check", help="validate-knowledge: fontes, direitos, segmentos e referências das lições"); s.add_argument("--no-db", action="store_true"); s.set_defaults(fn=cmd_check)

    a = p.parse_args(argv)
    if a.cmd == "benchmark":
        a.device = a.device or transcribe.config().device
        a.compute_type = a.compute_type or transcribe.config().compute_type
    try:
        a.fn(a)
    finally:
        if getattr(a, "_conn", None) is not None:
            a._conn.close()


if __name__ == "__main__":
    main()
