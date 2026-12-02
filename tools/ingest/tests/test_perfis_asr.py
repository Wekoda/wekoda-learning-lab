"""Perfis de transcrição (decisão do Paulo em 2026-12-02): precedência, bilíngue, metadados, cache, trechos e revisão.
Tudo com a Watch simulada (nenhum modelo roda aqui)."""
import json
import os
import re
import shutil
import sqlite3
import tempfile
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from wekoda_ingest import asr_profiles, cli, store, transcribe
from wekoda_ingest.adapters import watch
from wekoda_ingest.adapters.watch import Cue
from wekoda_ingest.model import Source, ValidationError

from .test_pdf_asr import Base, source

R = asr_profiles.resolve
NOENV: dict = {}


class Precedencia(unittest.TestCase):
    def test_idioma_decide_quando_nada_mais_decide(self):
        de = R(cli_lang="de", env=NOENV)
        self.assertEqual((de.profile, de.config.model, de.language, de.config.device, de.config.compute_type),
                         ("de", "large-v3", "de", "cpu", "int8"))
        self.assertEqual(de.origin["profile"], "idioma (de)")
        mix = R(cli_lang="mixed", env=NOENV)
        self.assertEqual((mix.profile, mix.config.model, mix.language, mix.lang_tag), ("multilingue", "large-v3", None, "auto"))
        # inglês sem validação: large-v3 por cautela (small só com a ficha marcada en-validado)
        en = R(cli_lang="en", env=NOENV)
        self.assertEqual((en.profile, en.config.model), ("en", "large-v3"))
        # o idioma também vem da ficha (language da fonte) quando a CLI não diz
        self.assertEqual(R(source_language="de-DE", env=NOENV).profile, "de")
        with self.assertRaises(ValueError):
            R(env=NOENV)  # sem idioma nenhum

    def test_padrao_e_variaveis_so_sem_regra_de_idioma(self):
        pt = R(cli_lang="pt", env=NOENV)
        self.assertEqual((pt.profile, pt.config.model, pt.origin["profile"]), ("dev", "small", "padrão"))
        self.assertEqual(R(cli_lang="pt", env={"WEKODA_ASR_PROFILE": "en"}).warnings[0][:18], "WEKODA_ASR_PROFILE")
        m = R(cli_lang="pt", env={"WEKODA_ASR_MODEL": "medium", "WEKODA_ASR_DEVICE": "cpu", "WEKODA_ASR_COMPUTE_TYPE": "float32"})
        self.assertEqual((m.profile, m.config.model, m.config.compute_type, m.origin["compute_type"]), ("manual", "medium", "float32", "env"))
        # WEKODA_ASR_MODEL=small (bloco de desenvolvimento do PowerShell) não rebaixa alemão para small
        de = R(cli_lang="de", env={"WEKODA_ASR_MODEL": "small", "WEKODA_ASR_COMPUTE_TYPE": "float32"})
        self.assertEqual((de.config.model, de.config.compute_type), ("large-v3", "int8"))
        self.assertTrue(any("WEKODA_ASR_MODEL=small ignorado" in w for w in de.warnings))
        self.assertTrue(any("WEKODA_ASR_COMPUTE_TYPE=float32 ignorado" in w for w in de.warnings))

    def test_ficha_vence_idioma_e_cli_vence_ficha(self):
        ficha = {"profile": "en-validado", "qualityCheckedAt": "2026-12-02"}
        p = R(ficha_asr=ficha, source_language="en", env=NOENV)
        self.assertEqual((p.profile, p.config.model, p.language, p.origin["profile"]), ("en-validado", "small", "en", "ficha"))
        p = R(cli_profile="en", ficha_asr=ficha, source_language="en", env=NOENV)
        self.assertEqual((p.profile, p.config.model, p.origin["profile"]), ("en", "large-v3", "cli"))
        p = R(cli_model="medium", cli_lang="de", ficha_asr={"profile": "de"}, env={"WEKODA_ASR_PROFILE": "dev"})
        self.assertEqual((p.profile, p.config.model, p.language), ("manual", "medium", "de"))
        # --lang na CLI que contradiz o perfil da ficha: a CLI vence, o perfil da ficha sai com aviso
        p = R(cli_lang="de", ficha_asr={"profile": "multilingue"}, source_language="de", env=NOENV)
        self.assertEqual((p.profile, p.language), ("de", "de"))
        self.assertIn("ignorado", p.warnings[0])
        p = R(ficha_asr={"profile": "multilingue"}, source_language="de", env=NOENV)
        self.assertEqual((p.profile, p.language, p.requested), ("multilingue", None, "mixed"))
        # --device/--compute-type na CLI valem sobre o perfil
        p = R(cli_lang="de", cli_compute="float32", env=NOENV)
        self.assertEqual((p.config.compute_type, p.origin["compute_type"]), ("float32", "cli"))

    def test_conflitos_explicitos_sao_erro(self):
        for kw in [dict(cli_profile="de", cli_lang="en"), dict(cli_profile="multilingue", cli_lang="de"),
                   dict(cli_profile="de", cli_model="small", cli_lang="de"), dict(cli_lang="fr"),
                   dict(cli_lang="de", chunk_s=10)]:
            with self.assertRaises(ValueError, msg=kw):
                R(env=NOENV, **kw)
        dev_misto = R(cli_profile="dev", cli_lang="mixed", env=NOENV)
        self.assertEqual((dev_misto.config.model, dev_misto.language), ("small", None))

    def test_ficha_asr_validada_no_python(self):
        ok = source(asr={"profile": "en-validado", "qualityCheckedAt": "2026-12-02"}).validate()
        self.assertEqual(Source.from_content_json(ok.to_content_json()).asr["profile"], "en-validado")
        for bad in [{"profile": "en-validado"}, {"profile": "turbo"}, {"profile": "de", "language": "en"},
                    {"language": "fr"}, {"model": "small"}, {"profile": "dev", "qualityCheckedAt": "ontem"}]:
            with self.assertRaises(ValidationError, msg=bad):
                source(asr=bad).validate()

    def test_mesma_lista_de_perfis_no_zod(self):
        ts = (store.REPO / "src" / "content" / "schemas.ts").read_text(encoding="utf-8")
        m = re.search(r"AsrProfileId = z\.enum\(\[([^\]]*)\]\)", ts)
        self.assertIsNotNone(m, "AsrProfileId não encontrado em schemas.ts")
        self.assertEqual(re.findall(r'"([^"]+)"', m.group(1)), list(asr_profiles.FICHA_PROFILES))
        m = re.search(r"AsrLanguage = z\.enum\(\[([^\]]*)\]\)", ts)
        self.assertEqual(re.findall(r'"([^"]+)"', m.group(1)), list(asr_profiles.REQUEST_LANGS))


