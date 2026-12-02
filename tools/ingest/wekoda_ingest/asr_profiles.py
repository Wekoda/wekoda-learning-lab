"""Perfis de processamento de transcrição (decisão do Paulo em 2026-12-02; ADR-0018) e resolução com precedência.

Perfis (mapa declarativo abaixo; todos CPU int8, a configuração local validada no PC do Paulo):

| perfil        | modelo   | idioma                | uso                                                                  |
|---------------|----------|-----------------------|----------------------------------------------------------------------|
| `dev`         | small    | o pedido (forçado)    | desenvolvimento, testes, passada preliminar; nunca conteúdo final    |
| `en-validado` | small    | en (forçado)          | inglês de uma fonte cuja qualidade com small foi conferida (ficha)   |
| `en`          | large-v3 | en (forçado)          | inglês sem validação de qualidade para aquela fonte (cautela)        |
| `de`          | large-v3 | de (forçado)          | alemão                                                               |
| `multilingue` | large-v3 | detecção automática   | conteúdo bilíngue/misto (ex.: Coffee Break German: alemão + inglês)  |
| `manual`      | o da CLI/env | o pedido          | `--model` na CLI (ou WEKODA_ASR_MODEL): escolha à mão, sem perfil    |

Precedência (`resolve`), do mais forte para o mais fraco:
1. CLI: `--profile P` ou `--model M` (perfil `manual`); mutuamente exclusivos.
2. Ficha da fonte (`content/sources/<id>.json`, bloco opcional `asr: {profile, language, qualityCheckedAt}`,
   copiado para `source.asr_json` pelo `register`). Se `--lang` na CLI contradiz o perfil da ficha, a CLI vence
   e o perfil da ficha é ignorado com aviso.
3. Idioma pedido: `de` → `de`; `mixed` → `multilingue`; `en` → `en` (large-v3: small só com a ficha marcada
   `en-validado`). Outros idiomas (`pt`) não têm regra.
4. Variáveis: `WEKODA_ASR_PROFILE`, senão `WEKODA_ASR_MODEL` (perfil `manual`).
5. Padrão: `dev`.
Device e compute type: CLI (`--device`, `--compute-type`) > perfil nomeado (cpu/int8) > WEKODA_ASR_DEVICE /
WEKODA_ASR_COMPUTE_TYPE (só no perfil `manual`) > cpu/int8. Variável ignorada por causa de uma regra mais forte
gera aviso (ex.: WEKODA_ASR_MODEL=small não rebaixa alemão para small).

Inglês sem validação vai para large-v3 porque o small só foi medido numa amostra (MIT 8.01, 339 s, aula com áudio
limpo; WER 1,3% × 1,2%): uma amostra não garante outras fontes (sotaque, ruído, música, termos). Duas amostras não
viram regra geral; quando o small for conferido numa fonte, a ficha passa a dizer `en-validado` (com a data).
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from .transcribe import AsrConfig

AUTO = "auto"  # idioma não forçado: o WhisperX detecta
REQUEST_LANGS = ("de", "en", "pt", "mixed")  # o que se pode pedir (--lang / ficha asr.language)


@dataclass(frozen=True)
class Profile:
    name: str
    model: str | None          # None só no perfil manual (o modelo vem da CLI/env)
    language: str | None       # None = usa o idioma pedido (forçado); 'de'/'en' = fixo; AUTO = não força
    purpose: str
    evidence: str
    device: str = "cpu"
    compute_type: str = "int8"


PROFILES: dict[str, Profile] = {p.name: p for p in [
    Profile("dev", "small", None, "desenvolvimento, testes e passada preliminar (nunca conteúdo definitivo)",
            "benchmark 2026-12-01: small 2,4× mais rápido que large-v3 no inglês do MIT"),
    Profile("en-validado", "small", "en", "inglês de fonte com qualidade do small conferida (ficha: qualityCheckedAt)",
            "benchmark 2026-12-01, MIT 8.01 (339 s): WER 1,3% small × 1,2% large-v3; vale só para a fonte conferida"),
    Profile("en", "large-v3", "en", "inglês sem validação de qualidade para a fonte (cautela)",
            "uma amostra em inglês não valida outras fontes; large-v3 empatou ou ganhou no benchmark"),
    Profile("de", "large-v3", "de", "alemão",
            "benchmark 2026-12-01, Coffee Break German: small traduziu e repetiu ('auch'); large-v3 acertou"),
    Profile("multilingue", "large-v3", AUTO, "bilíngue/misto, sem idioma forçado (detecção do WhisperX)",
            "benchmark 2026-12-01 (com idioma forçado de): large-v3 manteve as duas línguas; sem idioma forçado: não medido"),
]}
MANUAL = "manual"
LANGUAGE_RULE = {"de": "de", "mixed": "multilingue", "en": "en"}  # idioma pedido → perfil (regra 3)
DEFAULT_PROFILE = "dev"
FICHA_PROFILES = tuple(PROFILES)  # valores aceitos em `asr.profile` na ficha (mesma lista do Zod)


def profile_language_ok(p: Profile, requested: str | None) -> bool:
    """O perfil aceita o idioma pedido? Perfil sem idioma fixo aceita qualquer um; fixo só o próprio; AUTO só 'mixed'."""
    if requested is None or p.language is None:
        return True
    if p.language == AUTO:
        return requested == "mixed"
    return p.language == requested


ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")  # o mesmo formato que z.iso.date() aceita (sem 20261202, sem hora)


def validate_ficha_asr(asr: dict | None) -> list[str]:
    """Erros do bloco `asr` da ficha: aceita exatamente o que o Zod aceita (src/content/schemas.ts; casos comuns em
    tests/fixtures/asr-ficha-casos.json, conferidos pelos dois lados). Campo ausente = None aqui; `"asr": null`
    explícito é recusado por Source.from_content_json. Dentro do bloco, null explícito também é recusado."""
    if asr is None:
        return []
    if not isinstance(asr, dict):
        return ["asr precisa ser um objeto {profile, language, qualityCheckedAt}"]
    errs = []
    extra = set(asr) - {"profile", "language", "qualityCheckedAt"}
    if extra:
        errs.append(f"asr: campos desconhecidos {sorted(extra)}")
    nulls = sorted(k for k in ("profile", "language", "qualityCheckedAt") if k in asr and asr[k] is None)
    if nulls:
        errs.append(f"asr: null não é aceito em {nulls} (omita o campo)")
    prof, lang, q = asr.get("profile"), asr.get("language"), asr.get("qualityCheckedAt")
    if prof is not None and not (isinstance(prof, str) and prof in PROFILES):
        errs.append(f"asr.profile inválido: {prof!r} ({', '.join(FICHA_PROFILES)})")
    if lang is not None and not (isinstance(lang, str) and lang in REQUEST_LANGS):
        errs.append(f"asr.language inválido: {lang!r} ({', '.join(REQUEST_LANGS)})")
    if isinstance(prof, str) and prof in PROFILES and isinstance(lang, str) and lang in REQUEST_LANGS \
            and not profile_language_ok(PROFILES[prof], lang):
        errs.append(f"asr.profile {prof} não combina com asr.language {lang}")
    if q is not None:
        ok = isinstance(q, str) and ISO_DATE.fullmatch(q) is not None
        if ok:
            from datetime import date
            try:
                date.fromisoformat(q)
            except ValueError:
                ok = False
        if not ok:
            errs.append("asr.qualityCheckedAt precisa ser uma data AAAA-MM-DD válida")
    if prof == "en-validado" and q is None:
        errs.append("asr.profile en-validado exige asr.qualityCheckedAt (data em que a qualidade do small foi conferida)")
    return errs


def norm_source_language(lang: str | None) -> str | None:
    """'de', 'de-DE', 'en', 'pt-BR' → código de duas letras aceito; outro valor → None."""
    if not lang:
        return None
    code = lang.split("-")[0].lower()
    return code if code in ("de", "en", "pt") else None


@dataclass(frozen=True)
class AsrPlan:
    """Configuração efetiva de uma transcrição e de onde veio cada parte."""
    profile: str
    config: AsrConfig
    requested: str                 # idioma pedido: de/en/pt/mixed
    language: str | None           # idioma passado ao WhisperX; None = detecção automática
    origin: dict = field(default_factory=dict)
    warnings: tuple[str, ...] = ()
    chunk_s: int | None = None     # processamento por trechos (experimental)

    @property
    def lang_tag(self) -> str:
        """Idioma na proveniência e na chave de cache: o código forçado ou 'auto'."""
        return self.language or AUTO

    def as_meta(self) -> dict:
        p = PROFILES.get(self.profile)
        return {"profile": self.profile, "model": self.config.model, "device": self.config.device,
                "compute_type": self.config.compute_type, "batch_size": self.config.batch_size,
                "language_requested": self.requested, "language_forced": self.language,
                "language_mode": "forçado" if self.language else "detecção automática",
                "chunk_s": self.chunk_s, "origin": dict(self.origin),
                "profile_purpose": p.purpose if p else "escolha manual na CLI/env"}


def resolve(*, cli_profile: str | None = None, cli_model: str | None = None, cli_device: str | None = None,
            cli_compute: str | None = None, cli_batch: int | None = None, cli_lang: str | None = None,
            chunk_s: int | None = None, ficha_asr: dict | None = None, source_language: str | None = None,
            env: dict | None = None) -> AsrPlan:
    """Resolve perfil, modelo, device, compute type e idioma com a precedência documentada no topo do módulo."""
    env = os.environ if env is None else env
    warns: list[str] = []
    origin: dict = {}
    if cli_profile and cli_model:
        raise ValueError("use --profile ou --model, não os dois")
    if cli_lang is not None and cli_lang not in REQUEST_LANGS:
        raise ValueError(f"idioma inválido: {cli_lang!r} ({', '.join(REQUEST_LANGS)})")
    for e in validate_ficha_asr(ficha_asr):
        raise ValueError(f"ficha: {e}")
    ficha_asr = ficha_asr or {}

    def effective_lang(p: Profile | None = None) -> tuple[str | None, str]:
        """CLI > idioma do perfil escolhido na CLI > ficha (asr.language, depois language) > idioma do perfil."""
        def from_profile() -> tuple[str | None, str]:
            if p is None or p.language is None:
                return None, "nenhum"
            return ("mixed" if p.language == AUTO else p.language), f"perfil {p.name}"
        if cli_lang:
            return cli_lang, "cli"
        if p is not None and origin.get("profile") == "cli" and p.language is not None:
            return from_profile()
        if p is not None and p.language == AUTO:  # multilingue nunca força idioma, diga a ficha o que disser
            return from_profile()
        if ficha_asr.get("language"):
            return ficha_asr["language"], "ficha (asr.language)"
        sl = norm_source_language(source_language)
        if sl:
            return sl, "ficha (language da fonte)"
        return from_profile()

    prof: Profile | None = None
    model = None
    # 1. CLI
    if cli_profile:
        if cli_profile not in PROFILES:
            raise ValueError(f"perfil desconhecido: {cli_profile!r} ({', '.join(PROFILES)})")
        prof, origin["profile"] = PROFILES[cli_profile], "cli"
        if not profile_language_ok(prof, cli_lang):
            raise ValueError(f"o perfil {prof.name} não aceita --lang {cli_lang}"
                             + (" (ele não força idioma: use --lang mixed ou tire --lang)" if prof.language == AUTO
                                else f" (ele transcreve {prof.language})"))
    elif cli_model:
        model, origin["profile"], origin["model"] = cli_model, "cli", "cli"
    # 2. ficha
    if prof is None and model is None and ficha_asr.get("profile"):
        fp = PROFILES[ficha_asr["profile"]]
        if profile_language_ok(fp, cli_lang):
            prof, origin["profile"] = fp, "ficha"
        else:
            warns.append(f"perfil {fp.name} da ficha ignorado: --lang {cli_lang} na CLI tem precedência")
    # 3. idioma
    if prof is None and model is None:
        lang, _ = effective_lang()
        if lang in LANGUAGE_RULE:
            prof, origin["profile"] = PROFILES[LANGUAGE_RULE[lang]], f"idioma ({lang})"
    # 4. variáveis
    env_profile, env_model = env.get("WEKODA_ASR_PROFILE"), env.get("WEKODA_ASR_MODEL")
    if prof is None and model is None:
        if env_profile:
            if env_profile not in PROFILES:
                raise ValueError(f"WEKODA_ASR_PROFILE desconhecido: {env_profile!r}")
            ep = PROFILES[env_profile]
            if profile_language_ok(ep, effective_lang()[0]):
                prof, origin["profile"] = ep, "env WEKODA_ASR_PROFILE"
            else:
                warns.append(f"WEKODA_ASR_PROFILE={env_profile} ignorado: não combina com o idioma {effective_lang()[0]}")
        if prof is None and env_model:
            model, origin["profile"], origin["model"] = env_model, "env WEKODA_ASR_MODEL", "env"
    else:
        for k, v in (("WEKODA_ASR_PROFILE", env_profile), ("WEKODA_ASR_MODEL", env_model)):
            if v:
                warns.append(f"{k}={v} ignorado: o perfil foi decidido por {origin['profile']} (use --profile/--model para forçar)")
    # 5. padrão
    if prof is None and model is None:
        prof, origin["profile"] = PROFILES[DEFAULT_PROFILE], "padrão"

    # idioma efetivo e idioma passado ao WhisperX
    lang, origin["language"] = effective_lang(prof)
    if lang is None:
        raise ValueError("idioma desconhecido: passe --lang (de, en, pt ou mixed) ou declare language/asr.language na ficha")
    if prof is not None and not profile_language_ok(prof, lang):  # ficha/env incoerente com o idioma
        raise ValueError(f"o perfil {prof.name} não aceita o idioma {lang}")
    forced = None if (lang == "mixed" or (prof is not None and prof.language == AUTO)) else lang

    # device / compute type
    env_dev, env_ct = env.get("WEKODA_ASR_DEVICE"), env.get("WEKODA_ASR_COMPUTE_TYPE")
    if prof is not None:
        device = cli_device or prof.device
        ct = cli_compute or prof.compute_type
        origin["device"] = "cli" if cli_device else f"perfil {prof.name}"
        origin["compute_type"] = "cli" if cli_compute else f"perfil {prof.name}"
        for k, v, used in (("WEKODA_ASR_DEVICE", env_dev, cli_device), ("WEKODA_ASR_COMPUTE_TYPE", env_ct, cli_compute)):
            if v and not used and v != (prof.device if k.endswith("DEVICE") else prof.compute_type):
                warns.append(f"{k}={v} ignorado: o perfil {prof.name} define {prof.device}/{prof.compute_type} (use --device/--compute-type)")
        model = prof.model
        origin.setdefault("model", f"perfil {prof.name}")
        name = prof.name
    else:
        device = cli_device or env_dev or "cpu"
        ct = cli_compute or env_ct or "int8"
        origin["device"] = "cli" if cli_device else ("env" if env_dev else "padrão")
        origin["compute_type"] = "cli" if cli_compute else ("env" if env_ct else "padrão")
        name = MANUAL
    if chunk_s is not None and chunk_s < 30:
        raise ValueError("--chunk-s mínimo 30 (o WhisperX detecta o idioma nos primeiros 30 s de cada trecho)")
    cfg = AsrConfig(model=model, device=device, compute_type=ct, batch_size=cli_batch).validate()
    return AsrPlan(profile=name, config=cfg, requested=lang, language=forced, origin=origin, warnings=tuple(warns),
                   chunk_s=chunk_s)


def table_markdown() -> str:
    """Tabela dos perfis (para a documentação e para `asr-profiles`)."""
    rows = ["| perfil | modelo | device | compute | idioma | uso |", "|---|---|---|---|---|---|"]
    for p in PROFILES.values():
        lang = "detecção automática" if p.language == AUTO else (p.language or "o pedido (forçado)")
        rows.append(f"| `{p.name}` | {p.model} | {p.device} | {p.compute_type} | {lang} | {p.purpose} |")
    return "\n".join(rows)
