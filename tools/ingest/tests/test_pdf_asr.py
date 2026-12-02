"""Testes da Fase 7b: PDF com Poppler, transcrição configurável com cache, benchmark, rastreabilidade e lotes."""
import contextlib
import io
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from wekoda_ingest import benchmark, cli, store, transcribe
from wekoda_ingest.adapters import document, podcast_rss, watch
from wekoda_ingest.model import Source

from .pdfgen import make_pdf

HAS_POPPLER = all(shutil.which(x) for x in ("pdftotext", "pdfinfo", "pdftoppm", "pdfimages"))
TEXT_P1 = "Newton second law: F = m a\nReferences: [1] Projeto Wekoda (2026), p. 12"


def source(**kw):
    d = dict(id="fisica-teste", url="https://example.org/curso", title="Curso de teste", author="Autora Exemplo",
             platform="course", language="en", discipline="physics", license="CC BY 4.0", usage_mode="quote",
             reliability="academic", rights_checked_at="2026-12-01", ingest="allowed")
    d.update(kw)
    return Source(**d)


def quiet(fn, *a, **kw):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        r = fn(*a, **kw)
    return r, out.getvalue(), err.getvalue()


class Base(unittest.TestCase):
    def setUp(self):
        # Limpezas rodam na ordem inversa do registro: a pasta é apagada por último,
        # depois de fechar os bancos (no Windows não dá para apagar um .db aberto).
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.runs = self.dir / "runs"
        self.env = mock.patch.dict(os.environ, {"WEKODA_WATCH_OUT": str(self.runs), "WEKODA_WATCH_CMD": "watch"})
        self.env.start()
        self.addCleanup(self.env.stop)
        # WEKODA_POPPLER_BIN fica: no Windows ele aponta para o Poppler em vez do xpdf do Git.
        for k in ("WEKODA_ASR_MODEL", "WEKODA_ASR_DEVICE", "WEKODA_ASR_COMPUTE_TYPE"):
            os.environ.pop(k, None)
        self.dbpath = str(self.dir / "knowledge.db")
        db = store.connect(self.dbpath)
        store.upsert_source(db, source())
        store.upsert_source(db, source(id="outra-fonte", url="https://example.org/outra"))
        store.upsert_source(db, source(id="sem-direitos", url="https://example.org/x", rights_checked_at=None, ingest="forbidden"))
        db.close()

    def db(self):
        d = store.connect(self.dbpath)
        self.addCleanup(d.close)
        return d

    def cli(self, *argv):
        return quiet(cli.main, ["--db", self.dbpath, *argv])


# ------------------------------------------------------------------------------------------------ PDF

