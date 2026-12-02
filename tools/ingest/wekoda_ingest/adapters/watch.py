"""Wrapper da skill Watch (curadoria) com as regras do projeto embutidas.

Sempre: `--engine local` (nada vai para APIs), `--out-dir` na pasta descartável (D:\\ClaudeWatch\\runs),
1ª passada `--detail transcript`. Nunca cookies. A Watch só recebe arquivos locais: o download oficial
(feed RSS, arquivo oferecido pelo autor) acontece antes, fora dela (ADR-0013). URLs, inclusive do YouTube,
são recusadas.

O leitor abaixo aceita JSON de segmentos (start/end/text, como o WhisperX; preferido porque pode trazer idioma,
indicadores de qualidade e versão), .vtt/.srt e Markdown com marcas [hh:mm:ss]. Modelo, device e compute type vão
pelas variáveis WATCH_WHISPERX_* (ver transcribe.py); o que sai daqui é sempre transcrição gerada (kind='asr'),
nunca legenda oficial nem evidência validada. Nada que a saída não traga é inventado: idioma ausente vira
"não identificado", versão ausente "não informado", indicador de qualidade ausente fica de fora.
"""
from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import tempfile
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path

from ..model import Segment
from ..transcribe import GENERATED_KIND, WATCH_ENV, AsrConfig, dotenv_language
from . import subtitle

NOT_IDENTIFIED = "não identificado"
NOT_REPORTED = "não informado"
# Indicadores de qualidade por segmento que o faster-whisper/WhisperX PODE trazer (só gravados se vierem).
QUALITY_KEYS = ("avg_logprob", "no_speech_prob", "compression_ratio")
# Versões que a saída PODE trazer no topo do JSON (nomes possíveis; nenhum conferido na saída da Watch 0.3.2).
VERSION_KEYS = ("model_version", "model_revision", "whisperx_version", "faster_whisper_version", "watch_version")

YOUTUBE_HOSTS = ("youtube.com", "youtu.be", "youtube-nocookie.com", "googlevideo.com")
URLISH = re.compile(r"^[a-z][a-z0-9+.-]*://", re.I)
TIMEOUT_S = int(os.environ.get("WEKODA_WATCH_TIMEOUT_S", str(4 * 3600)))
FORBIDDEN_PREFIXES = ("--cook", "--engine", "--out", "--user", "--pass", "--netrc", "--config", "-o")


def watch_cmd() -> list[str]:
    cmd = shlex.split(os.environ.get("WEKODA_WATCH_CMD", "watch"), posix=os.name != "nt")
    # No Windows, .cmd/.bat passam os argumentos pelo cmd.exe, que interpreta & | ^: só executável direto.
    if cmd and cmd[0].lower().endswith((".cmd", ".bat")):
        raise PermissionError("WEKODA_WATCH_CMD precisa apontar para um executável (.exe ou script Python), não .cmd/.bat")
    return cmd


def out_root() -> Path:
    return Path(os.environ.get("WEKODA_WATCH_OUT", r"D:\ClaudeWatch\runs"))


def watch_version() -> str:
    """Versão da Watch tirada da pasta do plugin no WEKODA_WATCH_CMD (ex.: .../claude-video/watch/0.3.2/skills/...),
    ou '' se não der para saber (a Watch não informa a versão na saída). Entra na chave de cache como curinga."""
    m = re.search(r"[\\/]watch[\\/](\d+(?:\.\d+)+)[\\/]", os.environ.get("WEKODA_WATCH_CMD", ""))
    return m.group(1) if m else ""


def tool_version() -> str:
    """Versão da Watch para `ingestion_run.tool_version` (ver watch_version)."""
    v = watch_version()
    return f"watch {v} (pasta do plugin)" if v else "watch (versão não informada)"


