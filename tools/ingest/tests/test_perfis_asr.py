"""Perfis de transcrição (decisão do Paulo em 2026-12-02): precedência, bilíngue, metadados, cache, trechos e revisão.
Tudo com a Watch simulada (nenhum modelo roda aqui)."""
import hashlib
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

    def test_ficha_asr_aceita_o_mesmo_que_o_zod(self):
        """Mesmos casos de tests/asr-ficha.test.ts (Vitest): os dois lados aceitam e recusam exatamente o mesmo."""
        casos = json.loads((store.REPO / "tests" / "fixtures" / "asr-ficha-casos.json").read_text(encoding="utf-8"))
        self.assertGreater(len(casos), 20)
        base = source().to_content_json()
        for c in casos:
            d = dict(base)
            if not c.get("ausente"):
                d["asr"] = c["asr"]
            try:
                Source.from_content_json(d)
                aceito = True
            except ValidationError:
                aceito = False
            self.assertEqual(aceito, c["ok"], c["nota"])
        ok = source(asr={"profile": "en-validado", "qualityCheckedAt": "2026-12-02"}).validate()
        self.assertEqual(Source.from_content_json(ok.to_content_json()).asr["profile"], "en-validado")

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

    def test_tempos_de_trecho_perto_da_borda(self):
        C = watch.classify_clip
        # trecho 30–60, deixas relativas que encostam no fim (29,3–30): relativo, não ambíguo
        rel = [Cue(0, 10, "a"), Cue(10, 29, "b"), Cue(29.3, 30, "c")]
        self.assertEqual(C(rel, 30, 60), "relativo")
        self.assertEqual([c.start for c in watch.apply_clip_times(rel, 30, "relativo")], [30, 40, 59.3])
        # trecho 120–240: deixa absoluta em 119,5 (tolerância de 1 s) junto de outras → absoluto
        self.assertEqual(C([Cue(119.5, 125, "a"), Cue(130, 200, "b")], 120, 240), "absoluto")
        # deixa relativa perto do fim (119,5 de 120 s) junto de outra no começo → relativo
        self.assertEqual(C([Cue(5, 20, "a"), Cue(119.5, 120, "b")], 120, 240), "relativo")
        # só uma deixa em 119,5–120,5: cabe nas duas leituras → ambíguo
        self.assertEqual(C([Cue(119.5, 120.5, "a")], 120, 240), "ambíguo")
        self.assertEqual(C([Cue(10, 20, "a"), Cue(65, 70, "b")], 60, 90), "ambíguo")  # em nenhuma
        self.assertEqual(C(rel, 0, 30), "neutro")
        # decisão única para todos os trechos
        self.assertEqual(watch.decide_clip_times([(rel, 0, 30), (rel, 30, 60)]), ("relativo", ["neutro", "relativo"]))
        self.assertEqual(watch.decide_clip_times([(rel, 0, 30)])[0], "absoluto")
        with self.assertRaises(watch.ClipTimesError):
            watch.decide_clip_times([(rel, 30, 60), ([Cue(119.5, 120.5, "a")], 120, 240)])
        with self.assertRaises(watch.ClipTimesError):  # um trecho relativo, outro absoluto: discordam
            watch.decide_clip_times([(rel, 30, 60), ([Cue(119.5, 125, "a"), Cue(130, 200, "b")], 120, 240)])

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

    def test_cache_pela_configuracao_efetiva(self):
        self.watch_("--lang", "en", "--profile", "dev")
        self.watch_("--lang", "en", "--profile", "dev")
        self.assertEqual(len(self.fake.calls), 1)  # repetir: não retranscreve
        # outro perfil com a MESMA configuração (small/en/cpu/int8): cache, o perfil é só metadado
        store.upsert_source(self.db(), source(asr={"profile": "en-validado", "qualityCheckedAt": "2026-12-02"}))
        _, _, err = self.watch_()
        self.assertIn("já transcrito com a mesma configuração", err)
        _, _, err = self.watch_("--lang", "en", "--model", "small")  # manual com a mesma configuração: cache
        self.assertIn("já transcrito", err)
        self.assertEqual(len(self.fake.calls), 1)
        self.watch_("--profile", "en")  # large-v3: outra configuração
        self.watch_("--compute-type", "float32")  # outro compute type
        self.watch_("--batch-size", "4")  # outro batch size
        self.assertEqual(len(self.fake.calls), 4)
        self.assertEqual(self.fake.calls[-1][1]["WATCH_WHISPERX_BATCH_SIZE"], "4")
        # versão da Watch: conhecida e diferente transcreve; desconhecida casa com qualquer uma
        for cmd, n in [("py C:/p/claude-video/watch/0.3.2/skills/watch/scripts/watch.py", 5),
                       ("py C:/p/claude-video/watch/0.3.2/skills/watch/scripts/watch.py", 5),
                       ("py C:/p/claude-video/watch/0.4.0/skills/watch/scripts/watch.py", 6), ("watch", 6)]:
            with mock.patch.dict(os.environ, {"WEKODA_WATCH_CMD": cmd}), mock.patch.object(watch, "watch_cmd", return_value=["watch"]):
                self.watch_("--profile", "dev", "--lang", "en")
            self.assertEqual(len(self.fake.calls), n, cmd)
        db = self.db()
        runs = db.execute("SELECT status, profile, model FROM ingestion_run ORDER BY id").fetchall()
        self.assertEqual([r["status"] for r in runs], ["ok", "skipped", "skipped", "skipped", "ok", "ok", "ok", "ok", "skipped", "ok", "skipped"])
        self.assertEqual((runs[2]["profile"], runs[3]["profile"]), ("en-validado", "manual"))
        provs = {r[0] for r in db.execute("SELECT DISTINCT provenance FROM segment")}
        sha = transcribe.file_sha256(self.media)[:12]
        self.assertEqual(provs, {f"watch-local:whisperx-small:en:sha-{sha}", f"watch-local:whisperx-large-v3:en:sha-{sha}"})

    def test_idioma_forcado_nao_grava_probabilidade_de_idioma(self):
        self.fake.make = lambda s, e, env: {"language": "de", "language_probability": 0.99, "segments": [
            {"start": 0, "end": 2, "text": "Hallo.", "avg_logprob": -0.1}]}
        self.watch_("--lang", "de", "--profile", "dev")
        q = json.loads(self.db().execute("SELECT quality_json FROM transcription").fetchone()[0])
        self.assertEqual(q, {"avg_logprob": -0.1})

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
        # o comando falso termina em menos de 0,5 ms e wall_s é arredondado a 3 casas: 0.0 é um valor válido aqui
        self.assertIsNotNone(t["wall_s"])
        self.assertGreaterEqual(t["wall_s"], 0)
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
        cfg = json.loads(t["config_json"])
        self.assertEqual((cfg["clip_times"], [p["clip_times"] for p in cfg["passes"]]), ("relativo", ["neutro", "relativo", "relativo"]))
        self.assertEqual(list(self.runs.iterdir()), [])  # todas as pastas de trecho apagadas
        # o arquivo inteiro (sem trechos) é outra chave e não apaga a versão por trechos
        self.watch_("--lang", "mixed")
        self.assertEqual(len({r[0] for r in db.execute("SELECT DISTINCT provenance FROM segment")}), 2)

    def test_trechos_com_tempos_perto_da_borda(self):
        self.media = wav(self.dir / "aula-longa.wav", 240)
        # tempos relativos encostando no fim de cada trecho de 120 s
        self.fake.make = lambda s, e, env: {"segments": [{"start": 5, "end": 20, "text": f"A{s:g}."},
                                                          {"start": 119.5, "end": 120, "text": f"B{s:g}."}]}
        self.watch_("--lang", "de", "--profile", "dev", "--chunk-s", "120")
        starts = [r[0] for r in self.db().execute("SELECT start_s FROM segment ORDER BY start_s")]
        self.assertEqual(starts, [5, 119.5, 125, 239.5])

    def test_trechos_ambiguos_ou_discordantes_falham_sem_gravar(self):
        self.media = wav(self.dir / "aula-longa.wav", 240)
        casos = {
            # 2º trecho só com uma deixa em 119,5–120,5: cabe nas duas leituras
            "ambíguo": lambda s, e, env: {"segments": [{"start": 119.5 if s else 3, "end": 120.5 if s else 9, "text": "x."}]},
            # 1º trecho (0) neutro; 2º relativo; 3º absoluto → discordam
            "discordam": lambda s, e, env: {"segments": [{"start": {0: 1, 60: 2, 120: 125, 180: 185}[s], "end": {0: 5, 60: 9, 120: 130, 180: 190}[s], "text": "y."}]},
        }
        for nome, make in casos.items():
            self.fake.make = make
            size = "120" if nome == "ambíguo" else "60"
            with self.assertRaises(SystemExit, msg=nome):
                self.watch_("--lang", "de", "--profile", "dev", "--chunk-s", size)
            db = self.db()
            self.assertEqual(db.execute("SELECT COUNT(*) FROM segment").fetchone()[0], 0, nome)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM transcription").fetchone()[0], 0, nome)
            f = db.execute("SELECT stage, message FROM ingestion_run WHERE status='failed' ORDER BY id DESC").fetchone()
            self.assertEqual(f["stage"], "parse", nome)
            self.assertIn("nada foi gravado", f["message"])
        self.assertEqual(list(self.runs.iterdir()), [])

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
        # transcrever de novo (--force) volta para não revisado, mas a revisão anterior fica registrada e há aviso
        _, _, err = self.watch_("--lang", "de", "--profile", "dev", "--force")
        self.assertEqual(db.execute("SELECT review_status FROM transcription").fetchone()[0], "unreviewed")
        self.assertIn("tinha revisão humana (reviewed por paulo", err)
        arq = db.execute("SELECT stage, message, meta_json FROM ingestion_run WHERE adapter='asr-review' AND stage='archive'").fetchone()
        self.assertIn("revisão anterior arquivada", arq["message"])
        self.assertEqual(json.loads(arq["meta_json"])["archived_review"]["review_note"], "conferido 0-20 s")

    def test_revisao_e_registro_na_mesma_transacao(self):
        self.watch_("--lang", "de", "--profile", "dev")
        db = self.db()
        tid = db.execute("SELECT id FROM transcription").fetchone()[0]
        with mock.patch.object(store, "log_run", side_effect=RuntimeError("falha simulada no registro")), self.assertRaises(RuntimeError):
            store.review_transcription(db, tid, "reviewed", "paulo")
        self.assertEqual(db.execute("SELECT review_status FROM transcription").fetchone()[0], "unreviewed")  # desfeito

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

    def _rss(self, fake, *profiles):
        from wekoda_ingest.adapters import podcast_rss
        orig = watch.run
        self.downloads = []

        def download(url, dest, name):
            self.downloads.append(url)
            p = dest / f"{name}.mp3"
            p.write_bytes(url.encode())
            return p

        outs = []
        with mock.patch.object(podcast_rss, "fetch", return_value=self.FEED), mock.patch.object(podcast_rss, "download", side_effect=download), \
                mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": fake})), \
                mock.patch.object(transcribe, "watch_dotenv_path", return_value=self.dir / "sem.env"):
            for prof in profiles:
                args = ["--profile", prof] if prof != "manual" else ["--model", "large-v3"]
                outs.append(self.cli("rss-episode", "https://example.org/feed", "--source", "fisica-teste", "--lang", "de", *args))
        return outs

    def test_variante_pela_configuracao_efetiva(self):
        fake = RichWatch(lambda s, e, env: {"segments": [{"start": 0, "end": 2, "text": "Hallo."}]})
        outs = self._rss(fake, "dev", "dev", "de", "manual")
        self.assertEqual([c[1]["WATCH_WHISPERX_MODEL"] for c in fake.calls], ["small", "large-v3"])
        self.assertIn("já ingerido", outs[3][2])  # --model large-v3 --lang de = perfil de
        variants = {r[0] for r in self.db().execute("SELECT variant FROM ingested_item")}
        self.assertEqual(variants, {"asr:small:de", "asr:large-v3:de"})  # mesmo formato de antes da 0004