@unittest.skipUnless(HAS_POPPLER, "Poppler (pdftotext/pdfinfo/pdftoppm/pdfimages) não instalado")
class PdfPoppler(Base):
    def setUp(self):
        super().setUp()
        self.pdf = make_pdf(self.dir / "artigo.pdf", [("text", TEXT_P1), ("blank", ""), ("image", ""), ("text", "Second page of text with equations E = m c^2 and more words")])

    def test_metadados_paginas_e_ocr(self):
        ex = document.pdf_extract(self.pdf, warn=lambda m: None)
        self.assertEqual(ex["info"]["title"], "Teste Wekoda")
        self.assertEqual(ex["info"]["author"], "Projeto Wekoda")
        self.assertEqual(ex["info"]["pages"], 4)
        self.assertTrue(ex["info"]["creation_date"].startswith("2026-12-01"))
        st = {p["page"]: p["status"] for p in ex["pages"]}
        self.assertEqual(st, {1: "text", 2: "blank", 3: "needs_ocr", 4: "text"})
        self.assertIn("References: [1] Projeto Wekoda (2026), p. 12", ex["pages"][0]["text"])
        self.assertIn("Poppler", document.tool_version(document.poppler_exe("pdftotext")))

    def test_intervalo_preserva_numero_da_pagina(self):
        ex = document.pdf_extract(self.pdf, 4, 4, warn=lambda m: None)
        self.assertEqual([p["page"] for p in ex["pages"]], [4])
        segs = document.pdf_page_segments(ex["pages"], "document-pdf")
        self.assertTrue(segs and all(s.page == 4 for s in segs))

    def test_cli_grava_paginas_metadados_e_evita_duplicidade(self):
        _, out, err = self.cli("pdf", str(self.pdf), "--source", "fisica-teste")
        self.assertIn("precisam de OCR", err)
        db = self.db()
        segs = db.execute("SELECT page, provenance, run_id FROM segment WHERE source_id='fisica-teste'").fetchall()
        self.assertEqual(sorted({s["page"] for s in segs}), [1, 4])
        self.assertTrue(all(s["provenance"].startswith("document-pdf:sha-") and s["run_id"] for s in segs))
        run = db.execute("SELECT * FROM ingestion_run WHERE adapter='document-pdf'").fetchone()
        meta = json.loads(run["meta_json"])
        self.assertEqual(meta["pdfinfo"]["title"], "Teste Wekoda")
        self.assertEqual(meta["pages_needing_ocr"], [3])
        self.assertEqual(meta["blank_pages"], [2])
        self.assertEqual((run["license"], run["status"]), ("CC BY 4.0", "ok"))
        self.assertEqual(run["attribution"], "Curso de teste — Autora Exemplo (https://example.org/curso)")
        self.assertEqual(len(run["content_sha256"]), 64)
        self.assertEqual([r["page"] for r in store.pages_needing_ocr(db, "fisica-teste")], [3])
        # o mesmo PDF de novo (mesmo com outro nome) não é gravado duas vezes
        copia = self.dir / "copia.pdf"
        copia.write_bytes(self.pdf.read_bytes())
        _, _, err = self.cli("pdf", str(copia), "--source", "outra-fonte")
        self.assertIn("já ingerido", err)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM segment WHERE source_id='outra-fonte'").fetchone()[0], 0)
        self.assertEqual(db.execute("SELECT status FROM ingestion_run ORDER BY id DESC").fetchone()[0], "skipped")
        self.cli("pdf", str(copia), "--source", "outra-fonte", "--force")
        self.assertGreater(db.execute("SELECT COUNT(*) FROM segment WHERE source_id='outra-fonte'").fetchone()[0], 0)

    def test_lote_continua_depois_de_falha(self):
        with self.assertRaises(SystemExit) as cm:
            self.cli("pdf", str(self.dir / "nao-existe.pdf"), str(self.pdf), "--source", "fisica-teste")
        self.assertEqual(cm.exception.code, 1)
        db = self.db()
        self.assertGreater(db.execute("SELECT COUNT(*) FROM segment").fetchone()[0], 0)
        falha = db.execute("SELECT stage, message, input_ref FROM ingestion_run WHERE status='failed'").fetchone()
        self.assertEqual((falha["stage"], falha["input_ref"]), ("hash", "nao-existe.pdf"))

    def test_render_pagina_em_pasta_descartavel_e_nota_visual(self):
        _, out, _ = self.cli("pdf-render", str(self.pdf), "--pages", "1,3")
        r = json.loads(out)
        self.assertEqual(len(r["images"]), 2)
        self.assertTrue(all(Path(p).suffix == ".png" and Path(p).stat().st_size > 0 for p in r["images"]))
        self.assertEqual(Path(r["dir"]).parent, self.runs)
        self.cli("clean-run", r["dir"])
        self.assertFalse(Path(r["dir"]).exists())
        self.cli("visual-note", "--source", "fisica-teste", "--page", "3", "--text", "Diagrama de forças: $F = ma$")
        self.cli("visual-note", "--source", "fisica-teste", "--page", "3", "--text", "Diagrama de forças (revisto): $\\vec F = m\\vec a$")
        rows = self.db().execute("SELECT kind, page, text, provenance FROM segment WHERE kind='visual_note' ORDER BY id").fetchall()
        self.assertEqual(len(rows), 2)  # duas notas na mesma página convivem (proveniência única por nota)
        self.assertEqual(len({r["provenance"] for r in rows}), 2)
        self.assertTrue(all(r["provenance"].startswith("visual-note:p3:n-") for r in rows))
        # a mesma nota de novo não duplica: "pulado", saída 0
        _, _, err = self.cli("visual-note", "--source", "fisica-teste", "--page", "3", "--text", "Diagrama de forças: $F = ma$")
        self.assertIn("pulado:", err)
        self.assertEqual(self.db().execute("SELECT COUNT(*) FROM segment WHERE kind='visual_note'").fetchone()[0], 2)

    def test_poppler_bin_tem_prioridade_e_xpdf_gera_aviso(self):
        fake = self.dir / "bin"
        fake.mkdir()
        with mock.patch.dict(os.environ, {"WEKODA_POPPLER_BIN": str(fake)}), self.assertRaises(document.PopplerMissing):
            document.poppler_exe("pdftotext")
        real = Path(shutil.which("pdftotext")).parent
        with mock.patch.dict(os.environ, {"WEKODA_POPPLER_BIN": str(real)}):
            self.assertEqual(Path(document.poppler_exe("pdftotext")).parent, real)
        avisos = []
        with mock.patch.object(document, "tool_version", return_value="pdftotext version 4.06 [www.xpdfreader.com]\nCopyright 1996-2024 Glyph & Cog, LLC"):
            self.assertFalse(document.is_poppler("x"))
            document._check_poppler("x", avisos.append)
        self.assertIn("WEKODA_POPPLER_BIN", avisos[0])


