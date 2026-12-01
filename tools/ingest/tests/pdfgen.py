"""Gera um PDF mínimo e válido para os testes (texto escrito pelo projeto; nenhum material de terceiros).

Páginas: "text" (texto com Helvetica), "blank" (sem nada), "image" (só uma imagem 8×8, como uma digitalização).
"""
from __future__ import annotations

from pathlib import Path


def make_pdf(path: Path, pages: list[tuple[str, str]], title: str = "Teste Wekoda", author: str = "Projeto Wekoda") -> Path:
    objs: list[bytes] = []

    def add(body: bytes) -> int:
        objs.append(body)
        return len(objs)

    catalog = add(b"")  # 1, preenchido no fim
    pages_id = add(b"")  # 2
    font = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    img_data = bytes((x * 37 + y * 11) % 256 for y in range(8) for x in range(8))
    image = add(b"<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length "
                + str(len(img_data)).encode() + b" >>\nstream\n" + img_data + b"\nendstream")
    kids = []
    for kind, text in pages:
        if kind == "text":
            lines = [l.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") for l in text.split("\n")]
            ops = "BT /F1 12 Tf 72 720 Td 14 TL " + " ".join(f"({l}) Tj T*" for l in lines) + " ET"
            content = ops.encode("latin-1")
        elif kind == "image":
            content = b"q 400 0 0 400 100 200 cm /Im1 Do Q"
        else:
            content = b""
        c = add(b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream")
        res = f"<< /Font << /F1 {font} 0 R >> /XObject << /Im1 {image} 0 R >> >>".encode()
        kids.append(add(f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 612 792] /Contents {c} 0 R /Resources ".encode()
                        + res + b" >>"))
    objs[catalog - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode()
    objs[pages_id - 1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>".encode()
    info = add(f"<< /Title ({title}) /Author ({author}) /CreationDate (D:20261201120000Z) >>".encode("latin-1"))

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for o in offsets:
        out += f"{o:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root {catalog} 0 R /Info {info} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    Path(path).write_bytes(bytes(out))
    return Path(path)
