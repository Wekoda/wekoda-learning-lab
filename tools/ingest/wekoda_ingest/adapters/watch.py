"""Wrapper da skill Watch (curadoria) com as regras do projeto embutidas.

Sempre: `--engine local` (nada vai para APIs), `--out-dir` na pasta descartável (D:\\ClaudeWatch\\runs),
1ª passada `--detail transcript`. Nunca cookies. A Watch só recebe arquivos locais: o download oficial
(feed RSS, arquivo oferecido pelo autor) acontece antes, fora dela (ADR-0013). URLs, inclusive do YouTube,
são recusadas.

O formato exato da saída da Watch 0.3.2 ainda não foi verificado no PC: o leitor abaixo aceita
.vtt/.srt, JSON de segmentos (start/end/text, como o WhisperX) e Markdown com marcas [hh:mm:ss].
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


def run(target: str, *, lang: str, **kw) -> tuple[Path, str]:
    """Executa a Watch numa pasta própria e devolve (pasta da execução, saída de texto).
    Em erro ou tempo esgotado, apaga a pasta antes de propagar a exceção."""
    run_dir = new_run_dir("watch")
    try:
        # A lista de argumentos vai direto ao processo (sem shell); o alvo é um arquivo local já conferido.
        args = build_args(target, lang=lang, out_dir=run_dir, **kw)
        env = {**os.environ, "WATCH_ENGINE": "local", "WATCH_WHISPERX_LANGUAGE": lang}
        res = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=TIMEOUT_S)  # noqa: S603
        if res.returncode != 0:
            raise RuntimeError(f"watch saiu com código {res.returncode}: {res.stderr[-1500:]}")
    except subprocess.TimeoutExpired as e:
        cleanup(run_dir)
        raise RuntimeError(f"watch passou de {TIMEOUT_S}s e foi interrompida") from e
    except BaseException:
        cleanup(run_dir)
        raise
    return run_dir, res.stdout


def parse_output(run_dir: Path | None, stdout: str, provenance: str) -> list[Segment]:
    """Procura a transcrição na pasta da execução (ou na saída de texto)."""
    candidates = sorted(run_dir.rglob("*"), key=lambda p: p.suffix) if run_dir else []
    for p in candidates:
        if p.suffix.lower() in {".vtt", ".srt"}:
            return subtitle.segments_from_file(p, provenance, kind=_kind(provenance))
    for p in candidates:
        if p.suffix.lower() == ".json":
            segs = _json_segments(p, provenance)
            if segs:
                return segs
    texts = [p.read_text(encoding="utf-8", errors="replace") for p in candidates if p.suffix.lower() in {".md", ".txt"}]
    for t in texts + [stdout]:
        segs = _marked_segments(t, provenance)
        if segs:
            return segs
    raise RuntimeError("não achei transcrição na saída da Watch (formato não reconhecido; conferir a versão instalada)")


def _kind(provenance: str) -> str:
    return "asr" if "whisper" in provenance.lower() else "caption"


def _json_segments(path: Path, provenance: str) -> list[Segment]:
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
            s = float(it["start"])
            cues.append((s, float(it.get("end", s)), str(it["text"]).strip()))
    cues = [c for c in cues if c[2]]
    return [Segment(kind=_kind(provenance), start_s=round(s, 3), end_s=round(e, 3), text=t, provenance=provenance).validate()
            for s, e, t in subtitle.merge(cues)]


MARK = re.compile(r"^\s*[-*]?\s*\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?)\]?\s*[-–:]?\s*(.+)$")


def _secs(t: str) -> float:
    parts = [float(x) for x in t.split(":")]
    s = 0.0
    for p in parts:
        s = s * 60 + p
    return s


def _marked_segments(text: str, provenance: str) -> list[Segment]:
    cues = []
    for line in text.splitlines():
        m = MARK.match(line)
        if m and len(m.group(2).strip()) > 1:
            cues.append([_secs(m.group(1)), None, m.group(2).strip()])
    if len(cues) < 2:
        return []
    for i, c in enumerate(cues):
        c[1] = cues[i + 1][0] if i + 1 < len(cues) else c[0]
    return [Segment(kind=_kind(provenance), start_s=round(s, 3), end_s=round(max(e, s), 3), text=t, provenance=provenance).validate()
            for s, e, t in subtitle.merge([tuple(c) for c in cues])]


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
