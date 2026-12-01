"""Feed RSS de podcast (oficial do autor) → lista de episódios e download do arquivo oferecido pelo próprio feed.

O download usa só a URL de `<enclosure>` publicada pelo autor (o "botão de download" do podcast).
Sem cookies, sem login. Transcrições publicadas no feed (`podcast:transcript`) têm preferência sobre ASR.
"""
from __future__ import annotations

import re
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from pathlib import Path

NS = {"itunes": "http://www.itunes.com/dtds/podcast-1.0.dtd", "podcast": "https://podcastindex.org/namespace/1.0",
      "media": "http://search.yahoo.com/mrss/"}
UA = "wekoda-ingest/0.1 (estudo pessoal)"
MAX_FEED_BYTES = 20 * 1024 * 1024


@dataclass
class Episode:
    guid: str
    title: str
    url: str | None          # página do episódio
    media_url: str | None    # arquivo oferecido pelo autor
    media_type: str | None
    published_at: str | None
    duration_s: int | None
    transcript_url: str | None
    transcript_type: str | None


def _duration(v: str | None) -> int | None:
    if not v:
        return None
    v = v.strip()
    if v.isdigit():
        return int(v)
    parts = [int(p) for p in v.split(":") if p.isdigit()]
    secs = 0
    for p in parts:
        secs = secs * 60 + p
    return secs or None


def parse_feed(xml_bytes: bytes) -> tuple[dict, list[Episode]]:
    if b"<!ENTITY" in xml_bytes[:5000].upper():
        raise ValueError("feed com declaração de entidade: recusado por segurança")
    root = ET.fromstring(xml_bytes)
    ch = root.find("channel")
    if ch is None:
        raise ValueError("não é um feed RSS 2.0")
    meta = {
        "title": (ch.findtext("title") or "").strip(),
        "link": (ch.findtext("link") or "").strip(),
        "language": (ch.findtext("language") or "").strip(),
        "author": (ch.findtext("itunes:author", namespaces=NS) or "").strip(),
        "copyright": (ch.findtext("copyright") or "").strip(),
    }
    eps = []
    for it in ch.findall("item"):
        enc = it.find("enclosure")
        if enc is None:
            enc = it.find("media:content", NS)
        tr = it.find("podcast:transcript", NS)
        pub = it.findtext("pubDate")
        try:
            pub_iso = parsedate_to_datetime(pub).date().isoformat() if pub else None
        except (TypeError, ValueError):
            pub_iso = None
        eps.append(Episode(
            guid=(it.findtext("guid") or it.findtext("link") or it.findtext("title") or "").strip(),
            title=(it.findtext("title") or "").strip(),
            url=(it.findtext("link") or "").strip() or None,
            media_url=enc.get("url") if enc is not None else None,
            media_type=enc.get("type") if enc is not None else None,
            published_at=pub_iso,
            duration_s=_duration(it.findtext("itunes:duration", namespaces=NS)),
            transcript_url=tr.get("url") if tr is not None else None,
            transcript_type=tr.get("type") if tr is not None else None,
        ))
    return meta, eps


def fetch(url: str, max_bytes: int = MAX_FEED_BYTES) -> bytes:
    if not re.match(r"^https://", url):
        raise ValueError("só URLs https")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310 (https verificado acima)
        data = r.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError(f"resposta maior que {max_bytes} bytes")
    return data


def download(url: str, dest_dir: Path, name: str, max_bytes: int = 2 * 1024**3) -> Path:
    """Baixa o arquivo do <enclosure> para a pasta descartável da execução."""
    if not re.match(r"^https?://", url):
        raise ValueError("URL de mídia inválida")
    dest_dir.mkdir(parents=True, exist_ok=True)
    ext = Path(urllib.request.urlparse(url).path).suffix[:6] or ".bin"
    dest = dest_dir / f"{name}{ext}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    total = 0
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:  # noqa: S310
        while chunk := r.read(1 << 20):
            total += len(chunk)
            if total > max_bytes:
                raise ValueError("arquivo grande demais")
            f.write(chunk)
    return dest