def build_args(target: str, *, lang: str | None, detail: str = "transcript", start: str | None = None, end: str | None = None,
               timestamps: str | None = None, resolution: int | None = None, extra: list[str] | None = None,
               out_dir: Path | None = None) -> list[str]:
    for a in extra or []:
        opt = a.split("=")[0].lower()
        # compara por prefixo: abreviações como --cookie, --user e --out também são recusadas
        if any(opt.startswith(p) for p in FORBIDDEN_PREFIXES):
            raise PermissionError(f"opção não permitida no Wekoda: {a}")
    if target.startswith("-"):
        raise PermissionError("o alvo da Watch não pode começar com '-'")
    if URLISH.match(target) or target.startswith("//"):
        host = (urllib.parse.urlparse(target if "://" in target else "https:" + target).hostname or "").lower()
        if any(host == h or host.endswith("." + h) for h in YOUTUBE_HOSTS):
            raise PermissionError(
                "URL do YouTube bloqueada: os Termos do YouTube proíbem download e acesso automatizado sem permissão. "
                "Registre a fonte só como link (ver docs/INGESTION.md).")
        raise PermissionError("A Watch só recebe arquivo local: baixe antes o arquivo oficial (rss-episode faz isso para podcasts).")
    if not Path(target).is_file():
        raise FileNotFoundError(f"arquivo não encontrado: {target}")
    if lang is not None and lang not in {"de", "en", "pt"}:
        raise ValueError("lang precisa ser de, en, pt ou None (detecção automática)")
    args = watch_cmd() + [target, "--engine", "local", "--out-dir", str(out_dir or out_root()), "--detail", detail]
    if lang is not None:  # detecção automática: nenhum idioma de legenda forçado
        args += ["--sub-lang", lang]
    if start:
        args += ["--start", start]
    if end:
        args += ["--end", end]
    if timestamps:
        args += ["--timestamps", timestamps]
    if resolution:
        args += ["--resolution", str(resolution)]
    return args + list(extra or [])


def new_run_dir(prefix: str = "run") -> Path:
    """Pasta exclusiva desta execução dentro de out_root(): execuções simultâneas não se misturam."""
    root = out_root()
    root.mkdir(parents=True, exist_ok=True)
    return Path(tempfile.mkdtemp(prefix=f"{prefix}-", dir=root))


def default_executor(args: list[str], env: dict[str, str], timeout: float):
    """Roda o processo sem shell e devolve algo com returncode/stdout/stderr (subprocess.CompletedProcess)."""
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=timeout)  # noqa: S603


def watch_env(lang: str | None, asr: AsrConfig | None = None) -> dict[str, str]:
    """Ambiente do processo da Watch: motor local, modelo/device/compute type e idioma (forçado; ou nenhum com
    `lang=None`, detecção automática). HF_HOME, TORCH_HOME, REQUESTS_CA_BUNDLE e SSL_CERT_FILE do processo atual
    seguem junto (só neste processo). Na detecção automática a variável de idioma herdada é retirada, e o .env da
    Watch não pode defini-la (senão a Watch forçaria aquele idioma sem ninguém ver)."""
    base = dict(os.environ)
    if lang is None:
        base.pop(WATCH_ENV["language"], None)
        dot = dotenv_language()
        if dot:
            raise RuntimeError(f"detecção automática impossível: ~/.config/watch/.env define {WATCH_ENV['language']}={dot}, "
                               "que a Watch usaria no lugar. Tire a linha do .env (o idioma forçado vai por --lang)")
    return {**base, "WATCH_ENGINE": "local", **(asr or AsrConfig()).validate().watch_env(lang)}


def run(target: str, *, lang: str | None, asr: AsrConfig | None = None, executor=None, **kw) -> tuple[Path, str]:
    """Executa a Watch numa pasta própria e devolve (pasta da execução, saída de texto).
    Em erro ou tempo esgotado, apaga a pasta antes de propagar a exceção.
    `executor(args, env, timeout)` permite medir (benchmark) ou simular (testes) a execução."""
    run_dir = new_run_dir("watch")
    try:
        # A lista de argumentos vai direto ao processo (sem shell); o alvo é um arquivo local já conferido.
        args = build_args(target, lang=lang, out_dir=run_dir, **kw)
        res = (executor or default_executor)(args, watch_env(lang, asr), TIMEOUT_S)
        if res.returncode != 0:
            raise RuntimeError(f"watch saiu com código {res.returncode}: {res.stderr[-1500:]}")
    except subprocess.TimeoutExpired as e:
        cleanup(run_dir)
        raise RuntimeError(f"watch passou de {TIMEOUT_S}s e foi interrompida") from e
    except BaseException:
        cleanup(run_dir)
        raise
    return run_dir, res.stdout


