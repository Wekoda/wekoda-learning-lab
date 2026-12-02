"""Testes dos achados da revisão independente da Fase 7b (B1, I1, M1, M5, M10 e execuções em 'running')."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from wekoda_ingest import benchmark, cli, store, transcribe
from wekoda_ingest.adapters import podcast_rss, watch
from wekoda_ingest.check import check
from wekoda_ingest.model import Segment, Source, ValidationError, is_external_url

from .pdfgen import make_pdf
from .test_pdf_asr import HAS_POPPLER, Base, FakeWatch, source

INGEST_DIR = Path(__file__).resolve().parents[1]
CONTENT = store.REPO / "content"


def ficha(sid: str) -> Source:
    return Source.from_content_json(json.loads((CONTENT / "sources" / f"{sid}.json").read_text(encoding="utf-8")))


# --------------------------------------------------------------------------------------------- B1

class FichaIngest(unittest.TestCase):
    def test_padrao_seguro_e_validacao(self):
        d = source().to_content_json()
        d.pop("ingest")
        self.assertEqual(Source.from_content_json(d).ingest, "forbidden")  # ausente = proibida
        with self.assertRaises(ValidationError):
            source(ingest="talvez").validate()
        with self.assertRaises(ValidationError):
            source(ingest="allowed", rights_checked_at=None).validate()  # liberar exige direitos conferidos
        with self.assertRaises(ValidationError):
            source(feed_transcript="humana").validate()

    def test_fichas_reais_do_content(self):
        """OpenStax proibido; PhET com direitos conferidos mas ingestão proibida (só link); Coffee Break German link-only no conteúdo mas com ingestão do áudio
        do feed permitida (caso documentado em SOURCES.md); MIT OCW permitido."""
        db = store.connect(":memory:")
        self.addCleanup(db.close)
        for sid in ("openstax-university-physics-1", "phet-colorado", "coffee-break-german", "mit-ocw-8-01sc-2016",
                    "mit-ocw-18-01sc-2010", "dw-nicos-weg-a1"):
            store.upsert_source(db, ficha(sid))
        self.assertEqual(ficha("openstax-university-physics-1").ingest, "forbidden")
        self.assertEqual(ficha("coffee-break-german").usage_mode, "link-only")
        for sid, msg in [("openstax-university-physics-1", "não permite ingestão"), ("phet-colorado", "não permite ingestão"),
                         ("dw-nicos-weg-a1", "sem direitos")]:
            with self.assertRaises(PermissionError, msg=sid) as cm:
                store.require_ingest_allowed(db, sid)
            self.assertIn(msg, str(cm.exception))
        for sid in ("coffee-break-german", "mit-ocw-8-01sc-2016", "mit-ocw-18-01sc-2010"):
            self.assertEqual(store.require_ingest_allowed(db, sid)["id"], sid)

    def test_salvaguarda_em_replace_segments(self):
        db = store.connect(":memory:")
        self.addCleanup(db.close)
        store.upsert_source(db, ficha("openstax-university-physics-1"))
        with self.assertRaises(PermissionError):
            store.replace_segments(db, "openstax-university-physics-1", [Segment(kind="document", text="x", provenance="p")])
        self.assertEqual(db.execute("SELECT COUNT(*) FROM segment").fetchone()[0], 0)


class Recusa(Base):
    """Nenhum caminho que grava segmento aceita fonte proibida, sem direitos ou link-only sem `ingest: allowed`."""

    def setUp(self):
        super().setUp()
        db = self.db()
        store.upsert_source(db, source(id="livro-proibido", url="https://example.org/livro", platform="book",
                                       usage_mode="link-only", ingest="forbidden"))
        store.upsert_source(db, source(id="link-sem-campo", url="https://example.org/link", usage_mode="link-only",
                                       ingest="forbidden"))  # ficha antiga, sem o campo: padrão forbidden
        store.upsert_source(db, source(id="podcast-link", url="https://example.org/pod", platform="podcast",
                                       usage_mode="link-only", ingest="allowed"))  # caso Coffee Break German
        store.upsert_source(db, source(id="paulo-notas", url="https://example.org/paulo", platform="user",
                                       usage_mode="link-only", rights_checked_at=None, ingest="forbidden"))
        self.txt = self.dir / "a.txt"
        self.txt.write_text("Notas de estudo sobre a segunda lei de Newton.\n\nOutro parágrafo.", encoding="utf-8")
        self.srt = self.dir / "a.srt"
        self.srt.write_text("1\n00:00:01,000 --> 00:00:03,000\nGuten Tag.\n", encoding="utf-8")
        self.html = self.dir / "a.html"
        self.html.write_text("<html><body><h1>T</h1><p>Texto da página salva.</p></body></html>", encoding="utf-8")
        self.media = self.dir / "a.m4a"
        self.media.write_bytes(b"audio")

    def segs(self, sid):
        return self.db().execute("SELECT COUNT(*) FROM segment WHERE source_id = ?", (sid,)).fetchone()[0]

    def refused(self, *argv):
        with self.assertRaises(SystemExit, msg=argv) as cm:
            self.cli(*argv)
        self.assertEqual(cm.exception.code, 1, argv)

    def test_todos_os_caminhos_recusam(self):
        fake = FakeWatch()
        orig = watch.run
        with mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})):
            for sid in ("livro-proibido", "link-sem-campo", "sem-direitos"):
                self.refused("text", str(self.txt), "--source", sid)
                self.refused("html", str(self.html), "--source", sid)
                self.refused("subtitle", str(self.srt), "--source", sid)
                self.refused("visual-note", "--source", sid, "--page", "3", "--text", "Diagrama")
                self.refused("watch", str(self.media), "--source", sid, "--lang", "de")
                self.assertEqual(self.segs(sid), 0, sid)
        self.assertEqual(fake.calls, [])  # nada transcrito
        runs = self.db().execute("SELECT status, stage, message FROM ingestion_run").fetchall()
        self.assertEqual(len(runs), 15)
        self.assertTrue(all((r["status"], r["stage"]) == ("failed", "precheck") for r in runs))
        self.assertTrue(all("PermissionError" in r["message"] for r in runs))

    @unittest.skipUnless(HAS_POPPLER, "Poppler não instalado")
    def test_pdf_em_lote_recusa_e_segue(self):
        pdf = make_pdf(self.dir / "livro.pdf", [("text", "Chapter 1 text long enough to count as a text layer")])
        pdf2 = make_pdf(self.dir / "livro2.pdf", [("text", "Chapter 2 text long enough to count as a text layer too")])
        self.refused("pdf", str(pdf), str(pdf2), "--source", "livro-proibido")
        runs = self.db().execute("SELECT stage, input_ref FROM ingestion_run WHERE status='failed' ORDER BY id").fetchall()
        self.assertEqual([tuple(r) for r in runs], [("precheck", "livro.pdf"), ("precheck", "livro2.pdf")])
        self.assertEqual(self.segs("livro-proibido"), 0)

    def test_benchmark_recusa_fonte_proibida(self):
        fake = FakeWatch()
        orig = watch.run
        with mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})), \
                mock.patch.object(benchmark, "media_duration", return_value=None):
            self.refused("benchmark", str(self.media), "--lang", "de", "--source", "livro-proibido", "--models", "small")
        self.assertEqual(fake.calls, [])
        r = self.db().execute("SELECT status, stage FROM ingestion_run WHERE adapter='benchmark'").fetchone()
        self.assertEqual(tuple(r), ("failed", "precheck"))

    def test_rss_recusa_antes_do_feed(self):
        with mock.patch.object(podcast_rss, "fetch") as fetch:
            self.refused("rss-episode", "https://example.org/feed", "--source", "livro-proibido", "--lang", "de")
        fetch.assert_not_called()

    def test_link_only_com_ingest_allowed_e_texto_do_usuario_passam(self):
        fake = FakeWatch()
        orig = watch.run
        with mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})):
            self.cli("watch", str(self.media), "--source", "podcast-link", "--lang", "de")
        self.assertGreater(self.segs("podcast-link"), 0)
        self.cli("text", str(self.txt), "--source", "paulo-notas")  # platform user: sem rightsCheckedAt
        self.assertGreater(self.segs("paulo-notas"), 0)

    def test_check_acusa_evidencia_de_fonte_proibida(self):
        db = self.db()
        db.execute("INSERT INTO segment(source_id, kind, text, provenance) VALUES ('livro-proibido','document','x','legado')")
        content = self.dir / "content"
        (content / "sources").mkdir(parents=True)
        rep = check(db, content)
        self.assertTrue(any("livro-proibido não permite ingestão" in e for e in rep["errors"]), rep["errors"])


# --------------------------------------------------------------------------------------------- I1

class Proveniencia(Base):
    def setUp(self):
        super().setUp()
        self.fake = FakeWatch()
        orig = watch.run
        p = mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": self.fake}))
        p.start()
        self.addCleanup(p.stop)

    def provs(self, sid="fisica-teste"):
        return {r[0]: r[1] for r in self.db().execute(
            "SELECT provenance, COUNT(*) FROM segment WHERE source_id = ? GROUP BY provenance", (sid,))}

    @unittest.skipUnless(HAS_POPPLER, "Poppler não instalado")
    def test_a_pdf_por_faixa_nao_apaga_outra_faixa(self):
        pdf = make_pdf(self.dir / "notas.pdf", [("text", "Page one text with enough letters for a text layer"),
                                                ("text", "Page two text with enough letters for a text layer")])
        sha12 = transcribe.file_sha256(pdf)[:12]
        self.cli("pdf", str(pdf), "--source", "fisica-teste", "--first", "1", "--last", "1")
        self.cli("pdf", str(pdf), "--source", "fisica-teste", "--first", "2", "--last", "2")
        provs = self.provs()
        self.assertEqual(set(provs), {f"document-pdf:sha-{sha12}:p1-1", f"document-pdf:sha-{sha12}:p2-2"})
        pages = {r[0] for r in self.db().execute("SELECT page FROM segment")}
        self.assertEqual(pages, {1, 2})
        _, _, err = self.cli("pdf", str(pdf), "--source", "fisica-teste", "--first", "1", "--last", "1")
        self.assertIn("pulado:", err)  # p.1 ainda está lá: pular é verdade
        self.cli("pdf", str(pdf), "--source", "fisica-teste")  # PDF inteiro: outra chave
        self.cli("pdf", str(pdf), "--source", "fisica-teste", "--first", "1", "--last", "1", "--force")
        self.assertEqual(set(self.provs()), {f"document-pdf:sha-{sha12}:p1-1", f"document-pdf:sha-{sha12}:p2-2",
                                             f"document-pdf:sha-{sha12}"})
        last = self.db().execute("SELECT status FROM ingestion_run ORDER BY id DESC").fetchone()[0]
        self.assertEqual(last, "ok")

    def test_c_textos_com_rotulo_padrao_nao_se_apagam(self):
        a, b = self.dir / "a.txt", self.dir / "b.txt"
        a.write_text("Primeiro arquivo de notas.", encoding="utf-8")
        b.write_text("Segundo arquivo de notas.", encoding="utf-8")
        self.cli("text", str(a), "--source", "fisica-teste")
        self.cli("text", str(b), "--source", "fisica-teste")
        provs = self.provs()
        self.assertEqual(len(provs), 2)
        self.assertTrue(all(p.startswith("user-text:sha-") for p in provs))
        _, _, err = self.cli("text", str(a), "--source", "fisica-teste")
        self.assertIn("pulado:", err)
        texts = {r[0] for r in self.db().execute("SELECT text FROM segment")}
        self.assertEqual(texts, {"Primeiro arquivo de notas.", "Segundo arquivo de notas."})
        # mesma regra para html e subtitle: o rótulo padrão é fixo, mas a chave tem o sha256
        for cmd, ext, body in [("html", "html", "<p>Pagina {}</p>"), ("subtitle", "srt", "1\n00:00:01,000 --> 00:00:02,000\nLinha {}\n")]:
            for n in (1, 2):
                f = self.dir / f"{cmd}{n}.{ext}"
                f.write_text(body.format(n), encoding="utf-8")
                self.cli(cmd, str(f), "--source", "outra-fonte")
        self.assertEqual(len(self.provs("outra-fonte")), 4)

    def test_c_find_item_confere_que_os_segmentos_sao_do_item(self):
        """Banco antigo: item 'a' gravado com proveniência fixa e depois sobrescrito por 'b' na mesma proveniência.
        A deduplicação não pode dizer que 'a' já está ingerido."""
        db = self.db()
        ra = store.log_run(db, "fisica-teste", "user_text", "ok", "")
        rb = store.log_run(db, "fisica-teste", "user_text", "ok", "")
        store.replace_segments(db, "fisica-teste", [Segment(kind="user_text", text="b", provenance="user-text")],
                               provenance_prefix="user-text", run_id=rb)
        store.record_item(db, item_key="sha256:a", variant="document", source_id="fisica-teste", provenance="user-text",
                          adapter="user_text", run_id=ra)
        store.record_item(db, item_key="sha256:b", variant="document", source_id="fisica-teste", provenance="user-text",
                          adapter="user_text", run_id=rb)
        self.assertIsNone(store.find_item(db, "sha256:a", ["document"]))
        self.assertEqual(store.find_item(db, "sha256:b", ["document"])["run_id"], rb)

    def test_d_watch_trecho_e_nomes_parecidos_nao_se_sobrescrevem(self):
        prefixo = "aula-de-fisica-mecanica-classica-parte-um-"  # > 40 caracteres em comum
        a, b = self.dir / f"{prefixo}a.m4a", self.dir / f"{prefixo}b.m4a"
        a.write_bytes(b"audio-a")
        b.write_bytes(b"audio-b")
        self.cli("watch", str(a), str(b), "--source", "fisica-teste", "--lang", "de", "--profile", "dev")
        self.cli("watch", str(a), "--source", "fisica-teste", "--lang", "de", "--profile", "dev", "--start", "0:01", "--end", "0:03")
        sa, sb = transcribe.file_sha256(a)[:12], transcribe.file_sha256(b)[:12]
        base = "watch-local:whisperx-small:de"
        self.assertEqual(set(self.provs()), {f"{base}:sha-{sa}", f"{base}:sha-{sb}", f"{base}:sha-{sa}:t1-3"})
        self.assertEqual(len(self.fake.calls), 3)
        # --force refaz só a mesma chave
        antes = self.provs()
        self.cli("watch", str(a), "--source", "fisica-teste", "--lang", "de", "--profile", "dev", "--force")
        self.assertEqual(self.provs(), antes)
        # passada visual tem chave própria e não apaga a de texto
        self.cli("watch", str(a), "--source", "fisica-teste", "--lang", "de", "--profile", "dev", "--timestamps", "0:02")
        self.assertIn(f"{base}:sha-{sa}:visual", self.provs())
        self.assertEqual(len(self.provs()), 4)
        _, _, err = self.cli("watch", str(a), "--source", "fisica-teste", "--lang", "de", "--profile", "dev", "--timestamps", "0:02")
        self.assertIn("pulado:", err)
        # rótulo explícito também ganha sha256: dois arquivos no mesmo comando não se sobrescrevem
        self.cli("watch", str(a), str(b), "--source", "outra-fonte", "--lang", "de", "--profile", "dev", "--provenance", "rotulo", "--force")
        self.assertEqual(set(self.provs("outra-fonte")), {f"rotulo:sha-{sa}", f"rotulo:sha-{sb}"})


# --------------------------------------------------------------------------------------------- M1

class ArquivoUnicoDuplicado(Base):
    def test_duplicado_imprime_pulado_e_sai_0(self):
        f = self.dir / "n.txt"
        f.write_text("Uma nota qualquer.", encoding="utf-8")
        for cmd in ("text", "html", "subtitle"):
            g = self.dir / f"{cmd}.{'srt' if cmd == 'subtitle' else 'txt'}"
            g.write_text("1\n00:00:01,000 --> 00:00:02,000\nHallo\n" if cmd == "subtitle" else f"<p>Texto {cmd}</p>", encoding="utf-8")
            self.cli(cmd, str(g), "--source", "fisica-teste")
            r, out, err = self.cli(cmd, str(g), "--source", "fisica-teste")  # não levanta exceção nem SystemExit
            self.assertIsNone(r)
            self.assertIn("pulado:", err, cmd)
            self.assertNotIn("Traceback", err)
        # pelo processo de verdade: código de saída 0 e sem traceback
        env = {**os.environ, "PYTHONPATH": str(INGEST_DIR)}
        argv = [sys.executable, "-m", "wekoda_ingest", "--db", self.dbpath, "text", str(f), "--source", "fisica-teste"]
        p1 = subprocess.run(argv, cwd=INGEST_DIR, env=env, capture_output=True, text=True, timeout=60)
        p2 = subprocess.run(argv, cwd=INGEST_DIR, env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual((p1.returncode, p2.returncode), (0, 0), p2.stderr)
        self.assertIn("pulado:", p2.stderr)
        self.assertNotIn("Traceback", p2.stderr)


# --------------------------------------------------------------------------------------------- M5

class WerHifenApostrofo(unittest.TestCase):
    def test_mesma_normalizacao_dos_dois_lados(self):
        self.assertEqual(benchmark.normalize_words("Wie geht's?"), ["wie", "gehts"])
        self.assertEqual(benchmark.wer("Wie geht's?", "wie gehts")["wer"], 0.0)
        self.assertEqual(benchmark.wer("Wie gehts?", "wie geht’s")["wer"], 0.0)  # apóstrofo tipográfico
        self.assertEqual(benchmark.wer("Schick mir eine E-Mail.", "schick mir eine email")["wer"], 0.0)
        self.assertEqual(benchmark.normalize_words("Hin- und Rückfahrt"), ["hin", "und", "rückfahrt"])
        # continuam contando como erro (documentado em INGESTION.md)
        self.assertGreater(benchmark.wer("Schick mir eine E-Mail.", "schick mir eine e mail")["wer"], 0)
        self.assertGreater(benchmark.wer("Ich habe drei Katzen.", "ich habe 3 katzen")["wer"], 0)
        self.assertGreater(benchmark.wer("Wie geht's?", "wie geht es")["wer"], 0)


# ------------------------------------------------------------------------------------- check: running

class ExecucaoInterrompida(Base):
    def test_check_lista_execucoes_em_running(self):
        db = self.db()
        rid = store.start_run(db, "watch", source_id="fisica-teste", input_ref="aula.m4a", stage="transcribe")
        content = self.dir / "content"
        (content / "sources").mkdir(parents=True)
        rep = check(db, content)
        self.assertEqual([r["id"] for r in rep["running_runs"]], [rid])
        self.assertTrue(any(f"execução {rid}" in w and "running" in w and "aula.m4a" in w for w in rep["warnings"]), rep["warnings"])
        self.assertEqual(rep["errors"], [])


class Migracao0003(unittest.TestCase):
    def test_fontes_antigas_ficam_proibidas_ate_registrar_de_novo(self):
        with tempfile.TemporaryDirectory() as d:
            m = Path(d) / "m"
            m.mkdir()
            for f in ("0001_init.sql", "0002_pdf_transcricao.sql"):
                (m / f).write_bytes((store.MIGRATIONS / f).read_bytes())
            db = store.connect(":memory:", migrations=m)
            db.execute("INSERT INTO source(id,url,title,platform,language,discipline,retrieved_at,rights_checked_at) "
                       "VALUES ('s','https://e.org','t','podcast','de','german','x','2026-12-01')")
            self.assertEqual(store.migrate(db), ["0003_ingestao_permitida.sql", "0004_perfis_asr.sql"])
            self.assertEqual(store.source_row(db, "s")["ingest"], "forbidden")
            with self.assertRaises(PermissionError):
                store.require_ingest_allowed(db, "s")
            with self.assertRaises(Exception):
                db.execute("UPDATE source SET ingest = 'talvez'")
            db.close()


if __name__ == "__main__":
    unittest.main()


# --------------------------------------------------------------------------------------------- M-e (Fase 7b, ajustes)

class FonteDoUsuario(Base):
    """platform 'user' dispensa direitos e `ingest`: só vale com id paulo-/user-, e URL externa gera aviso."""

    def ficha_json(self, **kw) -> dict:
        return source(platform="user", usage_mode="link-only", rights_checked_at=None, ingest="forbidden", **kw).to_content_json()

    def test_id_precisa_de_prefixo(self):
        for ok in ("paulo-notas", "user-resumo"):
            self.assertEqual(source(id=ok, platform="user").validate().id, ok)
        with self.assertRaises(ValidationError) as cm:
            source(id="texto-do-paulo", platform="user").validate()
        self.assertIn("paulo- ou user-", str(cm.exception))
        source(id="paulo-curso", platform="course").validate()  # o prefixo só é exigido de 'user'

    def test_ficha_antiga_sem_prefixo_no_banco_perde_a_excecao(self):
        db = self.db()
        # gravada antes da regra (validate hoje recusaria): passa pelas checagens normais
        db.execute("INSERT INTO source(id,url,title,platform,language,discipline,license,usage_mode,reliability,ingest,retrieved_at) "
                   "VALUES ('texto-antigo','https://example.org/t','T','user','pt','general','x','link-only','unknown','forbidden','2026-12-01')")
        with self.assertRaises(PermissionError) as cm:
            store.require_ingest_allowed(db, "texto-antigo")
        self.assertIn("sem direitos", str(cm.exception))
        # com o prefixo, a exceção continua valendo
        store.upsert_source(db, source(id="paulo-notas", url="https://localhost/paulo-notas", platform="user", rights_checked_at=None, ingest="forbidden"))
        self.assertEqual(store.require_ingest_allowed(db, "paulo-notas")["id"], "paulo-notas")

    def test_url_externa_avisa_no_check_e_no_register(self):
        content = self.dir / "content"
        (content / "sources").mkdir(parents=True)
        fichas = {
            "paulo-externa": self.ficha_json(id="paulo-externa", url="https://example.org/material-de-outro"),
            "paulo-local": self.ficha_json(id="paulo-local", url="https://localhost/notas"),
            "fisica-teste": source().to_content_json(),  # não é 'user': sem aviso
        }
        for sid, d in fichas.items():
            (content / "sources" / f"{sid}.json").write_text(json.dumps(d), encoding="utf-8")
        rep = check(None, content)
        self.assertEqual(rep["errors"], [])
        avisos = [w for w in rep["warnings"] if "URL externa" in w]
        self.assertEqual(len(avisos), 1, rep["warnings"])
        self.assertIn("paulo-externa", avisos[0])
        # register: avisa no stderr e registra (aviso não bloqueia)
        _, out, err = self.cli("register", str(content / "sources" / "paulo-externa.json"))
        self.assertIn("fonte registrada: paulo-externa", out)
        self.assertIn("URL externa https://example.org/material-de-outro", err)
        _, _, err = self.cli("register", str(content / "sources" / "paulo-local.json"))
        self.assertNotIn("URL externa", err)
        # file: e vazio não são externos
        self.assertEqual([is_external_url(u) for u in ("", None, "file:///D:/notas.txt", "http://127.0.0.1/x", "http://exemplo.org")],
                         [False, False, False, False, True])

    def test_ficha_user_sem_prefixo_no_check_e_erro(self):
        content = self.dir / "content"
        (content / "sources").mkdir(parents=True)
        (content / "sources" / "texto-do-paulo.json").write_text(json.dumps(self.ficha_json(id="texto-do-paulo")), encoding="utf-8")
        rep = check(None, content)
        self.assertTrue(any("paulo- ou user-" in e for e in rep["errors"]), rep["errors"])

    def test_fichas_reais_continuam_validas(self):
        rep = check(None, CONTENT)
        self.assertEqual(rep["errors"], [])