def _legacy_db(path: Path, media_sha: str | None = None) -> dict:
    """Banco com as migrações 0001–0003 e dados como os do PC antes da 0004: episódio do Coffee Break transcrito
    com large-v3/de/cpu/int8 (ingested_item 'asr:large-v3:de') e, opcionalmente, um arquivo local transcrito."""
    m = path.parent / "m3"
    m.mkdir(exist_ok=True)
    for f in ("0001_init.sql", "0002_pdf_transcricao.sql", "0003_ingestao_permitida.sql"):
        shutil.copy(store.MIGRATIONS / f, m)
    db = store.connect(path, migrations=m)
    db.execute("""INSERT INTO source(id,url,title,platform,language,discipline,license,usage_mode,retrieved_at,rights_checked_at,ingest)
                  VALUES ('cbg','https://example.org/feed','CBG','podcast','de','german','©','link-only','2026-12-01','2026-12-01','allowed')""")
    feed, guid = "https://example.org/feed", "g2"
    ep_key = hashlib.sha1(guid.encode()).hexdigest()[:12]
    item_key = f"rss:{hashlib.sha1(feed.encode()).hexdigest()[:12]}:{hashlib.sha1(guid.encode()).hexdigest()}"
    ep_prov = f"watch-local:whisperx-large-v3:de:ep-{ep_key}"
    db.execute("""INSERT INTO ingestion_run(id, source_id, adapter, tool_version, status, model, device, compute_type, started_at)
                  VALUES (1,'cbg','podcast_rss','watch','ok','large-v3','cpu','int8','2026-12-01T10:00:00Z')""")
    db.execute("INSERT INTO segment(source_id,kind,start_s,end_s,text,provenance,run_id) VALUES ('cbg','asr',0,30,'Hallo.',?,1)", (ep_prov,))
    db.execute("""INSERT INTO transcription(source_id, provenance, run_id, media_sha256, media_bytes, model, language, device, compute_type, engine, segments, wall_s)
                  VALUES ('cbg', ?, 1, 'sha-do-episodio', 1000, 'large-v3', 'de', 'cpu', 'int8', 'watch-local:whisperx', 1, 900.0)""", (ep_prov,))
    db.execute("""INSERT INTO ingested_item(item_key, variant, source_id, provenance, adapter, input_ref, run_id)
                  VALUES (?, 'asr:large-v3:de', 'cbg', ?, 'podcast_rss+watch', 'g2', 1)""", (item_key, ep_prov))
    if media_sha:
        prov = f"watch-local:whisperx-large-v3:de:sha-{media_sha[:12]}"
        db.execute("""INSERT INTO ingestion_run(id, source_id, adapter, tool_version, status, model, device, compute_type, started_at)
                      VALUES (2,'cbg','watch','watch','ok','large-v3','cpu','int8','2026-12-01T11:00:00Z')""")
        db.execute("INSERT INTO segment(source_id,kind,start_s,end_s,text,provenance,run_id) VALUES ('cbg','asr',0,30,'Guten Tag.',?,2)", (prov,))
        db.execute("""INSERT INTO transcription(source_id, provenance, run_id, media_sha256, media_bytes, model, language, device, compute_type, engine, segments, wall_s)
                      VALUES ('cbg', ?, 2, ?, 10, 'large-v3', 'de', 'cpu', 'int8', 'watch-local:whisperx', 1, 30.0)""", (prov, media_sha))
    db.close()
    return {"item_key": item_key, "ep_prov": ep_prov}