class AmbienteDaWatch(unittest.TestCase):
    def test_deteccao_automatica_nao_passa_idioma(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "a.m4a"
            f.write_bytes(b"x")
            with mock.patch.dict(os.environ, {"WEKODA_WATCH_OUT": d, "WEKODA_WATCH_CMD": "watch", "WATCH_WHISPERX_LANGUAGE": "de"}), \
                    mock.patch.object(transcribe, "watch_dotenv_path", return_value=Path(d) / "nao-existe.env"):
                env = watch.watch_env(None, transcribe.AsrConfig("large-v3"))
                self.assertNotIn("WATCH_WHISPERX_LANGUAGE", env)  # nem a herdada do processo
                self.assertEqual(watch.watch_env("de")["WATCH_WHISPERX_LANGUAGE"], "de")
                self.assertNotIn("--sub-lang", watch.build_args(str(f), lang=None))
                self.assertIn("--sub-lang", watch.build_args(str(f), lang="en"))
                dot = Path(d) / ".env"
                dot.write_text("WATCH_ENGINE=local\nexport WATCH_WHISPERX_LANGUAGE='de'  # fixo\n", encoding="utf-8")
                with mock.patch.object(transcribe, "watch_dotenv_path", return_value=dot), self.assertRaises(RuntimeError) as cm:
                    watch.watch_env(None)
                self.assertIn(".env", str(cm.exception))

    def test_versao_da_watch_pela_pasta_do_plugin(self):
        cmd = r"C:\Python314\python.exe C:\Users\p\.claude\plugins\cache\claude-video\watch\0.3.2\skills\watch\scripts\watch.py"
        with mock.patch.dict(os.environ, {"WEKODA_WATCH_CMD": cmd}):
            self.assertEqual(watch.tool_version(), "watch 0.3.2 (pasta do plugin)")
        with mock.patch.dict(os.environ, {"WEKODA_WATCH_CMD": "watch"}):
            self.assertEqual(watch.tool_version(), "watch (versão não informada)")

    def test_tempos_de_trecho(self):
        rel = [Cue(0, 5, "a"), Cue(5, 29, "b")]
        cues, how = watch.clip_times(rel, 60, 90)
        self.assertEqual((how, cues[0].start, cues[1].end), ("relativo", 60, 89))
        self.assertEqual(watch.clip_times([Cue(60, 70, "a")], 60, 90)[1], "absoluto")
        self.assertEqual(watch.clip_times(rel, 0, 30)[1], "absoluto")
        self.assertEqual(watch.clip_times([Cue(10, 20, "a"), Cue(65, 70, "b")], 60, 90)[1], "ambíguo")

    def test_juncao_nao_mistura_idiomas_e_nao_inventa(self):
        cues = [Cue(0, 2, "Hello and welcome", "en", {"avg_logprob": -0.2}), Cue(2, 4, "to the show", "en", {"avg_logprob": -0.4}),
                Cue(4, 6, "Guten Tag", "de", {"no_speech_prob": 0.1}), Cue(6, 8, "zusammen")]
        segs = watch.segments_from_cues(cues, "p", requested="mixed", forced=None, fallback_language="de")
        self.assertEqual([(s.text, s.meta["language_detected"], s.meta["language_scope"]) for s in segs],
                         [("Hello and welcome to the show", "en", "segmento"), ("Guten Tag", "de", "segmento"),
                          ("zusammen", "de", "arquivo")])
        self.assertEqual(segs[0].meta["quality"], {"avg_logprob": -0.3})
        self.assertEqual(segs[0].meta["cues"], [[0, 2], [2, 4]])
        self.assertNotIn("quality", segs[2].meta)  # sem indicador: nada é inventado
        forcado = watch.segments_from_cues(cues, "p", requested="de", forced="de", fallback_language="de")
        self.assertEqual({s.meta["language_detected"] for s in forcado}, {"não identificado"})  # forçar não é identificar
        self.assertEqual({s.kind for s in segs + forcado}, {"asr"})


class RichWatch:
    """Watch simulada que responde a --start/--end e escreve um JSON estilo WhisperX.
    `make(start, end, env)` devolve o JSON (dict) da execução."""

    def __init__(self, make):
        self.make, self.calls = make, []

    def __call__(self, args, env, timeout):
        self.calls.append((args, {k: v for k, v in env.items() if k.startswith("WATCH_")}))
        start = float(transcribe.norm_clip(args[args.index("--start") + 1])) if "--start" in args else 0.0
        end = float(transcribe.norm_clip(args[args.index("--end") + 1])) if "--end" in args else None
        out = Path(args[args.index("--out-dir") + 1])
        (out / "result.json").write_text(json.dumps(self.make(start, end, env)), encoding="utf-8")
        return SimpleNamespace(returncode=0, stdout="", stderr="")


def wav(path: Path, seconds: int) -> Path:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(1); w.setframerate(100); w.writeframes(b"\x80" * 100 * seconds)
    return path


class CliPerfis(Base):
    def setUp(self):
        super().setUp()
        self.media = wav(self.dir / "aula.wav", 20)
        self.fake = RichWatch(lambda s, e, env: {"segments": [{"start": 0.0, "end": 2.0, "text": "Hello."},
                                                               {"start": 2.0, "end": 4.0, "text": "Welcome."}]})
        orig = watch.run
        p = mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": self.fake}))
        p.start()
        self.addCleanup(p.stop)
        p = mock.patch.object(transcribe, "watch_dotenv_path", return_value=self.dir / "sem.env")
        p.start()
        self.addCleanup(p.stop)

    def watch_(self, *argv, source="fisica-teste"):
        return self.cli("watch", str(self.media), "--source", source, *argv)

    def test_cache_por_perfil_device_e_compute_type(self):
        self.watch_("--lang", "en", "--profile", "dev")
        self.watch_("--lang", "en", "--profile", "dev")
        self.assertEqual(len(self.fake.calls), 1)  # repetir o mesmo perfil: não retranscreve
        self.watch_("--lang", "en")  # idioma en sem ficha validada → perfil en (large-v3)
        self.assertEqual(self.fake.calls[-1][1]["WATCH_WHISPERX_MODEL"], "large-v3")
        self.assertEqual(len(self.fake.calls), 2)
        store.upsert_source(self.db(), source(asr={"profile": "en-validado", "qualityCheckedAt": "2026-12-02"}))
        self.watch_()  # mesmo small/en/cpu/int8 do dev, mas outro perfil: transcreve de novo
        self.assertEqual(len(self.fake.calls), 3)
        self.watch_("--compute-type", "float32")  # mesmo perfil, outro compute type: transcreve
        self.assertEqual(len(self.fake.calls), 4)
        _, _, err = self.watch_("--compute-type", "float32")
        self.assertIn("já transcrito", err)
        self.assertEqual(len(self.fake.calls), 4)
        db = self.db()
        runs = db.execute("SELECT status, profile, model, compute_type FROM ingestion_run ORDER BY id").fetchall()
        self.assertEqual([tuple(r) for r in runs], [("ok", "dev", "small", "int8"), ("skipped", "dev", "small", "int8"),
                                                    ("ok", "en", "large-v3", "int8"), ("ok", "en-validado", "small", "int8"),
                                                    ("ok", "en-validado", "small", "float32"), ("skipped", "en-validado", "small", "float32")])
        # uma evidência ativa por (modelo, idioma, arquivo): a última de small/en; a de large-v3 convive
        provs = {r[0] for r in db.execute("SELECT DISTINCT provenance FROM segment")}
        sha = transcribe.file_sha256(self.media)[:12]
        self.assertEqual(provs, {f"watch-local:whisperx-small:en:sha-{sha}", f"watch-local:whisperx-large-v3:en:sha-{sha}"})

    def test_metadados_preservados(self):
        cmd = "py C:/x/claude-video/watch/0.3.2/skills/watch/scripts/watch.py"
        with mock.patch.dict(os.environ, {"WEKODA_WATCH_CMD": cmd}), mock.patch.object(watch, "watch_cmd", return_value=["watch"]):
            _, out, err = self.watch_("--lang", "de", "--profile", "dev")
        self.assertIn("perfil dev (cli): small/cpu/int8", err)
        r = json.loads(out)
        db = self.db()
        t = dict(db.execute("SELECT * FROM transcription").fetchone())
        self.assertEqual((t["profile"], t["model"], t["device"], t["compute_type"], t["language"], t["language_requested"]),
                         ("dev", "small", "cpu", "int8", "de", "de"))
        self.assertEqual((t["language_detected"], t["model_version"], t["tool_version"]),
                         ("não identificado", "não informado", "watch 0.3.2 (pasta do plugin)"))
        self.assertEqual((t["audio_duration_s"], t["review_status"], t["kind"], t["quality_json"]), (20.0, "unreviewed", "asr", None))
        self.assertGreater(t["wall_s"], 0)
        self.assertEqual(t["rtf"], round(t["wall_s"] / 20.0, 3))
        self.assertEqual(r["rtf"], t["rtf"])
        cfg = json.loads(t["config_json"])
        self.assertEqual((cfg["origin"]["profile"], cfg["language_mode"], cfg["passes"][0]["format"]), ("cli", "forçado", "json"))
        run = db.execute("SELECT tool_version, profile, meta_json FROM ingestion_run").fetchone()
        self.assertEqual((run["tool_version"], run["profile"]), ("watch 0.3.2 (pasta do plugin)", "dev"))
        meta = json.loads(run["meta_json"])["asr"]
        self.assertEqual((meta["model_version"], meta["language_detected"], meta["review_status"]), ("não informado", "não identificado", "unreviewed"))
        seg = db.execute("SELECT id, start_s, end_s, meta_json FROM segment").fetchone()
        self.assertEqual(json.loads(seg["meta_json"])["cues"], [[0.0, 2.0], [2.0, 4.0]])  # tempos originais das deixas
        t2 = json.loads(self.cli("trace", str(seg["id"]))[1])
        self.assertEqual((t2["review_status"], t2["profile"], t2["segment_meta"]["language_requested"]), ("unreviewed", "dev", "de"))

    def test_bilingue_sem_idioma_forcado_e_idioma_por_segmento(self):
        self.fake.make = lambda s, e, env: {
            "language": "en", "language_probability": 0.91, "model_version": "faster-whisper-large-v3@abc",
            "segments": [{"start": 0, "end": 3, "text": "Welcome to Coffee Break German.", "avg_logprob": -0.25,
                          "words": [{"word": "Welcome", "score": 0.9}, {"word": "to", "score": 0.7}]},
                         {"start": 3, "end": 6, "text": "Wie geht's?", "language": "de", "no_speech_prob": 0.02}]}
        store.upsert_source(self.db(), source(id="podcast-misto", url="https://example.org/misto", platform="podcast",
                                              language="de", discipline="german", asr={"profile": "multilingue"}))
        with mock.patch.dict(os.environ, {"WATCH_WHISPERX_LANGUAGE": "de"}):  # herdada: precisa sair
            _, out, _ = self.watch_(source="podcast-misto")
        env = self.fake.calls[0][1]
        self.assertNotIn("WATCH_WHISPERX_LANGUAGE", env)
        self.assertEqual(env["WATCH_WHISPERX_MODEL"], "large-v3")
        self.assertNotIn("--sub-lang", self.fake.calls[0][0])
        db = self.db()
        t = db.execute("SELECT * FROM transcription").fetchone()
        self.assertEqual((t["profile"], t["language"], t["language_requested"], t["language_detected"], t["model_version"]),
                         ("multilingue", "auto", "mixed", "de,en", "faster-whisper-large-v3@abc"))
        q = json.loads(t["quality_json"])
        self.assertEqual((q["avg_logprob"], q["avg_logprob_n"], q["no_speech_prob"], q["word_score_mean"], q["language_probability"]),
                         (-0.25, 1, 0.02, 0.8, 0.91))
        segs = db.execute("SELECT text, provenance, meta_json FROM segment ORDER BY start_s").fetchall()
        self.assertEqual([(json.loads(s["meta_json"])["language_detected"], json.loads(s["meta_json"])["language_scope"]) for s in segs],
                         [("en", "arquivo"), ("de", "segmento")])
        self.assertIn(":auto:sha-", segs[0]["provenance"])

    def test_por_trechos_cada_um_com_seu_idioma_e_tempos_absolutos(self):
        self.media = wav(self.dir / "ep.wav", 70)

        def make(s, e, env):  # tempos RELATIVOS ao trecho; o 2º trecho é em inglês
            self.assertNotIn("WATCH_WHISPERX_LANGUAGE", env)
            lang = "en" if s == 30 else "de"
            return {"language": lang, "segments": [{"start": 1, "end": 4, "text": f"Satz {s:g}."}]}

        self.fake.make = make
        _, out, err = self.watch_("--lang", "mixed", "--chunk-s", "30")
        self.assertEqual([(c[0][c[0].index("--start") + 1], c[0][c[0].index("--end") + 1]) for c in self.fake.calls],
                         [("0", "30"), ("30", "60"), ("60", "70")])
        db = self.db()
        segs = db.execute("SELECT start_s, end_s, text, provenance, meta_json FROM segment ORDER BY start_s").fetchall()
        self.assertEqual([(s["start_s"], s["end_s"]) for s in segs], [(1, 4), (31, 34), (61, 64)])
        self.assertEqual([(json.loads(s["meta_json"])["language_detected"], json.loads(s["meta_json"])["language_scope"]) for s in segs],
                         [("de", "trecho"), ("en", "trecho"), ("de", "trecho")])
        self.assertTrue(segs[0]["provenance"].endswith(":c30"))
        t = db.execute("SELECT chunk_s, language_detected, config_json FROM transcription").fetchone()
        self.assertEqual((t["chunk_s"], t["language_detected"]), (30, "de,en"))
        self.assertEqual([p["clip_times"] for p in json.loads(t["config_json"])["passes"]], ["absoluto", "relativo", "relativo"])
        self.assertEqual(list(self.runs.iterdir()), [])  # todas as pastas de trecho apagadas
        # o arquivo inteiro (sem trechos) é outra chave e não apaga a versão por trechos
        self.watch_("--lang", "mixed")
        self.assertEqual(len({r[0] for r in db.execute("SELECT DISTINCT provenance FROM segment")}), 2)

    def test_trechos_sem_duracao_falham_com_mensagem(self):
        self.media = self.dir / "x.m4a"
        self.media.write_bytes(b"nao e audio")
        with mock.patch.object(transcribe, "media_duration", return_value=None), self.assertRaises(SystemExit):
            self.watch_("--lang", "mixed", "--chunk-s", "30")
        f = self.db().execute("SELECT stage, message FROM ingestion_run WHERE status='failed'").fetchone()
        self.assertEqual(f["stage"], "transcribe")
        self.assertIn("duração", f["message"])

    def test_revisao_so_humana(self):
        self.watch_("--lang", "de", "--profile", "dev")
        tid = self.db().execute("SELECT id FROM transcription").fetchone()[0]
        for who in ("reviewer-agent", "Claude", "ingestion-agent"):
            with self.assertRaises(PermissionError, msg=who):
                self.cli("asr-review", str(tid), "--status", "reviewed", "--reviewer", who)
        db = self.db()
        with self.assertRaises(sqlite3.IntegrityError):  # o banco recusa "revisado" sem quem e quando
            db.execute("UPDATE transcription SET review_status='reviewed'")
        _, out, err = self.cli("asr-review", str(tid), "--status", "reviewed", "--reviewer", "paulo", "--note", "conferido 0-20 s")
        self.assertEqual(json.loads(out)["review_status"], "reviewed")
        self.assertIn("revisado ≠ validado", err)
        t = db.execute("SELECT kind, review_status, reviewed_by, reviewed_at FROM transcription").fetchone()
        self.assertEqual((t["kind"], t["review_status"], t["reviewed_by"]), ("asr", "reviewed", "paulo"))
        self.assertTrue(t["reviewed_at"])
        log = db.execute("SELECT adapter, message FROM ingestion_run WHERE adapter='asr-review'").fetchone()
        self.assertIn("unreviewed → reviewed por paulo", log["message"])
        # transcrever de novo (--force) volta para não revisado
        self.watch_("--lang", "de", "--profile", "dev", "--force")
        self.assertEqual(db.execute("SELECT review_status FROM transcription").fetchone()[0], "unreviewed")

    def test_asr_profiles_mostra_o_plano_sem_transcrever(self):
        _, out, _ = self.cli("asr-profiles", "--source", "fisica-teste")
        self.assertIn("| `multilingue` | large-v3 |", out)
        plan = json.loads(out[out.index("{"):])
        self.assertEqual((plan["profile"], plan["model"], plan["origin"]["language"]), ("en", "large-v3", "ficha (language da fonte)"))
        self.assertEqual(self.fake.calls, [])

    def test_tool_version_preenchida_sem_ferramenta_externa(self):
        f = self.dir / "n.txt"
        f.write_text("Uma nota.", encoding="utf-8")
        self.cli("text", str(f), "--source", "fisica-teste")
        self.assertEqual(self.db().execute("SELECT tool_version FROM ingestion_run").fetchone()[0], store.TOOL_VERSION)

    def test_register_copia_bloco_asr(self):
        d = self.dir / "c" / "sources"
        d.mkdir(parents=True)
        (d / "f.json").write_text(json.dumps(source(id="f-asr", url="https://example.org/f",
                                                    asr={"profile": "de", "language": "de"}).to_content_json()), encoding="utf-8")
        self.cli("register", str(d / "f.json"))
        self.assertEqual(store.source_asr(store.source_row(self.db(), "f-asr")), {"language": "de", "profile": "de"})


class RssPerfil(Base):
    FEED = b"""<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
    <item><title>Ep 2</title><guid>g2</guid><enclosure url="https://example.org/2.mp3" type="audio/mpeg"/></item>
    </channel></rss>"""

    def test_mudar_perfil_transcreve_o_episodio_de_novo(self):
        from wekoda_ingest.adapters import podcast_rss
        fake = RichWatch(lambda s, e, env: {"segments": [{"start": 0, "end": 2, "text": "Hallo."}]})
        orig = watch.run

        def download(url, dest, name):
            p = dest / f"{name}.mp3"
            p.write_bytes(url.encode())
            return p

        with mock.patch.object(podcast_rss, "fetch", return_value=self.FEED), mock.patch.object(podcast_rss, "download", side_effect=download), \
                mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})), \
                mock.patch.object(transcribe, "watch_dotenv_path", return_value=self.dir / "sem.env"):
            for prof in ("dev", "dev", "de"):
                self.cli("rss-episode", "https://example.org/feed", "--source", "fisica-teste", "--lang", "de", "--profile", prof)
        self.assertEqual([c[1]["WATCH_WHISPERX_MODEL"] for c in fake.calls], ["small", "large-v3"])
        variants = {r[0] for r in self.db().execute("SELECT variant FROM ingested_item")}
        self.assertEqual(variants, {"asr:small:de:dev:cpu:int8", "asr:large-v3:de:de:cpu:int8"})


