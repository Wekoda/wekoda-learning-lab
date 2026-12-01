"""Documentos abertos → segmentos.

- HTML: texto por parágrafo, com o título da seção como localizador (prefixo "§ Título:" no texto).
- PDF: usa `pdftotext -layout` (Poppler) se estiver instalado; cada página vira segmentos com `page`.
  Sem Poppler, falha com mensagem clara (não instala nada sozinho).
- Texto colado / Markdown (`user_text`): parágrafos.
"""
from __future__ import annotations

import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path

from ..model import Segment

BLOCK = {"p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "figcaption", "td", "th", "dd", "dt", "pre"}
SKIP = {"script", "style", "nav", "header", "footer", "noscript", "svg", "form", "button", "aside"}
MAX_CHARS = 1500


class _Html(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[tuple[str, str]] = []  # (tag, texto)
        self._buf: list[str] = []
        self._tag: str | None = None
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in SKIP:
            self._skip += 1
        elif tag in BLOCK and not self._skip:
            self._flush()
            self._tag = tag
        elif tag == "br":
            self._buf.append(" ")

    def handle_endtag(self, tag):
        if tag in SKIP and self._skip:
            self._skip -= 1
        elif tag in BLOCK and not self._skip:
            self._flush()

    def handle_data(self, data):
        if not self._skip and self._tag:
            self._buf.append(data)

    def _flush(self):
        t = re.sub(r"\s+", " ", "".join(self._buf)).strip()
        if t and self._tag:
            self.blocks.append((self._tag, t))
        self._buf, self._tag = [], None

    def close(self):
        super().close()
        self._flush()


def _chunks(text: str, limit: int = MAX_CHARS) -> list[str]:
    if len(text) <= limit:
        return [text]
    parts, cur = [], ""
    for sent in re.split(r"(?<=[.!?])\s+", text):
        if cur and len(cur) + len(sent) + 1 > limit:
            parts.append(cur)
            cur = sent
        else:
            cur = f"{cur} {sent}".strip()
    if cur:
        parts.append(cur)
    return parts


def html_segments(html_text: str, provenance: str) -> list[Segment]:
    p = _Html()
    p.feed(html_text)
    p.close()
    out, heading = [], None
    for tag, text in p.blocks:
        if re.fullmatch(r"h[1-6]", tag):
            heading = text
            continue
        prefix = f"§ {heading}: " if heading else ""
        for c in _chunks(text):
            out.append(Segment(kind="document", text=prefix + c, provenance=provenance).validate())
    return out


def pdf_segments(path: Path, provenance: str, first: int | None = None, last: int | None = None) -> list[Segment]:
    exe = shutil.which("pdftotext")
    if not exe:
        raise RuntimeError("pdftotext (Poppler) não encontrado. Instale com aprovação do Paulo ou use o texto/HTML da fonte.")
    args = [exe, "-layout", "-enc", "UTF-8"]
    if first:
        args += ["-f", str(first)]
    if last:
        args += ["-l", str(last)]
    res = subprocess.run(args + [str(path), "-"], capture_output=True, check=True)
    pages = res.stdout.decode("utf-8", errors="replace").split("\f")
    out = []
    for i, page in enumerate(pages, start=first or 1):
        for para in re.split(r"\n\s*\n", page):
            t = re.sub(r"\s+", " ", para).strip()
            if len(t) < 3:
                continue
            for c in _chunks(t):
                out.append(Segment(kind="document", page=i, text=c, provenance=provenance).validate())
    return out


def text_segments(text: str, provenance: str, kind: str = "user_text") -> list[Segment]:
    out = []
    for para in re.split(r"\n\s*\n", text.replace("\r\n", "\n")):
        t = re.sub(r"\s+", " ", para).strip()
        if t:
            out.extend(Segment(kind=kind, text=c, provenance=provenance).validate() for c in _chunks(t))
    return out
