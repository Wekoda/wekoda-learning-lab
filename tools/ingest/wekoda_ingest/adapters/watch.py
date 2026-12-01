"""Wrapper da skill Watch (curadoria) com as regras do projeto embutidas.

Sempre: `--engine local` (nada vai para APIs), `--out-dir` na pasta descartável (D:\\ClaudeWatch\\runs),
1ª passada `--detail transcript`. Nunca cookies. A Watch só recebe arquivos locais: o download oficial
(feed RSS, arquivo oferecido pelo autor) acontece antes, fora dela (ADR-0013). URLs, inclusive do YouTube,
são recusadas.

O leitor abaixo aceita .vtt/.srt, JSON de segmentos (start/end/text, como o WhisperX) e Markdown com marcas
[hh:mm:ss]. Modelo, device e compute type vão pelas variáveis WATCH_WHISPERX_* (ver transcribe.py); o que sai
daqui é sempre transcrição gerada (kind='asr'), nunca legenda oficial nem evidência validada.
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
from pathlib import Path

from ..model import Segment
from ..transcribe import GENERATED_KIND, AsrConfig
from . import subtitle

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


def build_args(target: str, *, lang: str, detail: str = "transcript", start: str | None = None, end: str | None = None,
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
    if lang not in {"de", "en", "pt"}:
        raise ValueError("lang precisa ser de, en ou pt")
    args = watch_cmd() + [target, "--engine", "local", "--out-dir", str(out_dir or out_root()), "--detail", detail, "--sub-lang", lang]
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


def watch_env(lang: str, asr: AsrConfig | None = None) -> dict[str, str]:
    """Ambiente do processo da Watch: motor local, idioma sempre explícito e modelo/device/compute type.
    HF_HOME, TORCH_HOME, REQUESTS_CA_BUNDLE e SSL_CERT_FILE do processo atual seguem junto (só neste processo)."""
    return {**os.environ, "WATCH_ENGINE": "local", **(asr or AsrConfig()).validate().watch_env(lang)}


def run(target: str, *, lang: str, asr: AsrConfig | None = None, executor=None, **kw) -> tuple[Path, str]:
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


def output_cues(run_dir: Path | None, stdout: str) -> list[tuple[float, float, str]]:
    """Deixas brutas (início, fim, texto) da transcrição, sem juntar em janelas (o benchmark mede o tempo delas)."""
    candidates = sorted(run_dir.rglob("*"), key=lambda p: p.suffix) if run_dir else []
    for p in candidates:
        if p.suffix.lower() in {".vtt", ".srt"}:
            cues = subtitle.parse_cues(p.read_text(encoding="utf-8", errors="replace"))
            if cues:
                return cues
    for p in candidates:
        if p.suffix.lower() == ".json":
            cues = _json_cues(p)
            if cues:
                return cues
    texts = [p.read_text(encoding="utf-8", errors="replace") for p in candidates if p.suffix.lower() in {".md", ".txt"}]
    for t in texts + [stdout]:
        cues = _marked_cues(t)
        if cues:
            return cues
    raise RuntimeError("não achei transcrição na saída da Watch (formato não reconhecido; conferir a versão instalada)")


def parse_output(run_dir: Path | None, stdout: str, provenance: str) -> list[Segment]:
    """Procura a transcrição na pasta da execução (ou na saída de texto) e junta em janelas de ~30 s.
    O que a Watch local produz é transcrição gerada (WhisperX): sempre kind='asr', qualquer que seja o modelo."""
    return [Segment(kind=GENERATED_KIND, start_s=round(s, 3), end_s=round(max(e, s), 3), text=t, provenance=provenance).validate()
            for s, e, t in subtitle.merge(output_cues(run_dir, stdout))]


def _json_cues(path: Path) -> list[tuple[float, float, str]]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return []
    items = data.get("segments") if isinstance(data, dict) else data
    if not isinstance(items, list):
        return []
    cues = []
    for it in items:
        if isinstance(it, dict) and "text" in it and "start" in it:
            try:
                s = float(it["start"])
                e = float(it.get("end", s))
            except (TypeError, ValueError):
                continue
            cues.append((s, max(e, s), str(it["text"]).strip()))
    return [c for c in cues if c[2]]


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