class PdfSemPoppler(Base):
    def test_mensagem_clara_sem_poppler_nem_pymupdf(self):
        # "sem Poppler" de verdade: sem a pasta configurada (no PC ela existe) e nada no PATH
        os.environ.pop("WEKODA_POPPLER_BIN", None)
        with mock.patch.object(document.shutil, "which", return_value=None), mock.patch.object(document, "_fitz", return_value=None):
            with self.assertRaises(document.PopplerMissing) as cm:
                document.pdf_extract(self.dir / "x.pdf", warn=lambda m: None)
        self.assertIn("WEKODA_POPPLER_BIN", str(cm.exception))
        self.assertIn("PyMuPDF", str(cm.exception))

    def test_pymupdf_opcional_quando_pdftotext_falta(self):
        class Page:
            def __init__(self, t): self.t = t
            def get_text(self): return self.t
            def get_label(self): return "xii"
        class Doc:
            page_count = 2
            metadata = {"title": "T", "author": "A"}
            def __getitem__(self, i): return [Page("Texto suficiente para contar como camada de texto"), Page("")][i]
            def close(self): pass
        fitz = SimpleNamespace(open=lambda p: Doc())
        with mock.patch.object(document.shutil, "which", return_value=None), mock.patch.object(document, "_fitz", return_value=fitz):
            ex = document.pdf_extract(self.dir / "x.pdf", warn=lambda m: None)
        self.assertEqual(ex["info"]["title"], "T")
        self.assertEqual([(p["page"], p["status"], p["extractor"], p["label"]) for p in ex["pages"]],
                         [(1, "text", "pymupdf", "xii"), (2, "needs_ocr", "pymupdf", "xii")])

    def test_pdfinfo_e_paginas(self):
        info = document.parse_pdfinfo("Title:          Mecânica\nAuthor:         X\nPages:          12\nCreationDate:   2016-09-01T00:00:00Z\nBogus\n")
        self.assertEqual(info, {"title": "Mecânica", "author": "X", "pages": 12, "creation_date": "2016-09-01T00:00:00Z"})
        self.assertEqual(document.parse_pages("3, 7,10-12,7"), [3, 7, 10, 11, 12])
        for bad in ["", "a", "5-2", "0"]:
            with self.assertRaises(ValueError, msg=bad):
                document.parse_pages(bad)


# -------------------------------------------------------------------------------------- transcrição

