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
4. **Ciclo de vida das lições** (`src/content/lifecycle.ts`; dados em `docs/DATA_MODEL.md`): só lição `published` entra no fluxo 1 e 2 e nos indicadores, recomendações, prática intercalada, leitor e jogo de artigos. As demais aparecem no catálogo (`/fisica`, `/alemao`) com o estado escrito, junto com os conceitos planejados da trilha; filtro por estado em `?status=` (links, funciona sem JavaScript; arquivadas ocultas por padrão).

## Variáveis de ambiente

| Variável | Uso |
|---|---|
| `WEKODA_DATA_DIR` | Pasta dos bancos locais (padrão `./data`). |
| `WEKODA_CONTENT_DIR` | Pasta do conteúdo (padrão `./content`). Os testes e2e apontam para a cópia de teste gerada por `e2e/prepare-content.ts` em `.e2e-data/content`, com lições marcadas como publicadas. O app não tem nenhum interruptor que trate rascunho como publicado. |
| `WEKODA_DEV_MODE` | Só `1` liga o **modo de desenvolvimento/administração**: lição não publicada abre inteira em "Modo prévia: nada é gravado". Verificação rápida, prática e jogo de artigos são corrigidos no servidor sem gravar; a avaliação fica oculta (só a contagem de itens) e o servidor recusa corrigi-la, para não estragar a avaliação real; concluir lição, marcar palavra, autoavaliação e prática intercalada continuam recusados. Lição publicada se comporta igual com ou sem a variável. |
| `WEKODA_ALLOWED_HOSTS` | Hosts aceitos pelo `src/proxy.ts`. |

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
- Gravação + recálculo de domínio em transação (`BEGIN IMMEDIATE`), para uma falha não deixar tentativa sem domínio atualizado.
- Toda Server Action que grava exige chave de idempotência (UUID por envio) gravada em `action_receipt` na mesma transação (exceção: `recordLessonView`, protegida pela guarda de uma visita por lição e seção por dia); revisão confere a versão do cartão que a tela mostrou. Botões ficam travados (`aria-disabled`/`aria-busy`) durante o envio. Ver `docs/DATA_MODEL.md`.
- `npm run verify:persistence` grava e confere em processos separados, numa pasta temporária (nunca em `WEKODA_DATA_DIR`).
- Lição não publicada nunca grava: a checagem é dupla e no servidor (Server Action pelo estado da lição; `src/db/progress.ts` pelo escopo de aprendizagem montado a partir do catálogo). A UI só reflete.

## Backup e recuperação dos bancos locais (manual, Fase 7)

> **Fase 8:** automatizado, versionado e com restauração testada (ADR-0021). O procedimento atual está em `docs/OPERATIONS.md`; o manual abaixo continua válido como alternativa.

Os dois bancos (`knowledge.db` e `progress.db`, em `WEKODA_DATA_DIR`) não vão ao Git e são a única cópia do histórico do Paulo. Até a Fase 8 automatizar, o procedimento é manual e vale antes de toda migração, atualização de versão ou publicação de lições.

**Fazer o backup** (com o servidor parado ou ocioso; usa a API de backup do SQLite, que gera uma cópia consistente mesmo com WAL — copiar o arquivo `.db` sozinho pode perder o que está no `-wal`):

```powershell
$dest = "D:\WekodaData\backups\$(Get-Date -Format yyyy-MM-dd-HHmm)"
New-Item -ItemType Directory $dest | Out-Null
foreach ($db in "knowledge.db", "progress.db") {
  py -3 -c "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()" "D:\WekodaData\$db" "$dest\$db"
}
```

**Conferir o backup** (só conta como backup o que passou nesta conferência): para cada cópia, `PRAGMA integrity_check` = `ok`; contagens de `attempt`, `review_log`, `card` (progress) e `source`, `segment` (knowledge) iguais às do original aberto só leitura; sha256 anotado num `MANIFEST.txt` na pasta do backup.

**Recuperar**: parar o servidor; mover os bancos atuais para uma pasta `D:\WekodaData\quebrado-<data>` (não apagar); copiar `knowledge.db` e `progress.db` do backup escolhido para `D:\WekodaData`; apagar `-wal`/`-shm` que tenham sobrado da versão substituída; `npm run db:migrate` (idempotente: só aplica o que faltar) e subir o app. Para voltar a uma versão anterior do código, faça `git checkout` da versão correspondente **e** restaure o backup feito antes da atualização: as migrações só avançam (não há "down"), então o código antigo não deve abrir um banco migrado à frente.

**O que o backup não cobre**: mídia e execuções da Watch (descartáveis por política, `docs/CONTENT_POLICY.md`) e o conteúdo em `content/` (está no Git).

## Preparação para a Fase 8 (celular na rede de casa) — documentado, não implementado

Condição do Paulo na ADR-0015: preparar o acesso seguro pelo celular sem retrabalho estrutural. Nada abaixo está ligado na Fase 7; o app continua só em `localhost`.

- **Um único portão de entrada.** Toda requisição passa por `src/proxy.ts` (hoje: lista de hosts). É ali que a Fase 8 acrescenta a verificação de sessão para hosts que não sejam `localhost`, sem tocar nas páginas.
- **Um único caminho de gravação.** Toda gravação passa pelas Server Actions de `src/app/actions.ts`, que já validam entrada com Zod, exigem chave de idempotência e chamam `src/db/progress.ts`. Uma checagem de sessão entra no começo de cada ação (ou num wrapper comum), sem mudar o banco.
- **Repetição segura de envios.** As chaves de idempotência (`action_receipt`) tornam seguro reenviar depois de queda de Wi-Fi ou de um PWA que tenta de novo. Fora de contexto seguro (`http://` pelo IP), `crypto.randomUUID` não existe; o cliente já usa `crypto.getRandomValues` como alternativa.
- **Um aluno, um banco.** O celular usa o mesmo `progress.db` servido pelo PC; não há sincronização nem `user_id` a acrescentar. Gravações concorrentes de dois aparelhos já são serializadas por `BEGIN IMMEDIATE` + `busy_timeout`.
- **Decisões que ficam para a Fase 8 (precisam de aprovação do Paulo):** forma de autenticação (ex.: senha local com cookie `HttpOnly`/`SameSite=Strict`), HTTPS na rede local (necessário para PWA e service worker; exige certificado local ou serviço de túnel, que é instalação nova), backup do `progress.db` e liberar o IP da máquina em `WEKODA_ALLOWED_HOSTS`.