class Legado(Base):
    """Dados gravados antes da 0004 continuam valendo como cache depois de aplicá-la (o PC ainda não aplicou)."""

    def setUp(self):
        super().setUp()
        self.media = self.dir / "aula.m4a"
        self.media.write_bytes(b"audio-legado")
        self.dbpath = str(self.dir / "legado.db")
        self.legacy = _legacy_db(Path(self.dbpath), transcribe.file_sha256(self.media))
        self.fake = RichWatch(lambda s, e, env: {"segments": [{"start": 0, "end": 2, "text": "Neu."}]})

    def test_migracao_mantem_cache_e_episodio(self):
        db = self.db()  # aplica a 0004
        self.assertIn("0004_perfis_asr.sql", [r[0] for r in db.execute("SELECT name FROM _migration")])
        t = db.execute("SELECT profile, batch_size, watch_version, review_status FROM transcription ORDER BY id").fetchall()
        self.assertEqual([tuple(r) for r in t], [("legado", 0, "", "unreviewed")] * 2)
        key = dict(media_sha256="sha-do-episodio", model="large-v3", language="de", clip_start="", clip_end="",
                   device="cpu", compute_type="int8", chunk_s=0, batch_size=0, watch_version="0.3.2")
        self.assertEqual(len(store.find_transcription(db, key)), 1)  # perfil de (versão conhecida) acha o legado
        self.assertEqual(len(store.find_transcription(db, {**key, "compute_type": "float32"})), 0)
        orig = watch.run
        with mock.patch.object(watch, "run", side_effect=lambda *a, **kw: orig(*a, **{**kw, "executor": self.fake})), \
                mock.patch.object(transcribe, "watch_dotenv_path", return_value=self.dir / "sem.env"):
            for args in (["--lang", "de"], ["--profile", "de"], ["--lang", "de", "--model", "large-v3"]):
                _, _, err = self.cli("watch", str(self.media), "--source", "cbg", *args)
                self.assertIn("já transcrito com a mesma configuração", err, args)
            self.assertEqual(self.fake.calls, [])
            self.cli("watch", str(self.media), "--source", "cbg", "--profile", "dev", "--lang", "de")  # small: transcreve
            self.assertEqual(len(self.fake.calls), 1)

    def test_episodio_legado_nao_e_baixado_de_novo(self):
        rss = RssPerfil._rss
        outs = rss(SimpleNamespace(dir=self.dir, FEED=RssPerfil.FEED, cli=lambda *a: self.cli(*[("cbg" if x == "fisica-teste" else x) for x in a])),
                   self.fake, "de", "manual")
        self.assertEqual(self.fake.calls, [])
        for _, _, err in outs:
            self.assertIn("já ingerido (asr:large-v3:de", err)
        runs = self.db().execute("SELECT status, profile FROM ingestion_run WHERE adapter='podcast_rss' AND id > 2").fetchall()
        self.assertEqual([tuple(r) for r in runs], [("skipped", "de"), ("skipped", "manual")])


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
            t = db.execute("SELECT profile, review_status, kind, language_requested, segments, batch_size, watch_version FROM transcription").fetchone()
            self.assertEqual(tuple(t), ("legado", "unreviewed", "asr", "de", 3, 0, ""))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            db.close()


if __name__ == "__main__":
    unittest.main()
