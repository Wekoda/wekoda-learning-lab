import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from wekoda_ingest import store
from wekoda_ingest.adapters import document, podcast_rss, subtitle, watch, youtube
from wekoda_ingest.check import check
from wekoda_ingest.model import Segment, Source, ValidationError

FX = Path(__file__).parent / "fixtures"


def src(**kw):
    d = dict(id="dw-nicos-weg-a1", url="https://learngerman.dw.com/", title="Nicos Weg", platform="course",
             language="de", discipline="german", license="© DW, todos os direitos reservados", usage_mode="link-only",
             reliability="institutional", duration_s=200)
    d.update(kw)
    return Source(**d)


class Modelo(unittest.TestCase):
    def test_fonte_valida_e_regras(self):
        src().validate()
        with self.assertRaises(ValidationError):
            src(id="Nicos Weg").validate()
        with self.assertRaises(ValidationError):
            src(validation="validated").validate()  # sem rights_checked_at
        src(validation="validated", rights_checked_at="2026-12-01").validate()

    def test_segmento_com_tempo_invertido(self):
        with self.assertRaises(ValidationError):
            Segment(kind="caption", text="x", provenance="p", start_s=5, end_s=1).validate()

    def test_ida_e_volta_com_a_ficha_de_content(self):
        s = src(rights_checked_at="2026-12-01")
        self.assertEqual(Source.from_content_json(s.to_content_json()).to_content_json(), s.to_content_json())


class Legendas(unittest.TestCase):
    def test_vtt_rolante_sem_repeticao_e_sem_tags(self):
        cues = subtitle.parse_cues((FX / "rolling.vtt").read_text(encoding="utf-8"))
        texto = " ".join(c[2] for c in cues)
        self.assertEqual(texto, "Hallo und willkommen zu Nicos Weg. Ich heiße Nico.")
        self.assertNotIn("<c>", texto)

    def test_srt_tempos_e_janela(self):
        segs = subtitle.segments_from_file(FX / "sample.srt", "subtitle-file", window_s=30)
        self.assertEqual(segs[0].start_s, 1.0)
        self.assertIn("constant acceleration", segs[0].text)
        self.assertEqual(segs[-1].start_s, 70.0)
        for s in segs:
            self.assertLessEqual(s.start_s, s.end_s)


class Documentos(unittest.TestCase):
    def test_html_ignora_script_nav_rodape_e_usa_titulo(self):
        segs = document.html_segments((FX / "page.html").read_text(encoding="utf-8"), "document-html")
        textos = [s.text for s in segs]
        self.assertTrue(textos[0].startswith("§ 3.4 Motion with Constant Acceleration: An object accelerates"))
        self.assertIn("&", textos[0])
        self.assertTrue(any("Second bold item" in t for t in textos))
        self.assertTrue(any(t.startswith("§ Free fall:") for t in textos))
        self.assertFalse(any("Menu" in t or "Rodapé" in t or "não" in t for t in textos))

    def test_texto_longo_e_cortado_em_frases(self):
        segs = document.text_segments(("Frase curta. " * 300).strip(), "user-text")
        self.assertGreater(len(segs), 1)
        self.assertTrue(all(len(s.text) <= document.MAX_CHARS for s in segs))


class Feed(unittest.TestCase):
    def test_le_episodios(self):
        meta, eps = podcast_rss.parse_feed((FX / "feed.xml").read_bytes())
        self.assertEqual(meta["author"], "DW")
        self.assertEqual(eps[0].media_url, "https://example.org/ep1.mp4")
        self.assertEqual(eps[0].duration_s, 200)
        self.assertEqual(eps[0].published_at, "2023-10-02")
        self.assertEqual(eps[1].transcript_url, "https://example.org/ep2.vtt")
        self.assertEqual(eps[1].duration_s, 95)

    def test_recusa_entidades(self):
        bomb = b'<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><rss><channel></channel></rss>'
        with self.assertRaises(ValueError):
            podcast_rss.parse_feed(bomb)

    def test_so_https_para_feeds(self):
        with self.assertRaises(ValueError):
            podcast_rss.fetch("http://example.org/feed")