class Migracao0004(unittest.TestCase):
    def test_preenche_tool_version_e_preserva_transcricoes(self):
        with tempfile.TemporaryDirectory() as d:
            m = Path(d) / "m"
            m.mkdir()
            for f in ("0001_init.sql", "0002_pdf_transcricao.sql", "0003_ingestao_permitida.sql"):
                shutil.copy(store.MIGRATIONS / f, m)
            db = store.connect(":memory:", migrations=m)
            db.execute("INSERT INTO source(id,url,title,platform,language,discipline,retrieved_at) VALUES ('s','https://e.org','t','podcast','de','german','x')")
            db.execute("INSERT INTO ingestion_run(source_id, adapter, status, meta_json, started_at) VALUES ('s','document-pdf','ok', ?, 'x')",
                       (json.dumps({"tool": "pdftotext version 26.09.0"}),))
            db.execute("INSERT INTO ingestion_run(source_id, adapter, status, meta_json, started_at) VALUES ('s','x','ok','{nao json','x')")
            db.execute("INSERT INTO ingestion_run(source_id, adapter, tool_version, status, started_at) VALUES ('s','watch','watch','ok','x')")
            db.execute("""INSERT INTO transcription(source_id, provenance, media_sha256, model, language, device, compute_type, engine, segments)
                          VALUES ('s','p','abc','small','de','cpu','int8','watch-local:whisperx',3)""")
            self.assertEqual(store.migrate(db), ["0004_perfis_asr.sql"])
            self.assertEqual([r[0] for r in db.execute("SELECT tool_version FROM ingestion_run ORDER BY id")],
                             ["pdftotext version 26.09.0", None, "watch"])
            t = db.execute("SELECT profile, review_status, kind, language_requested, segments FROM transcription").fetchone()
            self.assertEqual(tuple(t), ("legado", "unreviewed", "asr", "de", 3))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            db.close()


if __name__ == "__main__":
    unittest.main()
