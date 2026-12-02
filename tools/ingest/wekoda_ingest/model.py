"""Modelos de Source e Segment com as mesmas regras de src/content/schemas.ts e db/migrations/knowledge."""
from __future__ import annotations

import re
from dataclasses import dataclass, field, asdict
from datetime import date
from urllib.parse import urlparse

ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PLATFORMS = {"youtube", "podcast", "book", "article", "course", "document", "user", "other"}
DISCIPLINES = {"physics", "german", "general"}
USAGE = {"embed", "quote", "link-only"}
INGEST = {"allowed", "forbidden"}  # ingestão no knowledge.db; ausente na ficha = "forbidden" (padrão seguro)
FEED_TRANSCRIPT = {"official", "unverified"}
RELIABILITY = {"academic", "institutional", "creator", "unknown"}
VALIDATION = {"draft", "in_review", "validated", "deprecated"}
SEGMENT_KINDS = {"caption", "asr", "document", "visual_note", "user_text"}
# platform "user" (texto do próprio Paulo) dispensa direitos e `ingest` na ingestão: o id precisa deixar isso explícito,
# para uma ficha de terceiro não ganhar a exceção só trocando a plataforma.
USER_ID_PREFIXES = ("paulo-", "user-")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def is_user_source(platform: str | None, source_id: str) -> bool:
    """Fonte do próprio usuário: platform 'user' E id com prefixo paulo-/user-. Só ela tem a exceção da ingestão."""
    return platform == "user" and source_id.startswith(USER_ID_PREFIXES)


def is_external_url(url: str | None) -> bool:
    """http/https para fora da máquina. Vazio, file: e localhost não são externos."""
    if not url or not url.strip():
        return False
    u = urlparse(url.strip())
    return u.scheme in ("http", "https") and (u.hostname or "") not in LOCAL_HOSTS


class ValidationError(ValueError):
    pass