class Config(unittest.TestCase):
    def test_padroes_env_e_cli(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            for k in ("WEKODA_ASR_MODEL", "WEKODA_ASR_DEVICE", "WEKODA_ASR_COMPUTE_TYPE"):
                os.environ.pop(k, None)
            self.assertEqual(transcribe.config(), transcribe.AsrConfig("small", "cpu", "int8"))
            with mock.patch.dict(os.environ, {"WEKODA_ASR_MODEL": "large-v3"}):
                self.assertEqual(transcribe.config().model, "large-v3")
                self.assertEqual(transcribe.config(model="medium").model, "medium")
        for bad in [dict(model="gpt-4"), dict(device="tpu"), dict(compute_type="int4"), dict(compute_type="float16")]:
            with self.assertRaises(ValueError, msg=bad):
                transcribe.config(**bad)

    def test_variaveis_da_watch_num_so_lugar(self):
        env = transcribe.AsrConfig("large-v3", "cpu", "int8", 4).watch_env("de")
        self.assertEqual(env, {"WATCH_WHISPERX_MODEL": "large-v3", "WATCH_WHISPERX_DEVICE": "cpu",
                               "WATCH_WHISPERX_COMPUTE_TYPE": "int8", "WATCH_WHISPERX_LANGUAGE": "de",
                               "WATCH_WHISPERX_BATCH_SIZE": "4"})
        e = watch.watch_env("en")
        self.assertEqual((e["WATCH_ENGINE"], e["WATCH_WHISPERX_LANGUAGE"], e["WATCH_WHISPERX_MODEL"]), ("local", "en", "small"))

    def test_chave_de_cache(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "a.wav"
            f.write_bytes(b"abc")
            k = transcribe.cache_key(f, "small", "de", "4:00", "0:04:30")
            self.assertEqual(k.media_sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
            self.assertEqual((k.clip_start, k.clip_end, k.media_bytes), ("240", "270", 3))
            self.assertEqual(transcribe.cache_key(f, "small", "de", "240").clip_start, "240")


class FakeWatch:
    """Executor simulado da Watch: escreve um JSON de segmentos no --out-dir e guarda as chamadas."""

    def __init__(self, segments=None, fail_on=()):
        self.calls = []
        self.segments = segments or [{"start": 0.0, "end": 2.0, "text": "Guten Tag."}, {"start": 2.0, "end": 4.0, "text": "Ich heiße Nico."}]
        self.fail_on = fail_on
        self.metrics = {}

    def __call__(self, args, env, timeout):
        self.calls.append((args, {k: v for k, v in env.items() if k.startswith("WATCH_")}))
        if any(Path(args[1]).name == f for f in self.fail_on):
            return SimpleNamespace(returncode=2, stdout="", stderr="falha simulada")
        out = Path(args[args.index("--out-dir") + 1])
        (out / "audio.m4a").write_bytes(b"0" * 10)
        (out / "transcript.json").write_text(json.dumps({"segments": self.segments}), encoding="utf-8")
        self.metrics = {"wall_s": 1.5, "peak_tree_bytes": 300 * 1024**2, "memory_method": "simulado"}
        return SimpleNamespace(returncode=0, stdout="", stderr="")


class Cache(Base):
    def setUp(self):
        super().setUp()
        self.media = self.dir / "aula.m4a"
        self.media.write_bytes(b"audio-de-teste")
        self.fake = FakeWatch()
        orig = watch.run
        self.patch = mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": self.fake}))
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def test_nao_transcreve_duas_vezes_e_grava_configuracao(self):
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de", "--profile", "dev")
        self.assertEqual(len(self.fake.calls), 1)
        self.assertEqual(self.fake.calls[0][1]["WATCH_WHISPERX_MODEL"], "small")
        self.assertEqual(self.fake.calls[0][1]["WATCH_WHISPERX_LANGUAGE"], "de")
        _, _, err = self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de", "--profile", "dev")
        self.assertIn("já transcrito", err)
        self.assertEqual(len(self.fake.calls), 1)  # cache: a Watch não rodou de novo
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de", "--profile", "dev", "--force")
        self.assertEqual(len(self.fake.calls), 2)
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de", "--model", "large-v3")
        self.assertEqual(len(self.fake.calls), 3)  # outro modelo = outra chave
        self.assertEqual(self.fake.calls[2][1]["WATCH_WHISPERX_MODEL"], "large-v3")
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de", "--profile", "dev", "--start", "0:10")
        self.assertEqual(len(self.fake.calls), 4)  # outro trecho = outra chave
        db = self.db()
        kinds = {r[0] for r in db.execute("SELECT DISTINCT kind FROM segment")}
        self.assertEqual(kinds, {"asr"})  # gerada por modelo, inclusive large-v3: sempre ASR
        provs = {r[0] for r in db.execute("SELECT DISTINCT provenance FROM segment")}
        sha12 = transcribe.file_sha256(self.media)[:12]
        self.assertEqual(provs, {f"watch-local:whisperx-large-v3:de:sha-{sha12}", f"watch-local:whisperx-small:de:sha-{sha12}",
                                 f"watch-local:whisperx-small:de:sha-{sha12}:t10-fim"})  # o trecho não substitui a completa
        runs = db.execute("SELECT status, model, device, compute_type, license FROM ingestion_run ORDER BY id").fetchall()
        self.assertEqual([r["status"] for r in runs], ["ok", "skipped", "ok", "ok", "ok"])
        self.assertEqual((runs[2]["model"], runs[2]["device"], runs[2]["compute_type"], runs[2]["license"]), ("small", "cpu", "int8", "CC BY 4.0"))
        t = db.execute("SELECT kind, model, media_sha256 FROM transcription WHERE model='large-v3'").fetchone()
        self.assertEqual((t["kind"], len(t["media_sha256"])), ("asr", 64))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("UPDATE transcription SET kind='caption'")  # o banco também recusa "promover" ASR

    def test_reaproveita_transcricao_em_outra_fonte_sem_rodar(self):
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de")
        _, out, _ = self.cli("watch", str(self.media), "--source", "outra-fonte", "--lang", "de")
        self.assertEqual(len(self.fake.calls), 1)
        self.assertEqual(json.loads(out)["reused_from"]["source"], "fisica-teste")
        n = self.db().execute("SELECT COUNT(*) FROM segment WHERE source_id='outra-fonte' AND kind='asr'").fetchone()[0]
        self.assertGreater(n, 0)

    def test_cache_ignora_registro_sem_segmentos(self):
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de")
        self.db().execute("DELETE FROM segment")
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de")
        self.assertEqual(len(self.fake.calls), 2)

    def test_so_fonte_registrada_com_direitos(self):
        for sid in ("sem-direitos", "nao-registrada"):
            with self.assertRaises(SystemExit, msg=sid) as cm:  # o item falha no precheck, registrado; sai com 1
                self.cli("watch", str(self.media), "--source", sid, "--lang", "de")
            self.assertEqual(cm.exception.code, 1)
        with self.assertRaises(SystemExit):  # URL recusada (item do lote falha, sai com 1)
            self.cli("watch", "https://www.youtube.com/watch?v=abcdefghijk", "--source", "fisica-teste", "--lang", "de")
        self.assertEqual(self.fake.calls, [])
        falhas = self.db().execute("SELECT source_id, stage, message FROM ingestion_run WHERE status='failed' ORDER BY id").fetchall()
        self.assertEqual([f["stage"] for f in falhas], ["precheck"] * 3)
        self.assertIn("direitos", falhas[0]["message"])
        self.assertIn("não registrada", falhas[1]["message"])
        self.assertIsNone(falhas[1]["source_id"])
        self.assertIn("YouTube", falhas[2]["message"])
        self.assertEqual(self.db().execute("SELECT COUNT(*) FROM segment").fetchone()[0], 0)

    def test_lote_de_arquivos_continua_e_registra_falha_com_etapa(self):
        b = self.dir / "b.m4a"
        b.write_bytes(b"outro-audio")
        self.fake.fail_on = ("aula.m4a",)
        with self.assertRaises(SystemExit) as cm:
            self.cli("watch", str(self.media), str(b), "--source", "fisica-teste", "--lang", "en")
        self.assertEqual(cm.exception.code, 1)
        db = self.db()
        runs = db.execute("SELECT status, stage, input_ref FROM ingestion_run ORDER BY id").fetchall()
        self.assertEqual([(r["status"], r["stage"], r["input_ref"]) for r in runs],
                         [("failed", "transcribe", "aula.m4a"), ("ok", "store", "b.m4a")])
        self.assertEqual(list(self.runs.iterdir()), [])  # nenhuma pasta de execução sobrou

    def test_rastreabilidade_do_segmento(self):
        self.cli("watch", str(self.media), "--source", "fisica-teste", "--lang", "de", "--profile", "dev")
        sid = self.db().execute("SELECT id FROM segment LIMIT 1").fetchone()[0]
        _, out, _ = self.cli("trace", str(sid))
        t = json.loads(out)
        self.assertEqual((t["license"], t["run_license"], t["model"], t["url"]), ("CC BY 4.0", "CC BY 4.0", "small", "https://example.org/curso"))
        self.assertIn("Autora Exemplo", t["run_attribution"])
        self.assertEqual(t["input_ref"], "aula.m4a")


class RegisterAll(Base):
    def test_ficha_invalida_nao_interrompe_o_lote(self):
        content = self.dir / "content"
        (content / "sources").mkdir(parents=True)
        (content / "sources" / "a-boa.json").write_text(json.dumps(source(id="a-boa", url="https://example.org/a").to_content_json()), encoding="utf-8")
        (content / "sources" / "b-ruim.json").write_text('{"id": "B ruim"}', encoding="utf-8")
        (content / "sources" / "c-boa.json").write_text(json.dumps(source(id="c-boa", url="https://example.org/c").to_content_json()), encoding="utf-8")
        with mock.patch.object(cli, "CONTENT", content), self.assertRaises(SystemExit) as cm:
            self.cli("register-all")
        self.assertEqual(cm.exception.code, 1)
        db = self.db()
        self.assertTrue(store.source_row(db, "a-boa") and store.source_row(db, "c-boa"))
        f = db.execute("SELECT source_id, stage, input_ref, status FROM ingestion_run").fetchone()
        self.assertEqual(tuple(f), (None, "register", "b-ruim.json", "failed"))


class Podcast(Base):
    FEED = b"""<?xml version="1.0"?><rss version="2.0" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>T</title>
    <item><title>Ep 1</title><guid>g1</guid><enclosure url="https://example.org/1.mp3" type="audio/mpeg"/>
      <podcast:transcript url="https://example.org/1.html" type="text/html"/>
      <podcast:transcript url="https://example.org/1.json" type="application/json"/></item>
    <item><title>Ep 2</title><guid>g2</guid><enclosure url="https://example.org/2.mp3" type="audio/mpeg"/></item>
    </channel></rss>"""
    JSON_TR = json.dumps({"version": "1.0.0", "segments": [{"startTime": 0.5, "endTime": 2.0, "body": "Hallo zusammen."},
                                                            {"startTime": 2.0, "endTime": 3.5, "body": "Heute lernen wir Zahlen."}]}).encode()

    def test_prefere_transcricao_com_tempo(self):
        _, eps = podcast_rss.parse_feed(self.FEED)
        self.assertEqual((eps[0].transcript_url, eps[0].transcript_type), ("https://example.org/1.json", "application/json"))
        # o feed não diz se a transcrição é humana: o padrão é ASR
        segs = podcast_rss.transcript_segments(self.JSON_TR, "application/json", "p")
        self.assertEqual((segs[0].kind, segs[0].start_s, segs[0].end_s), ("asr", 0.5, 3.5))
        plain = podcast_rss.transcript_segments(b"Erster Absatz.\n\nZweiter.", "text/plain; charset=utf-8", "p")
        self.assertEqual([s.kind for s in plain], ["asr", "asr"])
        oficial = podcast_rss.transcript_segments(self.JSON_TR, "application/json", "p", kind="caption")
        self.assertEqual({s.kind for s in oficial}, {"caption"})
        with self.assertRaises(ValueError):
            podcast_rss.transcript_segments(self.JSON_TR, "application/json", "p", kind="document")

    def _episodes(self, *argv, fake=None):
        fake = fake or FakeWatch()
        orig = watch.run
        self.fetched = []

        def fetch(url, max_bytes=0):
            self.fetched.append(url)
            return {"https://example.org/feed": self.FEED, "https://example.org/1.json": self.JSON_TR}[url]

        def download(url, dest, name):
            p = dest / f"{name}.mp3"
            p.write_bytes(url.encode())
            return p

        with mock.patch.object(podcast_rss, "fetch", side_effect=fetch), mock.patch.object(podcast_rss, "download", side_effect=download), \
                mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})):
            return self.cli("rss-episode", "https://example.org/feed", *argv)

    def test_episodios_em_lote_transcricao_do_feed_primeiro_e_sem_duplicidade(self):
        fake = FakeWatch()
        self._episodes("--index", "0,1", "--source", "fisica-teste", "--lang", "de", fake=fake)
        self.assertEqual(len(fake.calls), 1)  # ep 1 tem transcrição no feed: só o ep 2 foi transcrito
        _, _, err = self._episodes("--index", "0,1", "--source", "fisica-teste", "--lang", "de", fake=fake)
        self.assertEqual(err.count("já ingerido"), 2)
        self.assertEqual(err.count("pulado:"), 2)
        self.assertEqual(len(fake.calls), 1)
        with self.assertRaises(SystemExit) as cm:  # sem direitos: recusado antes de baixar até o feed
            self._episodes("--source", "sem-direitos", "--lang", "de")
        self.assertEqual(cm.exception.code, 1)
        self.assertEqual(self.fetched, [])
        db = self.db()
        f = db.execute("SELECT source_id, stage, input_ref FROM ingestion_run WHERE status='failed'").fetchone()
        self.assertEqual(tuple(f), ("sem-direitos", "precheck", "https://example.org/feed"))
        # transcrição do feed sem declaração na ficha: ASR, com nota de origem
        self.assertEqual({r[0] for r in db.execute("SELECT DISTINCT kind FROM segment")}, {"asr"})
        prov = db.execute("SELECT DISTINCT provenance FROM segment WHERE provenance LIKE 'feed-transcript%'").fetchone()[0]
        self.assertTrue(prov.startswith("feed-transcript-unverified:de:ep-"))
        meta = json.loads(db.execute("SELECT meta_json FROM ingestion_run WHERE adapter='podcast_rss' AND status='ok' ORDER BY id").fetchone()[0])
        self.assertEqual(meta["origin"], "transcrição do feed (origem não verificada)")
        sid = db.execute("SELECT id FROM segment WHERE provenance = ?", (prov,)).fetchone()[0]
        self.assertEqual(json.loads(self.cli("trace", str(sid))[1])["run_meta"]["origin"], "transcrição do feed (origem não verificada)")
        self.assertEqual(db.execute("SELECT COUNT(*) FROM ingested_item").fetchone()[0], 2)
        self.assertEqual(list(self.runs.iterdir()), [])

    def test_transcricao_do_feed_e_caption_so_se_a_ficha_declarar_oficial(self):
        store.upsert_source(self.db(), source(id="podcast-oficial", url="https://example.org/pod", platform="podcast",
                                              feed_transcript="official"))
        _, out, _ = self._episodes("--index", "0", "--source", "podcast-oficial", "--lang", "de")
        r = json.loads(out)
        self.assertEqual((r["kind"], r["provenance"].split(":")[0]), ("caption", "podcast-transcript"))
        kinds = {x[0] for x in self.db().execute("SELECT DISTINCT kind FROM segment WHERE source_id='podcast-oficial'")}
        self.assertEqual(kinds, {"caption"})