@dataclass
class Cue:
    """Deixa bruta da transcrição, com o que a saída trouxer: idioma do segmento e indicadores de qualidade."""
    start: float
    end: float
    text: str
    language: str | None = None   # idioma informado PARA ESTE segmento; None = não veio
    quality: dict = field(default_factory=dict)

    def as_tuple(self) -> tuple[float, float, str]:
        return (self.start, self.end, self.text)


@dataclass
class Transcript:
    cues: list[Cue]
    format: str                    # json | vtt | srt | md | stdout
    info: dict = field(default_factory=dict)  # topo do JSON: language, language_probability, versões (se vierem)


def read_transcript(run_dir: Path | None, stdout: str) -> Transcript:
    """Transcrição da pasta da execução (ou da saída de texto). JSON primeiro (pode trazer idioma, qualidade e
    versão), depois .vtt/.srt, depois Markdown com marcas de tempo. O formato lido fica registrado."""
    candidates = sorted(run_dir.rglob("*"), key=lambda p: (p.suffix, p.name)) if run_dir else []
    for p in candidates:
        if p.suffix.lower() == ".json":
            t = _json_transcript(p)
            if t:
                return t
    for p in candidates:
        if p.suffix.lower() in {".vtt", ".srt"}:
            cues = subtitle.parse_cues(p.read_text(encoding="utf-8", errors="replace"))
            if cues:
                return Transcript([Cue(s, e, t) for s, e, t in cues], p.suffix.lower()[1:])
    texts = [("md", p.read_text(encoding="utf-8", errors="replace")) for p in candidates if p.suffix.lower() in {".md", ".txt"}]
    for fmt, t in texts + [("stdout", stdout)]:
        cues = _marked_cues(t)
        if cues:
            return Transcript([Cue(s, e, x) for s, e, x in cues], fmt)
    raise RuntimeError("não achei transcrição na saída da Watch (formato não reconhecido; conferir a versão instalada)")


def output_cues(run_dir: Path | None, stdout: str) -> list[tuple[float, float, str]]:
    """Deixas brutas (início, fim, texto) da transcrição, sem juntar em janelas (o benchmark mede o tempo delas)."""
    return [c.as_tuple() for c in read_transcript(run_dir, stdout).cues]


def segments_from_cues(cues: list[Cue], provenance: str, *, requested: str, forced: str | None,
                       fallback_language: str | None = None, fallback_scope: str = "arquivo",
                       window_s: float = 30.0) -> list[Segment]:
    """Junta as deixas em janelas de ~30 s (mesma regra de subtitle.merge) SEM misturar idiomas: troca de idioma
    fecha a janela. Cada segmento guarda em `meta` o idioma pedido, o forçado e o identificado (com o escopo), os
    tempos originais das deixas e os indicadores de qualidade que vieram. Sempre kind='asr'.

    Idioma identificado: com idioma forçado, sempre "não identificado" (forçar não é identificar: o que a saída
    repetir é o próprio idioma pedido). Sem idioma forçado: o do segmento, se a saída trouxe; senão
    `fallback_language` (o que o WhisperX detectou no trecho ou no arquivo); senão "não identificado"."""
    def lang_of(c: Cue) -> tuple[str, str]:
        if forced is not None:
            return NOT_IDENTIFIED, "idioma forçado"
        if c.language:
            return c.language, "segmento"
        if fallback_language:
            return fallback_language, fallback_scope
        return NOT_IDENTIFIED, "nenhum"

    groups: list[list[Cue]] = []
    for c in cues:
        if groups:
            cur = groups[-1]
            text = " ".join(x.text for x in cur)
            too_long = c.end - cur[0].start > window_s
            sentence_end = re.search(r"[.!?…]['\"»“]?$", text) is not None
            if lang_of(c) == lang_of(cur[-1]) and not (too_long or (sentence_end and c.end - cur[0].start > window_s / 2)):
                cur.append(c)
                continue
        groups.append([c])
    out = []
    for g in groups:
        lang, scope = lang_of(g[0])
        meta = {"language_requested": requested, "language_forced": forced, "language_detected": lang,
                "language_scope": scope, "cues": [[round(c.start, 3), round(c.end, 3)] for c in g]}
        q = aggregate_quality(g)
        if q:
            meta["quality"] = q
        start = round(g[0].start, 3)
        out.append(Segment(kind=GENERATED_KIND, start_s=start, end_s=round(max(max(c.end for c in g), start), 3),
                           text=" ".join(c.text for c in g), provenance=provenance, meta=meta).validate())
    return out