@dataclass
class Source:
    id: str
    url: str
    title: str
    platform: str
    language: str
    discipline: str
    license: str
    usage_mode: str = "link-only"
    reliability: str = "unknown"
    author: str | None = None
    level: str | None = None
    duration_s: int | None = None
    published_at: str | None = None
    rights_checked_at: str | None = None
    validation: str = "draft"
    notes: str | None = None
    # Separado de usage_mode (uso no conteúdo publicado): pode gravar texto/áudio da fonte no knowledge.db?
    ingest: str = "forbidden"
    # Transcrição publicada no feed (podcast:transcript): "official" = do autor/humana (vira caption); senão asr.
    feed_transcript: str | None = None
    # Perfil de transcrição da fonte (opcional): {"profile", "language", "qualityCheckedAt"}; ver asr_profiles.py.
    asr: dict | None = None

    def validate(self) -> "Source":
        errs = []
        if not ID_RE.match(self.id):
            errs.append(f"id fora do padrão kebab-case: {self.id!r}")
        if not re.match(r"^https?://", self.url):
            errs.append(f"url inválida: {self.url!r}")
        if not self.title.strip():
            errs.append("título vazio")
        if self.platform not in PLATFORMS:
            errs.append(f"platform inválida: {self.platform}")
        if self.platform == "user" and not self.id.startswith(USER_ID_PREFIXES):
            errs.append(f"fonte com platform 'user' precisa de id começando com {' ou '.join(USER_ID_PREFIXES)}: {self.id!r}")
        if self.discipline not in DISCIPLINES:
            errs.append(f"discipline inválida: {self.discipline}")
        if len(self.language) < 2:
            errs.append("language precisa de código BCP 47")
        if not self.license.strip():
            errs.append("licença vazia (use 'desconhecida' e usage_mode link-only)")
        if self.usage_mode not in USAGE:
            errs.append(f"usage_mode inválido: {self.usage_mode}")
        if self.reliability not in RELIABILITY:
            errs.append(f"reliability inválida: {self.reliability}")
        if self.validation not in VALIDATION:
            errs.append(f"validation inválida: {self.validation}")
        if self.rights_checked_at is not None:
            try:
                date.fromisoformat(self.rights_checked_at)
            except ValueError:
                errs.append("rights_checked_at precisa ser AAAA-MM-DD")
        if self.validation == "validated" and not self.rights_checked_at:
            errs.append("fonte validated precisa de rights_checked_at")
        if self.ingest not in INGEST:
            errs.append(f"ingest inválido: {self.ingest} (allowed ou forbidden)")
        if self.ingest == "allowed" and not self.rights_checked_at:
            errs.append("ingest allowed precisa de rights_checked_at")
        if self.feed_transcript is not None and self.feed_transcript not in FEED_TRANSCRIPT:
            errs.append(f"feed_transcript inválido: {self.feed_transcript}")
        from .asr_profiles import validate_ficha_asr  # import tardio: asr_profiles importa transcribe
        errs.extend(validate_ficha_asr(self.asr))
        if errs:
            raise ValidationError("; ".join(errs))
        return self

    def warnings(self) -> list[str]:
        """Avisos que não bloqueiam (check e register): ficha 'user' apontando para fora parece material de terceiro."""
        if self.platform == "user" and is_external_url(self.url):
            return [f"fonte {self.id}: platform 'user' (dispensa direitos e ingest) com URL externa {self.url}: "
                    "se o texto não é do próprio Paulo, use a plataforma certa e confira os direitos"]
        return []

    def to_content_json(self) -> dict:
        """Ficha publicada em content/sources/<id>.json (formato do schema Zod Source)."""
        d = {
            "id": self.id, "url": self.url, "title": self.title, "author": self.author, "platform": self.platform,
            "language": self.language, "discipline": self.discipline, "level": self.level, "license": self.license,
            "usageMode": self.usage_mode, "reliability": self.reliability, "rightsCheckedAt": self.rights_checked_at,
            "validation": self.validation, "ingest": self.ingest, "feedTranscript": self.feed_transcript,
            "asr": self.asr,
        }
        return {k: v for k, v in d.items() if v is not None or k == "rightsCheckedAt"}

    @classmethod
    def from_content_json(cls, d: dict) -> "Source":
        if "asr" in d and d["asr"] is None:  # como no Zod: o bloco é opcional, mas null explícito não vale
            raise ValidationError("asr: null não é aceito (omita o campo)")
        return cls(
            id=d["id"], url=d["url"], title=d["title"], author=d.get("author"), platform=d["platform"],
            language=d["language"], discipline=d["discipline"], level=d.get("level"), license=d["license"],
            usage_mode=d.get("usageMode", "link-only"), reliability=d.get("reliability", "unknown"),
            rights_checked_at=d.get("rightsCheckedAt"), validation=d.get("validation", "draft"),
            ingest=d.get("ingest", "forbidden"), feed_transcript=d.get("feedTranscript"), asr=d.get("asr"),
        ).validate()


@dataclass
class Segment:
    kind: str
    text: str
    provenance: str
    start_s: float | None = None
    end_s: float | None = None
    page: int | None = None
    locator: str | None = field(default=None)  # vai para curation_note se precisar; não é coluna
    # metadados por segmento (segment.meta_json): idioma pedido/identificado, tempos originais, qualidade
    meta: dict | None = field(default=None)

    def validate(self) -> "Segment":
        if self.kind not in SEGMENT_KINDS:
            raise ValidationError(f"kind inválido: {self.kind}")
        if not self.text.strip():
            raise ValidationError("segmento vazio")
        if not self.provenance.strip():
            raise ValidationError("segmento sem proveniência")
        if self.start_s is not None and self.start_s < 0:
            raise ValidationError("start_s negativo")
        if self.start_s is not None and self.end_s is not None and self.end_s < self.start_s:
            raise ValidationError(f"end_s < start_s ({self.end_s} < {self.start_s})")
        if self.page is not None and self.page < 1:
            raise ValidationError("page precisa ser ≥ 1")
        return self

    def as_dict(self) -> dict:
        return asdict(self)
