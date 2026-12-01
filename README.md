# Wekoda Learning Lab

Plataforma pessoal para aprender **Física** (dos fundamentos ao nível universitário) e **Alemão** (A1→B2), com conteúdo real ligado às fontes, prática de recuperação, revisão espaçada (FSRS) e medição de domínio por conceito.

> **Estado atual: Fase 4 — MVP em revisão.** O app roda localmente com Painel, Physics Lab, Deutsch Lab e Revisões, gravando o progresso em SQLite no seu computador. Há 1 lição de exemplo de cada matéria, ainda em rascunho (fontes sem licença conferida). Ver `docs/ROADMAP.md`.

## Como rodar (Windows, PowerShell)

Requisitos: Node 24+ (recomendado 26), Git.

```powershell
cd D:\Projetos\wekoda-learning-lab
npm install
$env:WEKODA_DATA_DIR = "D:\WekodaData"
$env:WEKODA_USER_NAME = "Paulo"   # opcional: aparece na saudação do Painel
npm run build
npm start                          # abre em http://127.0.0.1:3000
```

O banco `progress.db` é criado e migrado sozinho na primeira abertura. Para desenvolver com recarga automática: `npm run dev`.

Testes:

```powershell
npm test                     # unidade e integração (Vitest)
npm run typecheck
npm run content:check        # schemas, equações e referências do conteúdo
npx playwright install chromium   # só na primeira vez
npm run test:e2e             # ponta a ponta + acessibilidade (usa um banco novo em .e2e-data)
```

Se `npm install` falhar com erro de certificado (Avast):

```powershell
$env:NODE_EXTRA_CA_CERTS = "$HOME\.config\watch\ca-bundle-avast.pem"
npm install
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