# --------------------------------------------------------------------------------------------- benchmark

class Wer(unittest.TestCase):
    def test_basico(self):
        self.assertEqual(benchmark.wer("a b c d", "a b c d")["wer"], 0.0)
        r = benchmark.wer("the cat sat on the mat", "the cat sit on mat")
        self.assertEqual((r["substitutions"], r["deletions"], r["insertions"], r["ref_words"]), (1, 1, 0, 6))
        self.assertAlmostEqual(r["wer"], 2 / 6)
        r = benchmark.wer("a b", "x a b y")
        self.assertEqual((r["insertions"], r["wer"]), (2, 1.0))
        self.assertEqual(benchmark.wer("", "")["wer"], 0.0)
        self.assertEqual(benchmark.wer("", "algo")["wer"], 1.0)

    def test_caixa_pontuacao_e_alemao(self):
        self.assertEqual(benchmark.wer("Guten Tag! Wie geht's?", "guten tag wie geht's")["wer"], 0.0)
        self.assertEqual(benchmark.normalize_words("Grüße aus der STRASSE, Größe: Maß."), ["grüße", "aus", "der", "strasse", "größe", "maß"])
        self.assertEqual(benchmark.wer("Die Straße ist schön.", "die strasse ist schon")["substitutions"], 2)  # ß≠ss, ö≠o
        self.assertEqual(benchmark.wer("Kraft F = m·a", "kraft f m a")["wer"], 0.0)


