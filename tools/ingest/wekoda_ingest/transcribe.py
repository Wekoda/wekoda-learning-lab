"""Transcrição configurável (sem amarrar o projeto a um modelo) e chave de cache.

`config()` é o nível baixo (CLI > WEKODA_ASR_* > small/cpu/int8), usado pelo `benchmark`. Os comandos que gravam
evidência (`watch`, `rss-episode`) escolhem por perfil de processamento (asr_profiles.py, decisão de 2026-12-02):
small para desenvolvimento e inglês validado; large-v3 para alemão, conteúdo misto e inglês não validado.

A Watch 0.3.2 não tem opção de CLI para isso: ela lê só variáveis de ambiente (ou ~/.config/watch/.env; a variável
do processo vale mais). Os nomes abaixo foram conferidos no PC do Paulo em 2026-12-01 (config.py linhas 154–159 e
local_whisperx.py linhas 19–37 da Watch 0.3.2). Se uma versão futura mudar os nomes, ajuste só WATCH_ENV.

Transcrição gerada por modelo (qualquer um, inclusive large-v3) é SEMPRE kind='asr' e nunca conta como validada:
validar é trabalho do curador/reviewer-agent comparando com o áudio.
"""
from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import wave
from dataclasses import dataclass
from pathlib import Path

GENERATED_KIND = "asr"  # nunca 'caption': legenda oficial é outra coisa

# Único lugar com os nomes das variáveis que a Watch lê (conferidos no PC, Watch 0.3.2).
WATCH_ENV = {
    "model": "WATCH_WHISPERX_MODEL",
    "device": "WATCH_WHISPERX_DEVICE",
    "compute_type": "WATCH_WHISPERX_COMPUTE_TYPE",
    "language": "WATCH_WHISPERX_LANGUAGE",
    "batch_size": "WATCH_WHISPERX_BATCH_SIZE",
}

DEFAULTS = {"model": "small", "device": "cpu", "compute_type": "int8"}
# Modelos aceitos pela Watch 0.3.2 (conferido no PC): tiny, base, small, medium, large, large-v1/v2/v3,
# large-v3-turbo, turbo e variantes .en.
MODELS = {"tiny", "base", "small", "medium", "large", "large-v1", "large-v2", "large-v3", "large-v3-turbo", "turbo",
          "tiny.en", "base.en", "small.en", "medium.en"}
DEVICES = {"cpu", "cuda"}
COMPUTE_TYPES = {"default", "int8", "float16", "float32"}
ENGINE = "watch-local:whisperx"


@dataclass(frozen=True)
class AsrConfig:
    model: str = DEFAULTS["model"]
    device: str = DEFAULTS["device"]
    compute_type: str = DEFAULTS["compute_type"]
    batch_size: int | None = None

    def validate(self) -> "AsrConfig":
        if self.model not in MODELS:
            raise ValueError(f"modelo desconhecido: {self.model!r} (aceitos: {', '.join(sorted(MODELS))})")
        if self.device not in DEVICES:
            raise ValueError(f"device inválido: {self.device!r} (cpu ou cuda)")
        if self.compute_type not in COMPUTE_TYPES:
            raise ValueError(f"compute type inválido: {self.compute_type!r} ({', '.join(sorted(COMPUTE_TYPES))})")
        if self.device == "cpu" and self.compute_type == "float16":
            raise ValueError("float16 não roda em CPU; use int8 (padrão) ou float32")
        if self.batch_size is not None and not 1 <= self.batch_size <= 64:
            raise ValueError("batch size entre 1 e 64")
        return self

    def watch_env(self, language: str | None) -> dict[str, str]:
        """Variáveis para o processo da Watch. Com idioma (de/en/pt) ele vai forçado; `None` = detecção automática
        (perfil multilingue): a variável de idioma NÃO é definida (quem chama tira a herdada do ambiente)."""
        if language is not None and not re.fullmatch(r"[a-z]{2}", language):
            raise ValueError("idioma com duas letras (de, en, pt) ou None (detecção automática)")
        env = {WATCH_ENV["model"]: self.model, WATCH_ENV["device"]: self.device,
               WATCH_ENV["compute_type"]: self.compute_type}
        if language is not None:
            env[WATCH_ENV["language"]] = language
        if self.batch_size:
            env[WATCH_ENV["batch_size"]] = str(self.batch_size)
        return env


