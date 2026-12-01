"""YouTube: por padrão só metadados públicos via oEmbed (o endpoint oficial de incorporação), sem baixar nada.

A fonte fica registrada como `embed`/`link-only`, com links `&t=` nas lições. Legendas e áudio
só com liberação explícita do Paulo (WEKODA_ALLOW_YOUTUBE_DOWNLOAD=1), por causa dos Termos do YouTube.
"""
from __future__ import annotations

import json
import re
import urllib.parse

from .podcast_rss import fetch

ID_RE = re.compile(r"(?:v=|youtu\.be/|/embed/|/shorts/)([A-Za-z0-9_-]{11})")


def video_id(url: str) -> str:
    m = ID_RE.search(url)
    if not m:
        raise ValueError(f"não achei o id do vídeo em {url}")
    return m.group(1)


def canonical(url: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id(url)}"


def oembed(url: str) -> dict:
    q = urllib.parse.urlencode({"url": canonical(url), "format": "json"})
    data = json.loads(fetch(f"https://www.youtube.com/oembed?{q}", max_bytes=200_000))
    return {"title": data.get("title"), "author": data.get("author_name"), "author_url": data.get("author_url")}


def link_at(url: str, seconds: float) -> str:
    return f"{canonical(url)}&t={int(seconds)}s"
