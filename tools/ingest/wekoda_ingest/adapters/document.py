"""Documentos abertos → segmentos.

- HTML: texto por parágrafo, com o título da seção como localizador (prefixo "§ Título:" no texto).
- PDF: Poppler (`pdfinfo` para metadados, `pdftotext` por página, `pdftoppm` para imagens de páginas escolhidas).
  Cada página vira segmentos com `page` (índice físico no PDF). Páginas sem camada de texto são marcadas
  `needs_ocr` (não há OCR automático). PyMuPDF (`fitz`) é complemento opcional, usado só se estiver instalado.
  Sem Poppler (nem PyMuPDF), falha com mensagem clara (não instala nada sozinho).
- Texto colado / Markdown (`user_text`): parágrafos.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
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


# ---------------------------------------------------------------- PDF (Poppler) ---------------------------------------
# Executáveis: primeiro a pasta WEKODA_POPPLER_BIN; depois o PATH. No PC do Paulo o PATH acha antes o pdftotext do
# Git for Windows (xpdf 4.06), por isso a pasta explícita tem prioridade e o executável do PATH é conferido com -v.
MIN_TEXT_CHARS = 25  # menos letras/dígitos que isso numa página = sem camada de texto útil
MAX_RENDER_PAGES = 20
_versions: dict[str, str] = {}


class PopplerMissing(RuntimeError):
    pass


def _warn_stderr(msg: str) -> None:
    print(msg, file=sys.stderr)


def poppler_exe(name: str) -> str:
    """Caminho do executável `name` do Poppler (pdftotext, pdfinfo, pdftoppm, pdfimages)."""
    d = os.environ.get("WEKODA_POPPLER_BIN")
    if d:
        for cand in (Path(d) / f"{name}.exe", Path(d) / name):
            if cand.is_file():
                return str(cand)
        raise PopplerMissing(f"{name} não está em WEKODA_POPPLER_BIN={d} (aponte para a pasta bin do Poppler)")
    exe = shutil.which(name)
    if not exe:
        raise PopplerMissing(
            f"{name} (Poppler) não encontrado. Defina WEKODA_POPPLER_BIN com a pasta bin do Poppler "
            "ou coloque-a no PATH (ver docs/INGESTION.md).")
    return exe


def tool_version(exe: str) -> str:
    """Saída de `<exe> -v` (Poppler e xpdf escrevem a versão no stderr)."""
    if exe not in _versions:
        try:
            r = subprocess.run([exe, "-v"], capture_output=True, timeout=30)
            _versions[exe] = (r.stderr + r.stdout).decode("utf-8", errors="replace")
        except (OSError, subprocess.SubprocessError) as e:
            _versions[exe] = f"desconhecida ({e})"
    return _versions[exe]


def is_poppler(exe: str) -> bool:
    # Poppler: "Copyright 2005-2024 The Poppler Developers"; xpdf: "version 4.06 [www.xpdfreader.com]"
    return "poppler" in tool_version(exe).lower()


def _check_poppler(exe: str, warn) -> None:
    if not is_poppler(exe):
        first = (tool_version(exe).strip().splitlines() or ["?"])[0]
        warn(f"aviso: {exe} não parece ser do Poppler ({first}). Defina WEKODA_POPPLER_BIN com a pasta bin do Poppler "
             "(o pdftotext do Git for Windows é o xpdf).")


PDFINFO_KEYS = {"Title": "title", "Author": "author", "Subject": "subject", "Keywords": "keywords", "Creator": "creator",
                "Producer": "producer", "CreationDate": "creation_date", "ModDate": "mod_date", "Pages": "pages",
                "Encrypted": "encrypted", "Page size": "page_size", "PDF version": "pdf_version", "Tagged": "tagged"}


def parse_pdfinfo(out: str) -> dict:
    meta: dict = {}
    for line in out.splitlines():
        k, sep, v = line.partition(":")
        key, v = PDFINFO_KEYS.get(k.strip()), v.strip()
        if not sep or not key or not v:
            continue
        meta[key] = int(v) if key == "pages" and v.isdigit() else v
    return meta


def pdf_info(path: Path, warn=_warn_stderr) -> dict:
    """Metadados do `pdfinfo`: título, autor, páginas, datas (ISO 8601 com Poppler), versão do PDF."""
    exe = poppler_exe("pdfinfo")
    _check_poppler(exe, warn)
    args = [exe, "-enc", "UTF-8"] + (["-isodates"] if is_poppler(exe) else []) + [str(path)]
    res = subprocess.run(args, capture_output=True, timeout=120)
    if res.returncode != 0:
        raise RuntimeError(f"pdfinfo falhou ({res.returncode}): {res.stderr.decode('utf-8', 'replace')[-500:]}")
    return parse_pdfinfo(res.stdout.decode("utf-8", errors="replace"))


def _fitz():
    """PyMuPDF é complemento opcional: se não estiver instalado (ou não carregar), segue sem ele."""
    try:
        import fitz  # type: ignore[import-not-found]
        return fitz
    except Exception:  # noqa: BLE001
        return None


def _alnum(t: str) -> int:
    return sum(1 for c in t if c.isalnum())


def _pdftotext_pages(path: Path, first: int, last: int | None, layout: bool, warn) -> list[str]:
    exe = poppler_exe("pdftotext")
    _check_poppler(exe, warn)
    args = [exe, "-enc", "UTF-8", "-f", str(first)] + (["-l", str(last)] if last else []) + (["-layout"] if layout else [])
    res = subprocess.run(args + [str(path), "-"], capture_output=True, timeout=600)
    if res.returncode != 0:
        raise RuntimeError(f"pdftotext falhou ({res.returncode}): {res.stderr.decode('utf-8', 'replace')[-500:]}")
    pages = res.stdout.decode("utf-8", errors="replace").split("\f")  # \f separa as páginas
    if pages and not pages[-1].strip():
        pages.pop()  # o \f final fecha a última página; não é uma página a mais
    return pages


def _page_has_images(path: Path, page: int) -> bool | None:
    """True/False pelo `pdfimages -list`; None se não der para saber."""
    try:
        exe = poppler_exe("pdfimages")
        res = subprocess.run([exe, "-list", "-f", str(page), "-l", str(page), str(path)], capture_output=True, timeout=120)
    except (PopplerMissing, OSError, subprocess.SubprocessError):
        return None
    if res.returncode != 0:
        return None
    rows = [l for l in res.stdout.decode("utf-8", "replace").splitlines()[2:] if l.strip()]  # 2 linhas de cabeçalho
    return bool(rows)


def pdf_extract(path: Path, first: int | None = None, last: int | None = None, *, layout: bool = False,
                warn=_warn_stderr) -> dict:
    """Texto por página (índice físico no PDF), metadados e estado de cada página.

    Devolve {"info", "pages": [{"page", "label", "text", "status", "chars", "extractor"}], "problems", "tool", "pymupdf"}.
    Ordem: pdftotext (Poppler). PyMuPDF só se estiver instalado e o pdftotext faltar/falhar, ou se a página vier
    sem texto pelo pdftotext e o PyMuPDF achar texto. Página sem texto: 'needs_ocr' se tem imagem (ou não dá para
    saber), 'blank' se não tem. OCR não é feito aqui: só registrado.
    """
    path = Path(path)
    first = first or 1
    fitz = _fitz()
    info: dict = {}
    texts: list[str] | None = None
    problems: list[str] = []
    try:
        info = pdf_info(path, warn)
    except (PopplerMissing, RuntimeError, OSError, subprocess.SubprocessError) as e:
        problems.append(str(e))
    try:
        texts = _pdftotext_pages(path, first, last, layout, warn)
    except (PopplerMissing, RuntimeError, OSError, subprocess.SubprocessError) as e:
        problems.append(str(e))
        if fitz is None:
            raise PopplerMissing("; ".join(problems) + " (PyMuPDF, opcional, também não está instalado)") from e
    doc, labels = None, {}
    if fitz is not None:
        try:
            doc = fitz.open(str(path))
            if not info:
                m = doc.metadata or {}
                info = {k: v for k, v in {"title": m.get("title"), "author": m.get("author"), "subject": m.get("subject"),
                                          "creation_date": m.get("creationDate"), "mod_date": m.get("modDate"),
                                          "pages": doc.page_count}.items() if v}
            for i in range(doc.page_count):
                lab = doc[i].get_label() if hasattr(doc[i], "get_label") else ""
                if lab:
                    labels[i + 1] = lab  # número impresso da página (rótulo do PDF), quando existe
        except Exception as e:  # noqa: BLE001 — complemento opcional: falha não derruba a extração
            problems.append(f"PyMuPDF: {e}")
            doc = None
    extractor = "pdftotext"
    if texts is None:
        if doc is None:
            raise RuntimeError("; ".join(problems))
        extractor = "pymupdf"
        end = min(last or doc.page_count, doc.page_count)
        texts = [doc[i - 1].get_text() for i in range(first, end + 1)]
    pages = []
    for i, t in enumerate(texts, start=first):
        ex = extractor
        if _alnum(t) < MIN_TEXT_CHARS and doc is not None and extractor == "pdftotext" and i <= doc.page_count:
            alt = doc[i - 1].get_text()
            if _alnum(alt) >= MIN_TEXT_CHARS:
                t, ex = alt, "pymupdf"
        n = _alnum(t)
        status = "text" if n >= MIN_TEXT_CHARS else ("blank" if _page_has_images(path, i) is False else "needs_ocr")
        pages.append({"page": i, "label": labels.get(i), "text": t, "status": status, "chars": n, "extractor": ex})
    if doc is not None:
        doc.close()
    tool = None
    try:
        tool = (tool_version(poppler_exe("pdftotext")).strip().splitlines() or [None])[0]
    except PopplerMissing:
        pass
    return {"info": info, "pages": pages, "problems": problems, "tool": tool, "pymupdf": fitz is not None}


def pdf_page_segments(pages: list[dict], provenance: str) -> list[Segment]:
    """Segmentos das páginas com texto; o número da página (índice físico) vai em `page`."""
    out = []
    for p in pages:
        if p["status"] != "text":
            continue
        for para in re.split(r"\n\s*\n", p["text"]):
            t = re.sub(r"\s+", " ", para).strip()
            if len(t) < 3:
                continue
            for c in _chunks(t):
                out.append(Segment(kind="document", page=p["page"], text=c, provenance=provenance).validate())
    return out


def pdf_segments(path: Path, provenance: str, first: int | None = None, last: int | None = None, *, layout: bool = False) -> list[Segment]:
    return pdf_page_segments(pdf_extract(path, first, last, layout=layout)["pages"], provenance)


def parse_pages(spec: str) -> list[int]:
    """'3,7,10-12' → [3, 7, 10, 11, 12]."""
    out: set[int] = set()
    for part in (x.strip() for x in spec.split(",")):
        if not part:
            continue
        m = re.fullmatch(r"(\d+)(?:-(\d+))?", part)
        if not m:
            raise ValueError(f"páginas inválidas: {part!r} (use 3,7,10-12)")
        a, b = int(m.group(1)), int(m.group(2) or m.group(1))
        if a < 1 or b < a:
            raise ValueError(f"intervalo inválido: {part!r}")
        out.update(range(a, b + 1))
    if not out:
        raise ValueError("nenhuma página informada")
    return sorted(out)


def render_pages(path: Path, pages: list[int], out_dir: Path, dpi: int = 150, warn=_warn_stderr) -> list[Path]:
    """PNG das páginas escolhidas (`pdftoppm -r 150 -f N -l N -png`) numa pasta descartável, para a análise visual de
    equações, gráficos, tabelas e diagramas. O curador descreve em texto e grava com `visual-note`; as imagens são apagadas."""
    if len(pages) > MAX_RENDER_PAGES:
        raise ValueError(f"no máximo {MAX_RENDER_PAGES} páginas por vez")
    if not 36 <= dpi <= 600:
        raise ValueError("dpi entre 36 e 600")
    exe = poppler_exe("pdftoppm")
    _check_poppler(exe, warn)
    out_dir.mkdir(parents=True, exist_ok=True)
    made: list[Path] = []
    for n in pages:
        prefix = out_dir / f"p{n:04d}"
        res = subprocess.run([exe, "-r", str(dpi), "-f", str(n), "-l", str(n), "-png", str(path), str(prefix)],
                             capture_output=True, timeout=300)
        if res.returncode != 0:
            raise RuntimeError(f"pdftoppm falhou na página {n}: {res.stderr.decode('utf-8', 'replace')[-300:]}")
        made.extend(sorted(out_dir.glob(f"p{n:04d}*.png")))
    return made


def text_segments(text: str, provenance: str, kind: str = "user_text") -> list[Segment]:
    out = []
    for para in re.split(r"\n\s*\n", text.replace("\r\n", "\n")):
        t = re.sub(r"\s+", " ", para).strip()
        if t:
            out.extend(Segment(kind=kind, text=c, provenance=provenance).validate() for c in _chunks(t))
    return out
