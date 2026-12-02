# Wekoda Learning Lab

Plataforma pessoal para aprender **Física** (dos fundamentos ao nível universitário) e **Alemão** (A1→B2), com conteúdo real ligado às fontes, prática de recuperação, revisão espaçada (FSRS) e medição de domínio por conceito.

> **Estado atual: Fase 7 (QA) em fechamento.** O app roda localmente (só `127.0.0.1`) com Painel, Hoje, Physics Lab, Deutsch Lab, Revisões, Histórico e Ajustes, gravando o progresso em SQLite no seu computador. Há 3 lições de física e 3 de alemão, todas ainda em `draft` ou `in_review`: até o Paulo publicar alguma, o Painel fica vazio (só lições `published` contam). A Fase 8 (celular na rede de casa) ainda não começou. Ver `docs/ROADMAP.md`.

## Como rodar (Windows, PowerShell)

Requisitos: Node 24+ (recomendado 26), Git.

```powershell
cd D:\Projetos\wekoda-learning-lab
npm ci
$env:WEKODA_DATA_DIR = "D:\WekodaData"
$env:WEKODA_USER_NAME = "Paulo"   # opcional: aparece na saudação do Painel
npm run build
npm start                          # abre em http://127.0.0.1:3000
```

O banco `progress.db` é criado e migrado sozinho na primeira abertura (`npm run db:migrate` faz o mesmo à mão). Para desenvolver com recarga automática: `npm run dev`.

Instale sempre com `npm ci` (o `package-lock.json` é obrigatório). Não use `--force` nem `--legacy-peer-deps`: o erro antigo era um bug do npm 10.9 ao resolver sem lockfile (ADR-0007). Para regenerar o lockfile, use npm 11 ou mais novo.

### Estados das lições

`draft` → `in_review` → `validated` → `published` (→ `archived`). Só lições `published` alimentam progresso, avaliação, cartões e revisão (ADR-0016); publicar exige revisão independente e a aprovação do Paulo. Para ver um rascunho sem gravar nada: `$env:WEKODA_DEV_MODE = "1"` antes do `npm start` (a avaliação fica escondida na prévia).

Testes:

```powershell
npm test                     # unidade e integração (Vitest)
npm run typecheck
npm run content:check        # schemas, equações e referências do conteúdo
npm run verify:persistence   # grava, reinicia o processo e confere numa pasta temporária
$env:PLAYWRIGHT_CHANNEL = "msedge"; npm run test:e2e   # ponta a ponta + axe; no PC usa o Edge instalado (o download do Chromium falha sem IPv6)
cd tools\ingest; uv run python -m unittest discover -s tests -t .   # ingestão (defina WEKODA_POPPLER_BIN)
```

Se `npm ci` falhar com erro de certificado (Avast):

```powershell
$env:NODE_EXTRA_CA_CERTS = "$HOME\.config\watch\ca-bundle-avast.pem"
npm ci
```

O app não chama nenhum serviço externo: fontes, fórmulas e voz do botão "Ouvir" (do próprio navegador) funcionam offline.

## Documentação

| Documento | Para quê |
|---|---|
| [docs/LEARNING_DESIGN.md](docs/LEARNING_DESIGN.md) | **Comece aqui.** Como o app ensina e mede aprendizagem |
| [docs/PRD.md](docs/PRD.md) | Objetivos e escopo do MVP |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Componentes, pastas, stack |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | Conteúdo, banco de conhecimento e progresso |
| [docs/CONTENT_POLICY.md](docs/CONTENT_POLICY.md) | O que se guarda, onde, e por quê |
| [docs/INGESTION.md](docs/INGESTION.md) | Pipeline de fontes e uso da Watch |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decisões de arquitetura (ADRs) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Fases e estado |
| [docs/VALIDATION.md](docs/VALIDATION.md) | Evidências e critérios de aceitação |
| [docs/SOURCES.md](docs/SOURCES.md) | Fontes e licenças |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Visual (Fase 3) |
| [CLAUDE.md](CLAUDE.md) | Regras para o Claude Code |

## Agentes

Nove agentes em `.claude/agents/`: research, architect, ui-ux, physics, german, ingestion, developer, reviewer, qa. Quem escreve nunca aprova o próprio trabalho.
