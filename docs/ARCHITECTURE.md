# Arquitetura

> Status: **implementado até a Fase 4 (MVP)**. Implementado: schemas, verificador dimensional, migrações, app Next.js com persistência local, correção no servidor, domínio por conceito e revisões com ts-fsrs. Planejado: adaptadores de ingestão (Fase 5), ajuste do FSRS e sessão diária intercalada (Fase 6).

## Visão geral

```
┌──────────────────────── Desenvolvimento (Claude Code no PC do Paulo) ─────────────────────────┐
│                                                                                               │
│  Fontes ──► tools/ingest (Python/uv) ──► knowledge.db ──► agentes (.claude/agents) ──► content/ │
│              ▲  Watch, yt-dlp, RSS            (FTS5)        physics / german / reviewer   (Git) │
│              └─ mídia descartável em D:\ClaudeWatch\runs                                        │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
                                                                                     │ leitura
┌──────────────────────────────── App (Next.js, local) ──────────────────────────────▼──────────┐
│  Páginas server-side ──► content/ (JSON validado por Zod)                                     │
│  Server Actions     ──► progress.db (node:sqlite)  ──► review-engine (ts-fsrs) / mastery      │
│  Componentes client: exercícios, flashcards, simulações, leitor                                │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

O app **nunca** chama APIs externas nem a Watch. Toda geração acontece no desenvolvimento.

## Pastas

| Caminho | Conteúdo | Estado |
|---|---|---|
| `CLAUDE.md` | Regras persistentes para o Claude Code | Feito |
| `.claude/agents/` | 9 agentes especializados | Feito |
| `.claude/skills/` | Skills (criadas quando o procedimento se repetir; ver `docs/ROADMAP.md`) | Planejado |
| `docs/` | Documentação (este arquivo, PRD, desenho pedagógico, dados, decisões…) | Feito |
| `content/` | Conteúdo publicado (lições, fontes) em JSON | Vazio |
| `db/migrations/{knowledge,progress}/` | SQL versionado | Feito |
| `src/content/` | Schemas Zod, verificador dimensional, `check.ts` | Feito |
| `src/db/` | Migrações e abertura dos bancos | Feito |
| `src/learning/` | Correção (`grade.ts`), domínio (`mastery.ts`), agendador ts-fsrs (`scheduler.ts`); sessão diária intercalada na Fase 6 | Feito (MVP) |
| `src/app/` | Next.js App Router: Painel, Física, Alemão, lição, Revisões; Server Actions em `actions.ts` | Feito (MVP) |
| `src/components/` | Exercícios, simulação, leitor, jogo de artigos, revisão | Feito (MVP) |
| `e2e/` | Playwright + axe | Feito |
| `tools/ingest/` | Adaptadores Python | Fase 5 |
| `tests/` | Vitest (unidade, integração); Playwright na Fase 4 | Parcial |

Dados locais (fora do Git) ficam em `WEKODA_DATA_DIR` (recomendado `D:\WekodaData`): `knowledge.db`, `progress.db`, `backups/`.

## Fluxos principais

1. **Estudar uma lição**: página lê `content/…/lição.json` → registra `lesson_view` (exposição) → aluno responde verificação rápida → `attempt` → feedback → ao fim, cartões novos entram em `card_state`.
2. **Revisar**: `card_state` com `due <= agora` → aluno avalia (1–4) → ts-fsrs calcula novo estado → `review_log` + `card_state` → `concept_mastery` recalculado.
3. **Ingerir uma fonte**: ver `docs/INGESTION.md`.

## Stack (versões fixadas no `package.json`)

| Camada | Escolha | Situação |
|---|---|---|
| Runtime | Node ≥ 24 (PC tem 26.13.0) | Em uso |
| Linguagem | TypeScript 5.9 estrito | Em uso |
| Validação | Zod 4 | Em uso |
| Banco | SQLite via `node:sqlite` (ADR-0003) | Em uso |
| Testes | Vitest 4 (unidade/integração); Playwright + axe-core (e2e/acessibilidade, Fase 4) | Parcial |
| UI | Next.js 16.4, React 19.3, CSS próprio (ADR-0008), KaTeX 0.19 no servidor, fontes locais (ADR-0010) | Em uso |
| Revisão | ts-fsrs 6.0.1 (ADR-0009) | Em uso |
| Ingestão | Python 3.14 + uv, yt-dlp, Watch 0.3.2 | Fase 5 |

## Segurança e privacidade

- Sem login, sem rede no app; escuta só em `localhost` por padrão (acesso pela rede de casa é opção explícita).
- Bancos locais fora do Git; `.gitignore` bloqueia `*.db`, mídia e `.env`.
- Conteúdo externo é dado não confiável (CLAUDE.md, regra 4).
- Scripts de terceiros só depois de lidos.
- `src/proxy.ts` recusa (421) qualquer `Host` fora de `WEKODA_ALLOWED_HOSTS` (padrão `127.0.0.1,localhost`), contra DNS rebinding. Cabeçalhos impedem abrir o app dentro de um iframe (ADR-0015).
- Server Actions validam toda entrada com Zod (tamanho máximo, ids existentes no catálogo) e aceitam corpo de até 64 kB. O gabarito só vai ao navegador depois da resposta.
- Gravação + recálculo de domínio em transação, para uma falha não deixar tentativa sem domínio atualizado.