def config(model: str | None = None, device: str | None = None, compute_type: str | None = None,
           batch_size: int | None = None) -> AsrConfig:
    """CLI > variáveis WEKODA_ASR_* > padrões (small/cpu/int8)."""
    return AsrConfig(
        model=model or os.environ.get("WEKODA_ASR_MODEL") or DEFAULTS["model"],
        device=device or os.environ.get("WEKODA_ASR_DEVICE") or DEFAULTS["device"],
        compute_type=compute_type or os.environ.get("WEKODA_ASR_COMPUTE_TYPE") or DEFAULTS["compute_type"],
        batch_size=batch_size,
    ).validate()


def file_sha256(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while b := f.read(chunk):
            h.update(b)
    return h.hexdigest()


def norm_clip(t: str | None) -> str:
    """'4:00', '04:00', '240' → '240' (segundos), para a chave de cache não depender da grafia."""
    if not t:
        return ""
    parts = t.strip().split(":")
    try:
        secs = 0.0
        for p in parts:
            secs = secs * 60 + float(p)
    except ValueError as e:
        raise ValueError(f"tempo inválido: {t!r}") from e
    return f"{secs:g}"


@dataclass(frozen=True)
class CacheKey:
    """Chave de cache = configuração EFETIVA: arquivo (sha256) + modelo + idioma ('de'/'en'/'pt' forçado ou 'auto') +
    trecho + device + compute type + tamanho dos trechos (0 = de uma vez) + batch size (0 = padrão da Watch) + versão
    da Watch ('' = desconhecida, casa com qualquer uma). O perfil NÃO entra: perfis com a mesma configuração (ou
    `--model` à mão, ou uma transcrição legada) compartilham o cache. Mudar qualquer parte transcreve de novo."""
    media_sha256: str
    media_bytes: int
    model: str
    language: str
    clip_start: str = ""
    clip_end: str = ""
    device: str = ""
    compute_type: str = ""
    chunk_s: int = 0
    batch_size: int = 0
    watch_version: str = ""


def cache_key(media: Path, model: str, language: str, start: str | None = None, end: str | None = None, *,
              device: str = "", compute_type: str = "", chunk_s: int | None = None, batch_size: int | None = None,
              watch_version: str | None = None) -> CacheKey:
    media = Path(media)
    return CacheKey(file_sha256(media), media.stat().st_size, model, language, norm_clip(start), norm_clip(end),
                    device, compute_type, int(chunk_s or 0), int(batch_size or 0), watch_version or "")


def media_duration(path: Path) -> float | None:
    """Duração do áudio: WAV pela biblioteca padrão; outros formatos pelo ffprobe, se estiver no PATH. None se não der."""
    path = Path(path)
    if path.suffix.lower() == ".wav":
        try:
            with wave.open(str(path), "rb") as w:
                return w.getnframes() / float(w.getframerate())
        except (wave.Error, EOFError, OSError):
            pass
    exe = shutil.which("ffprobe")
    if exe:
        try:
            r = subprocess.run([exe, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
                               capture_output=True, text=True, timeout=60)
            return float(r.stdout.strip())
        except (ValueError, OSError, subprocess.SubprocessError):
            return None
    return None


def watch_dotenv_path() -> Path:
    """Arquivo de configuração da Watch (ela lê variáveis daqui quando o processo não as define)."""
    return Path.home() / ".config" / "watch" / ".env"


def dotenv_language(path: Path | None = None) -> str | None:
    """Valor de WATCH_WHISPERX_LANGUAGE no .env da Watch, se houver. Com ele, tirar a variável do processo NÃO
    desliga o idioma forçado (a Watch cairia no .env): a detecção automática fica impossível até tirar a linha."""
    p = path or watch_dotenv_path()
    try:
        text = p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("export "):
            line = line[7:].strip()
        if line.startswith(WATCH_ENV["language"]) and "=" in line and line.split("=", 1)[0].strip() == WATCH_ENV["language"]:
            v = line.split("=", 1)[1].split("#", 1)[0].strip().strip("'\"")
            return v or None
    return None