class Watch(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(os.environ, {"WEKODA_WATCH_OUT": self.tmp.name, "WEKODA_WATCH_CMD": "watch"})
        self.env.start()
        os.environ.pop("WEKODA_ALLOW_YOUTUBE_DOWNLOAD", None)

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_sempre_motor_local_e_pasta_descartavel(self):
        args = watch.build_args("D:/videos/aula.mp4", lang="en")
        self.assertEqual(args[args.index("--engine") + 1], "local")
        self.assertEqual(args[args.index("--out-dir") + 1], self.tmp.name)
        self.assertEqual(args[args.index("--detail") + 1], "transcript")

    def test_bloqueia_youtube_e_cookies(self):
        with self.assertRaises(PermissionError):
            watch.build_args("https://www.youtube.com/watch?v=abcdefghijk", lang="de")
        with self.assertRaises(PermissionError):
            watch.build_args("a.mp4", lang="de", extra=["--cookies-from-browser", "chrome"])
        with self.assertRaises(PermissionError):
            watch.build_args("a.mp4", lang="de", extra=["--engine=gemini"])

    def test_le_json_estilo_whisperx_e_apaga_a_pasta(self):
        rd = Path(self.tmp.name) / "run-1"
        rd.mkdir()
        (rd / "audio.m4a").write_bytes(b"0" * 1000)
        (rd / "transcript.json").write_text(json.dumps({"segments": [
            {"start": 0.0, "end": 2.0, "text": " Guten Tag."}, {"start": 2.0, "end": 4.5, "text": "Wie heißt du?"}]}), encoding="utf-8")
        segs = watch.parse_output(rd, "", "watch-local:whisperx:de")
        self.assertEqual(segs[0].kind, "asr")
        self.assertIn("Wie heißt du?", " ".join(s.text for s in segs))
        expected = sum(p.stat().st_size for p in rd.iterdir())
        self.assertEqual(watch.cleanup(rd), expected)
        self.assertFalse(rd.exists())

    def test_le_markdown_com_marcas_de_tempo(self):
        segs = watch.parse_output(None, "## Transcrição\n[00:00] Hallo.\n[00:05] Ich bin Nico.\n[01:02:03] Tschüss.", "watch-local:de")
        self.assertEqual([s.start_s for s in segs][0], 0.0)
        self.assertIn("Tschüss.", segs[-1].text)

    def test_nao_apaga_fora_da_pasta(self):
        with tempfile.TemporaryDirectory() as other, self.assertRaises(PermissionError):
            watch.cleanup(Path(other))


class YouTube(unittest.TestCase):
    def test_id_e_link_com_tempo(self):
        self.assertEqual(youtube.canonical("https://youtu.be/dQw4w9WgXcQ?si=x"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        self.assertEqual(youtube.link_at("https://www.youtube.com/watch?v=dQw4w9WgXcQ", 61.9), "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=61s")


class Banco(unittest.TestCase):
    def setUp(self):
        self.db = store.connect(":memory:")
        store.upsert_source(self.db, src())

    def test_migracao_idempotente_e_compativel(self):
        self.assertEqual(store.migrate(self.db), [])
        tabelas = {r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue({"_migration", "source", "segment", "segment_fts", "injection_flag"} <= tabelas)

    def test_reingestao_substitui_e_marca_injecao(self):
        segs = subtitle.segments_from_file(FX / "sample.srt", "subtitle-file")
        r1 = store.replace_segments(self.db, "dw-nicos-weg-a1", segs, provenance_prefix="subtitle-file")
        r2 = store.replace_segments(self.db, "dw-nicos-weg-a1", segs, provenance_prefix="subtitle-file")
        self.assertEqual(r1, r2)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM segment").fetchone()[0], len(segs))
        self.assertEqual(r1["injection_flags"], 1)

    def test_busca_sem_acentos(self):
        segs = subtitle.segments_from_file(FX / "rolling.vtt", "youtube-captions:de")
        store.replace_segments(self.db, "dw-nicos-weg-a1", segs)
        hits = store.search(self.db, "heisse")
        self.assertTrue(hits and hits[0]["start_s"] is not None)

    def test_fonte_nao_registrada(self):
        with self.assertRaises(ValueError):
            store.replace_segments(self.db, "nao-existe", [Segment(kind="user_text", text="x", provenance="p")])


class Check(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.content = Path(self.tmp.name)
        (self.content / "sources").mkdir()
        (self.content / "german").mkdir()
        s = src(rights_checked_at="2026-12-01", usage_mode="quote")
        (self.content / "sources" / f"{s.id}.json").write_text(json.dumps(s.to_content_json()), encoding="utf-8")
        self.db = store.connect(":memory:")
        store.upsert_source(self.db, s)
        store.replace_segments(self.db, s.id, subtitle.segments_from_file(FX / "rolling.vtt", "youtube-captions:de"))

    def tearDown(self):
        self.tmp.cleanup()

    def lesson(self, **ref):
        r = {"sourceId": "dw-nicos-weg-a1", "summary": "Nico se apresenta", **ref}
        (self.content / "german" / "l.json").write_text(json.dumps({"id": "l", "status": "in_review", "sourceRefs": [r], "cards": []}), encoding="utf-8")

    def test_referencia_com_evidencia_passa(self):
        self.lesson(startS=5, endS=8, quote="Ich heiße Nico.")
        rep = check(self.db, self.content)
        self.assertEqual(rep["errors"], [])

    def test_citacao_inventada_e_tempo_fora(self):
        self.lesson(startS=500, quote="Ich bin ein Berliner.")
        rep = check(self.db, self.content)
        self.assertTrue(any("além da duração" in e for e in rep["errors"]))
        self.assertTrue(any("citação não encontrada" in e for e in rep["errors"]))

    def test_licao_publicada_exige_direitos(self):
        s = src(id="sem-direitos")
        (self.content / "sources" / "sem-direitos.json").write_text(json.dumps(s.to_content_json()), encoding="utf-8")
        (self.content / "german" / "l.json").write_text(json.dumps({"id": "l", "status": "in_review", "sourceRefs": [{"sourceId": "sem-direitos", "summary": "x", "locator": "y"}]}), encoding="utf-8")
        rep = check(None, self.content)
        self.assertTrue(any("sem direitos conferidos" in e for e in rep["errors"]))


if __name__ == "__main__":
    unittest.main()