class Timestamps(unittest.TestCase):
    def test_metricas(self):
        q = benchmark.timestamp_quality([(0, 2, "a"), (2, 5, "b"), (8, 10, "c")], 10)
        self.assertEqual((q["monotonic"], q["overlaps"], q["coverage"], q["max_gap_s"]), (True, 0, 0.7, 3))
        q = benchmark.timestamp_quality([(0, 4, "a"), (3, 5, "b"), (2, 2.5, "c"), (6, 5, "d"), (9, 14, "e")], 10)
        self.assertEqual((q["monotonic"], q["non_monotonic"], q["overlaps"], q["invalid"], q["beyond_duration"]), (False, 1, 2, 1, 1))
        self.assertEqual(q["coverage"], 0.6)
        self.assertIsNone(benchmark.timestamp_quality([(0, 1, "a")])["coverage"])


class Benchmark(Base):
    def setUp(self):
        super().setUp()
        self.de = self.dir / "de.wav"
        with wave.open(str(self.de), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b"\0\0" * 8000 * 5)
        (self.dir / "de.ref.txt").write_text("Guten Tag. Ich heiße Nico.", encoding="utf-8")
        self.en = self.dir / "en.wav"
        self.en.write_bytes(self.de.read_bytes())

    def test_roda_cada_modelo_em_cada_arquivo_com_executor_simulado(self):
        fakes = []

        def factory():
            fakes.append(FakeWatch(fail_on=("en.wav",)))
            return fakes[-1]

        items = [benchmark.Item(self.de, "de", source="fisica-teste"), benchmark.Item(self.en, "en", source="fisica-teste")]
        rep, _, _ = quiet(benchmark.run_benchmark, items, ["small", "large-v3"], executor_factory=factory)
        self.assertEqual([(r["model"], Path(r["file"]).name, r["ok"]) for r in rep["results"]],
                         [("small", "de.wav", True), ("small", "en.wav", False), ("large-v3", "de.wav", True), ("large-v3", "en.wav", False)])
        r = rep["results"][0]
        self.assertEqual((r["wer"], r["segments"], r["duration_s"], r["rtf"]), (0.0, 2, 5.0, 0.3))
        self.assertEqual(r["timestamps"]["coverage"], 0.8)
        self.assertEqual(fakes[2].calls[0][1]["WATCH_WHISPERX_MODEL"], "large-v3")
        s = {x["model"]: x for x in rep["summary"]}
        self.assertEqual((s["small"]["ok"], s["small"]["failed"], s["small"]["wer_pooled"]), (1, 1, 0.0))
        md = benchmark.to_markdown(rep)
        self.assertIn("| small | 1/2 |", md)
        self.assertIn("300", md)
        self.assertIn("ASR", md)
        self.assertEqual(list(self.runs.iterdir()), [])

    def test_cli_grava_json_md_exige_fonte_autorizada_e_sai_com_1_se_falhou(self):
        fake = FakeWatch(fail_on=("en.wav",))
        orig = watch.run
        out_json, out_md = self.dir / "b.json", self.dir / "b.md"
        with mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})):
            with self.assertRaises(SystemExit) as cm:
                self.cli("benchmark", str(self.de), str(self.en), "--lang", "de", "--source", "fisica-teste", "--models", "small",
                         "--json", str(out_json), "--md", str(out_md))
            self.assertEqual(cm.exception.code, 1)
            rep = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertEqual([r["ok"] for r in rep["results"]], [True, False])
            self.assertTrue(out_md.read_text(encoding="utf-8").startswith("# Benchmark"))
            runs = self.db().execute("SELECT adapter, status, model FROM ingestion_run").fetchall()
            self.assertEqual([tuple(r) for r in runs], [("benchmark", "ok", "small"), ("benchmark", "failed", "small")])
            # Cada medição guarda o hash do arquivo e o próprio início/fim (não o fim do lote todo).
            rows = self.db().execute("SELECT content_sha256, started_at, finished_at FROM ingestion_run ORDER BY id").fetchall()
            self.assertEqual(rows[0][0], transcribe.file_sha256(self.de))
            self.assertEqual(rows[0][1], rep["results"][0]["started_at"])
            self.assertEqual(rows[0][2], rep["results"][0]["finished_at"])
            self.assertLessEqual(rows[0][2], rows[1][1])
            with self.assertRaises(SystemExit):
                self.cli("benchmark", str(self.de), "--lang", "de", "--source", "sem-direitos", "--models", "small", "--json", str(out_json))
            self.assertIn("direitos", json.loads(out_json.read_text(encoding="utf-8"))["results"][0]["error"])

    @unittest.skipUnless(Path("/proc/self/status").exists(), "medição pela /proc só no Linux")
    def test_medicao_real_de_memoria_e_tempo(self):
        ex = benchmark.MeasuredExecutor(interval_s=0.05)
        code = "import time; b = bytearray(80 * 1024 * 1024); time.sleep(0.6)"
        res = ex([sys.executable, "-c", code], dict(os.environ), 30)
        self.assertEqual(res.returncode, 0)
        self.assertEqual(ex.metrics["memory_method"], "linux-proc-sampling")
        self.assertGreater(ex.metrics["peak_tree_bytes"], 70 * 1024**2)
        self.assertGreaterEqual(ex.metrics["wall_s"], 0.5)

    def test_script_do_powershell_tem_pid_e_intervalo(self):
        s = benchmark.MemorySampler(1234, 0.5)
        script = benchmark.PS_SCRIPT.replace("__PID__", "1234").replace("__MS__", "500")
        self.assertIn("$root = [uint32]1234", script)
        self.assertIn("Start-Sleep -Milliseconds 500", script)
        self.assertIn("Win32_Process", script)
        self.assertEqual(s.method, "none")


class Migracao(unittest.TestCase):
    def test_0002_preserva_execucoes_antigas(self):
        with tempfile.TemporaryDirectory() as d:
            only1 = Path(d) / "m"
            only1.mkdir()
            shutil.copy(store.MIGRATIONS / "0001_init.sql", only1)
            db = store.connect(":memory:", migrations=only1)
            db.execute("INSERT INTO source(id,url,title,platform,language,discipline,retrieved_at) VALUES ('s','https://e.org','t','podcast','de','german','x')")
            db.execute("INSERT INTO ingestion_run(source_id, adapter, status, message, started_at) VALUES ('s','watch','ok','m','2026-12-01')")
            self.assertEqual(store.migrate(db), ["0002_pdf_transcricao.sql", "0003_ingestao_permitida.sql", "0004_perfis_asr.sql"])
            r = db.execute("SELECT source_id, adapter, status, model FROM ingestion_run").fetchone()
            self.assertEqual(tuple(r), ("s", "watch", "ok", None))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])


if __name__ == "__main__":
    unittest.main()
