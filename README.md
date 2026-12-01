# Wekoda Learning Lab

Plataforma pessoal para aprender **Física** (dos fundamentos ao nível universitário) e **Alemão** (A1→B2), com conteúdo real ligado às fontes, prática de recuperação, revisão espaçada (FSRS) e medição de domínio por conceito.

> **Estado atual: Fase 3 — design (aguarda aprovação).** Há um protótipo navegável em `design/prototype/index.html`, com dados de exemplo; o app ainda não foi implementado. O que existe e está testado: schemas de conteúdo, verificador dimensional de equações, os bancos locais e a validação de acessibilidade do protótipo. Ver `docs/ROADMAP.md` e `docs/DESIGN_SYSTEM.md`.

## Como rodar (Windows, PowerShell)

Requisitos: Node 24+ (recomendado 26), Git.

```powershell
cd D:\Projetos\wekoda-learning-lab
npm install
$env:WEKODA_DATA_DIR = "D:\WekodaData"
npm test
npm run db:migrate
```

Se `npm install` falhar com erro de certificado (Avast):

```powershell
$env:NODE_EXTRA_CA_CERTS = "$HOME\.config\watch\ca-bundle-avast.pem"
npm install
```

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