def aggregate_quality(cues: list[Cue]) -> dict:
    """Média de avg_logprob e de word_score_mean; máximo de no_speech_prob e de compression_ratio. Só o que veio;
    `<chave>_n` diz em quantas deixas havia o indicador quando não estava em todas."""
    out: dict = {}
    for k, how in (("avg_logprob", "mean"), ("no_speech_prob", "max"), ("compression_ratio", "max"), ("word_score_mean", "mean")):
        vals = [c.quality[k] for c in cues if k in c.quality]
        if vals:
            out[k] = round(sum(vals) / len(vals) if how == "mean" else max(vals), 4)
            if len(vals) < len(cues):
                out[k + "_n"] = len(vals)
    return out


def parse_output(run_dir: Path | None, stdout: str, provenance: str, *, requested: str | None = None,
                 forced: str | None = None) -> list[Segment]:
    """Procura a transcrição na pasta da execução (ou na saída de texto) e junta em janelas de ~30 s.
    O que a Watch local produz é transcrição gerada (WhisperX): sempre kind='asr', qualquer que seja o modelo."""
    t = read_transcript(run_dir, stdout)
    return segments_from_cues(t.cues, provenance, requested=requested or forced or NOT_IDENTIFIED, forced=forced,
                              fallback_language=t.info.get("language"))


def classify_clip(cues: list[Cue], start: float, end: float | None, tol: float = 1.0) -> str:
    """Como a saída de UM trecho (--start/--end) conta o tempo. A Watch pode devolver tempos do arquivo (absolutos)
    ou contados do início do trecho (relativos); o que a 0.3.2 faz NÃO foi verificado. Pelos dados:
    - 'neutro': trecho começa em 0 (ou não há deixas): as duas leituras dão o mesmo;
    - 'absoluto': todas as deixas cabem em [start, end] e não em [0, end - start];
    - 'relativo': todas cabem em [0, end - start] e não em [start, end];
    - 'ambíguo': cabem nas duas (ex.: só uma deixa perto da borda) ou em nenhuma.
    Tolerância `tol` (1 s) nas bordas. Sem `end` (duração desconhecida): todas a partir de `start` = absoluto
    presumido; todas antes = relativo; misturado = ambíguo."""
    if not cues or start <= 0:
        return "neutro"
    if end is None:
        if all(c.start >= start - tol for c in cues):
            return "absoluto"
        return "relativo" if all(c.start < start - tol for c in cues) else "ambíguo"
    fits_abs = all(c.start >= start - tol and c.end <= end + tol for c in cues)
    fits_rel = all(c.start >= -tol and c.end <= (end - start) + tol for c in cues)
    if fits_abs and not fits_rel:
        return "absoluto"
    if fits_rel and not fits_abs:
        return "relativo"
    return "ambíguo"


class ClipTimesError(RuntimeError):
    """Não dá para saber se os tempos dos trechos são absolutos ou relativos: nada é gravado."""


