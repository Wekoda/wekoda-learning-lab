"""Legendas .srt / .vtt → segmentos com tempo.

- Remove marcação (<c>, <00:00:01.000>, {\\an8}), cabeçalhos WEBVTT/NOTE/STYLE.
- Remove a repetição típica das legendas automáticas "roladas" (cada deixa repete a linha anterior).
- Junta deixas curtas em janelas de até `window_s` segundos, cortando de preferência em fim de frase.
"""
from __future__ import annotations

import html
import re
from pathlib import Path

from ..model import Segment

TIME = r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})"
CUE_RE = re.compile(rf"^\s*{TIME}\s*-->\s*{TIME}")
TAG_RE = re.compile(r"<[^>]*>|\{\\[^}]*\}")


def _t(h, m, s, ms) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, "0")) / 1000


def parse_cues(text: str) -> list[tuple[float, float, str]]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("﻿")
    cues: list[tuple[float, float, str]] = []
    for block in re.split(r"\n\s*\n", text):
        lines = [l for l in block.split("\n") if l.strip()]
        idx = next((i for i, l in enumerate(lines) if CUE_RE.match(l)), None)
        if idx is None:
            continue
        m = CUE_RE.match(lines[idx])
        start, end = _t(*m.groups()[0:4]), _t(*m.groups()[4:8])
        body = " ".join(html.unescape(TAG_RE.sub("", l)).strip() for l in lines[idx + 1 :])
        body = re.sub(r"\s+", " ", body).strip()
        if body:
            cues.append((start, max(end, start), body))
    return _dedupe_rolling(cues) if _is_rolling(cues) else cues


def _is_rolling(cues) -> bool:
    """Legenda "rolante" (automática do YouTube): a maioria das deixas repete o fim da anterior.
    Legendas normais podem ter uma ou outra repetição de propósito; nelas nada é cortado."""
    if len(cues) < 3:
        return False
    hits = 0
    for (_, _, a), (_, _, b) in zip(cues, cues[1:]):
        if b == a or b.startswith(a) or any(a.endswith(b[:k]) for k in range(min(len(a), len(b)), 10, -1)):
            hits += 1
    return hits / (len(cues) - 1) >= 0.5


def _dedupe_rolling(cues):
    """Legenda automática do YouTube: a deixa seguinte começa repetindo a anterior. Guarda só o texto novo."""
    out = []
    prev = ""
    for s, e, t in cues:
        if t == prev:
            continue
        new = t
        if prev and t.startswith(prev):
            new = t[len(prev):].strip()
        else:
            # sobreposição parcial: sufixo de prev = prefixo de t
            for k in range(min(len(prev), len(t)), 10, -1):
                if prev.endswith(t[:k]):
                    new = t[k:].strip()
                    break
        prev = t
        if new:
            out.append((s, e, new))
    return out


def merge(cues, window_s: float = 30.0) -> list[tuple[float, float, str]]:
    out, cur = [], None
    for s, e, t in cues:
        if cur is None:
            cur = [s, e, t]
            continue
        too_long = e - cur[0] > window_s
        sentence_end = re.search(r"[.!?…]['\"»“]?$", cur[2]) is not None
        if too_long or (sentence_end and e - cur[0] > window_s / 2):
            out.append(tuple(cur))
            cur = [s, e, t]
        else:
            cur[1] = max(cur[1], e)
            cur[2] = f"{cur[2]} {t}"
    if cur:
        out.append(tuple(cur))
    return out


def segments_from_text(text: str, provenance: str, kind: str = "caption", window_s: float = 30.0) -> list[Segment]:
    return [Segment(kind=kind, start_s=round(s, 3), end_s=round(e, 3), text=t, provenance=provenance).validate()
            for s, e, t in merge(parse_cues(text), window_s)]


def segments_from_file(path: Path, provenance: str, kind: str = "caption", window_s: float = 30.0) -> list[Segment]:
    return segments_from_text(Path(path).read_text(encoding="utf-8", errors="replace"), provenance, kind, window_s)