def decide_clip_times(passes: list[tuple[list[Cue], float, float | None]]) -> tuple[str, list[str]]:
    """Decide UMA vez para todos os trechos (`passes` = [(deixas, início, fim)]): todos os trechos que permitem
    decidir precisam concordar. Ambíguo ou discordante: ClipTimesError (quem chama não grava segmentos nem cache).
    Devolve (decisão, classificação de cada trecho)."""
    each = [classify_clip(c, s, e) for c, s, e in passes]
    decided = {x for x in each if x != "neutro"}
    detail = ", ".join(f"{s:g}-{'fim' if e is None else f'{e:g}'}: {x}" for (_, s, e), x in zip(passes, each))
    if "ambíguo" in decided:
        raise ClipTimesError(f"tempos dos trechos ambíguos (absolutos × relativos), nada foi gravado [{detail}]. "
                             "Confira a saída da Watch com --keep e rode de novo sem --start/--chunk-s ou com outro tamanho")
    if len(decided) > 1:
        raise ClipTimesError(f"trechos discordam sobre os tempos (absolutos × relativos), nada foi gravado [{detail}]")
    return (decided.pop() if decided else "absoluto"), each


def apply_clip_times(cues: list[Cue], start: float, mode: str) -> list[Cue]:
    """Leva as deixas para o relógio do arquivo: soma `start` se os tempos são relativos."""
    if mode != "relativo" or start <= 0:
        return cues
    return [Cue(c.start + start, c.end + start, c.text, c.language, dict(c.quality)) for c in cues]


def _num(v) -> float | None:
    if isinstance(v, bool):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f == f else None  # NaN fica de fora


def _json_transcript(path: Path) -> Transcript | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    items = data.get("segments") if isinstance(data, dict) else data
    if not isinstance(items, list):
        return None
    cues = []
    for it in items:
        if not (isinstance(it, dict) and "text" in it and "start" in it):
            continue
        s = _num(it["start"])
        if s is None:
            continue
        e = _num(it.get("end", s))
        e = s if e is None else e
        text = str(it["text"]).strip()
        if not text:
            continue
        q = {k: v for k in QUALITY_KEYS if (v := _num(it.get(k))) is not None}
        words = it.get("words") if isinstance(it.get("words"), list) else []
        scores = [x for w in words if isinstance(w, dict) and (x := _num(w.get("score"))) is not None]
        if scores:
            q["word_score_mean"] = round(sum(scores) / len(scores), 4)
        lang = it.get("language")
        cues.append(Cue(s, max(e, s), text, lang if isinstance(lang, str) and lang.strip() else None, q))
    if not cues:
        return None
    info: dict = {}
    if isinstance(data, dict):
        if isinstance(data.get("language"), str) and data["language"].strip():
            info["language"] = data["language"].strip()
        if (lp := _num(data.get("language_probability"))) is not None:
            info["language_probability"] = lp
        for k in VERSION_KEYS + ("model",):
            v = data.get(k)
            if isinstance(v, (str, int, float)) and not isinstance(v, bool) and str(v).strip():
                info[k] = str(v).strip()
    return Transcript(cues, "json", info)


MARK = re.compile(r"^\s*[-*]?\s*\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?)\]?\s*[-–:]?\s*(.+)$")


def _secs(t: str) -> float:
    parts = [float(x) for x in t.split(":")]
    s = 0.0
    for p in parts:
        s = s * 60 + p
    return s


def _marked_cues(text: str) -> list[tuple[float, float, str]]:
    cues = []
    for line in text.splitlines():
        m = MARK.match(line)
        if m and len(m.group(2).strip()) > 1:
            cues.append([_secs(m.group(1)), None, m.group(2).strip()])
    if len(cues) < 2:
        return []
    for i, c in enumerate(cues):
        c[1] = max(cues[i + 1][0] if i + 1 < len(cues) else c[0], c[0])
    return [tuple(c) for c in cues]


def cleanup(run_dir: Path | None) -> int:
    """Apaga a pasta da execução (mídia e quadros). Só dentro de out_root()."""
    if not run_dir:
        return 0
    root = out_root().resolve()
    rd = run_dir.resolve()
    if root not in rd.parents:
        raise PermissionError(f"recusado: {rd} não está dentro de {root}")
    size = sum(p.stat().st_size for p in rd.rglob("*") if p.is_file())
    shutil.rmtree(rd)
    return size
