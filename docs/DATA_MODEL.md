# Modelo de dados

> Status: **implementado como schema, sem dados** (Fase 2). Fonte da verdade: `src/content/schemas.ts` (conteúdo) e `db/migrations/*/` (bancos). Este documento explica o porquê; se divergir do código, o código vale e este arquivo deve ser corrigido.

## Três lugares, três propósitos

| Onde | Formato | Quem escreve | Propósito |
|---|---|---|---|
| `content/` (Git) | JSON validado por Zod | Agentes + revisão | O que o app ensina |
| `knowledge.db` (local) | SQLite + FTS5 | Pipeline de ingestão | Memória de evidências das fontes (`docs/CONTENT_POLICY.md`) |
| `progress.db` (local) | SQLite | O app | Histórico e domínio do aluno |

## Conteúdo (`src/content/schemas.ts`)

```
Concept ◄─── prerequisites (grafo)
   ▲
   │ conceptIds / newConceptId
   │
Lesson ── sections[] ── quickCheck[]: Exercise
  │ ├── equations[]: Equation ── variables[] (unidade SI + dimensão), assumptions[], testCases[]
  │ ├── activation[] / practice[] / assessment[]: Exercise (multiple_choice | numeric | cloze)
  │ ├── cards[]: Card (sempre com contexto)
  │ ├── vocab[]: Vocab (noun: der/die/das + plural; verb: separável, irregular, haben/sein, Partizip II)
  │ └── sourceRefs[]: SourceRef ──► Source (ficha pública)
```

Regras garantidas pelo schema (com testes em `tests/schemas.test.ts`):

- No máximo 4 objetivos por lição; 1 a 3 itens de verificação por seção; UM conceito novo por seção.
- Múltipla escolha com exatamente uma correta e feedback em **cada** alternativa.
- Itens de avaliação não podem repetir itens de prática.
- Seções só referenciam equações definidas na lição.
- `SourceRef` exige tempo ou página; trecho citado ≤ 300 caracteres.
- Substantivos alemães exigem gênero e plural; verbos exigem auxiliar do Perfekt e Partizip II.

Equações são verificadas por `src/content/dimensions.ts`: os dois lados precisam ter a mesma dimensão (M, L, T, I, Θ, N, J), somas só entre grandezas de mesma dimensão, argumentos de seno/cosseno adimensionais, e cada caso numérico dentro da tolerância.

## knowledge.db (`db/migrations/knowledge/`)

| Tabela | Papel |
|---|---|
| `source` | Metadados, licença, modo de uso (`embed`/`quote`/`link-only`), confiabilidade, data de checagem de direitos |
| `segment` | Evidência com tempo ou página: legenda, ASR, documento, nota visual, texto do usuário; com proveniência |
| `segment_fts` | Índice FTS5 (sem acentos) mantido por gatilhos |
| `curation_note` | Resumos, conceitos identificados, dúvidas, conflitos entre fontes |
| `injection_flag` | Instruções suspeitas encontradas em conteúdo externo |
| `ingestion_run` | Auditoria de cada execução do pipeline: adaptador, status, etapa, entrada, sha256, licença e atribuição copiadas, `model`/`device`/`compute_type`, `profile` (0004), `tool_version` (sempre preenchida desde a 0004), `meta_json` |
| `document_page` | Estado de cada página de PDF ingerido (`text`, `needs_ocr`, `blank`), índice físico e rótulo (0002) |
| `ingested_item` | Itens já ingeridos por chave de conteúdo (sha256 ou feed + guid) e variante, contra duplicidade (0002) |
| `transcription` | Cache e metadados de cada transcrição gerada (0002, reconstruída na 0004); sempre `kind = 'asr'` |

### `transcription` (migração `knowledge/0004`)

| Coluna | Conteúdo |
|---|---|
| `media_sha256`, `media_bytes` | Arquivo transcrito |
| `model`, `language`, `clip_start`, `clip_end`, `device`, `compute_type`, `chunk_s`, `batch_size`, `watch_version` | **Chave de cache** (configuração efetiva; `language` = idioma forçado ou `auto`; `chunk_s`/`batch_size` 0 = não usado; `watch_version` '' = desconhecida, casa com qualquer uma). Única por fonte |
| `profile` | Perfil usado (`dev`, `en-validado`, `en`, `de`, `multilingue`, `manual`; `legado` antes da 0004). Só metadado |
| `provenance`, `run_id`, `source_id` | Segmentos gravados e a execução que os gravou |
| `wall_s`, `audio_duration_s`, `rtf` | Tempo de processamento, duração do áudio processado e razão entre os dois |
| `language_requested`, `language_detected` | Idioma pedido (`de`/`en`/`pt`/`mixed`) e o identificado pela saída (`não identificado` se nada ou se o idioma foi forçado) |
| `model_version`, `tool_version` | O que a saída informou (`não informado` se nada) e a versão da Watch |
| `config_json`, `quality_json` | Perfil e origem de cada escolha, trechos e leitura dos tempos; indicadores de qualidade que vieram |
| `review_status`, `reviewed_by`, `reviewed_at`, `review_note` | Revisão humana (`unreviewed`, `reviewed`, `rejected`); o banco exige quem e quando fora de `unreviewed` |

Outras colunas novas da 0004: `source.asr_json` (bloco `asr` da ficha) e `segment.meta_json` (idioma pedido e identificado, tempos originais das deixas e qualidade da janela).

## progress.db (`db/migrations/progress/`)

| Tabela | Papel | Conta para domínio? |
|---|---|---|
| `study_session` | Reservada (sem uso no app: o tempo vem de `attempt.duration_ms` e `review_log`) | Não |
| `lesson_view` | Exposição (abriu/leu) | **Não** |
| `lesson_progress` | Onde parou, status da lição | Não |
| `attempt` | Cada resposta, contexto (verificação/prática/avaliação/intercalada), confiança declarada | Sim |
| `card_state` | Estado FSRS do cartão | — |
| `review_log` | Cada revisão com estado anterior (permite recalcular e otimizar FSRS) | Sim |
| `concept_mastery` | Estimativa derivada; é recalculada a cada tentativa ou revisão do conceito (não há comando para recalcular tudo) | Resultado |
| `word_status` | Leitor do Deutsch Lab (nova/aprendendo/conhecida) | Não |
| `goal`, `note` | Metas (`goal`); `note` reservada, sem uso no app | Não |

`content_version` é gravado nas tentativas para que uma correção de lição não invalide o histórico.

## Fase 4: o que mudou

- Migração `progress/0002_cards_mvp.sql`: coluna `learning_steps` em `card_state` (ts-fsrs 6) e tabela `card` com o texto de cada cartão (`kind` = `lesson` ou `word`, `concept_ids` em JSON). Cartões de lição são copiados de `content/` quando a lição é concluída; cartões de palavra nascem no leitor.
- `content/<disciplina>/track.json`: trilha com os conceitos em ordem de pré-requisito (schema `Track`).
- `Source.rightsCheckedAt` pode ser `null` enquanto a fonte está em `draft`; fonte `validated` exige a data.
- `SourceRef.locator`: localizador textual ("Seção 4.3") quando não há página nem tempo.
- Convenção de conteúdo do alemão: linhas que começam com `> ` no `body` de uma seção são o texto do leitor (palavras tocáveis).

## Fase 6: o que mudou

- Migração `progress/0003_motor.sql`:
  - `setting(key, value, updated_at)`: retenção desejada. O limite diário de revisões fica em `goal` (`reviews_per_day`), junto com as outras metas.
  - `mastery_event(concept_id, from_state, to_state, at)`: cada mudança de estado de domínio (histórico).
  - `reflection(lesson_id, text, self_rating 1–3, created_at)`: autoavaliação ao concluir a lição. **Não conta para domínio.**
  - Índices em `attempt(attempted_at)` e `review_log(reviewed_at)`.
- Metas (`goal`): `minutes_per_day`, `concepts_per_week`, `reviews_per_day`.
- Tentativas da prática intercalada usam `context = 'interleaved'` (já previsto na 0001).

## Fase 7: o que mudou

- Sem migração nova. `dailyQueue().dueTotal` conta todos os vencidos com `COUNT(*)` (antes parava em 500).
- Toda gravação que recalcula domínio roda em transação; `PRAGMA busy_timeout = 5000`.
- Limitação conhecida: `concept_ids` em `attempt` é JSON; consultas por conceito leem as tentativas e filtram no app. Uma tabela `attempt_concept` com índice resolveria se o volume crescer (fica como pergunta ao Paulo).

## Ciclo de vida das lições

`Lesson.status` usa `LessonStatus` (`src/content/schemas.ts`): `draft` → `in_review` → `validated` → `published` → `archived`. Fontes continuam com `ValidationStatus` (`draft`, `in_review`, `validated`, `deprecated`). Nenhuma lição existente mudou de estado com esta regra.

| Estado | Catálogo | Página da lição | Grava no progress.db |
|---|---|---|---|
| `draft`, `in_review`, `validated` | Visível, com o estado escrito | Resumo com aviso (objetivos, roteiro, fontes), sem exercícios; inteira em modo prévia com `WEKODA_DEV_MODE=1` | Nunca |
| `published` | Visível | Inteira | Sim |
| `archived` | Oculta por padrão; aparece no filtro "Arquivada" | Como as não publicadas | Nunca |

- `content:check`: `validated` **e** `published` exigem que toda fonte em `sourceRefs` seja `validated` (e o schema de `Source` exige `rightsCheckedAt` em fonte validada). `archived` não exige nada a mais.
- Conceitos de `track.json` sem lição ativa (não arquivada) aparecem no catálogo como **planejado**, na ordem da trilha (`curriculum()` em `src/content/lifecycle.ts`).

**Escopo de aprendizagem no progress.db.** Sem migração nova e sem apagar dados. `registerCatalog` cria tabelas temporárias por conexão a partir do catálogo, só com o que pertence a lições `published` (`learningScope()`):

- `scope_lesson` (ids de lição), `scope_exercise` (exercícios de todas as seções + `artigo-<lema>` do jogo de artigos), `scope_card` (cartões da lição + `palavra-<lema>` do vocabulário), `scope_concept` (conceitos tocados), além de `concept_section` (agora só de lições publicadas).
- Toda consulta de domínio, fila, avaliação e indicador filtra por elas: `evidenceFor`, `dueCards`, `dailyQueue`, `dashboard`, `lessonStatuses`, `viewedSections`, `conceptStats`, `exerciseHistory`, `history`, `masteredLast7Days`, `designCriteria`, `reflections`, `masteryStates`, `assessmentResult`/`assessmentLocks`.
- As funções que gravam recusam (`NotPublishedError`) o que está fora do escopo: `recordView`, `recordAttempt`, `completeLesson`, `addLessonCards`, `setWordStatus`, `reviewCard`, `saveReflection`.
- Falha fechada: sem `registerCatalog`, as tabelas existem vazias e nada conta.
- Ao registrar o catálogo, o domínio em cache (`concept_mastery`) dos conceitos que já têm estado é recalculado só com a evidência do escopo, **sem** gravar `mastery_event` (é correção do cache, não mudança de desempenho). Se a lição for publicada de novo, a evidência antiga volta a contar.
- Limitações: cartões de palavra são ligados ao lema, não à lição; uma palavra marcada numa lição em rascunho volta a contar se outra lição publicada tiver o mesmo lema no vocabulário. `mastery_event` não guarda a origem; o histórico mostra só eventos de conceitos que alguma lição publicada toca.

## Condições do Paulo nas ADRs 0014 e 0015: duplicidade, persistência, dimensões e variantes

**Duplicidade (migração `progress/0004_idempotencia.sql`).**

- `action_receipt(key PK, action, subject, created_at, result_json)`: toda Server Action que grava (`submitAttempt`, `finishLesson`, `rateCard`, `updateSettings`, `addReflection`, `markWord`, `answerArticle`) recebe uma chave UUID gerada no navegador por envio (`src/lib/idempotency.ts`; `crypto.randomUUID` com alternativa por `getRandomValues` fora de contexto seguro). `idempotent()` em `src/db/progress.ts` grava a chave na MESMA transação da gravação; repetir a chave devolve `result_json` sem gravar; a mesma chave com outra ação ou outro alvo é recusada; chave fora do formato (36 caracteres, UUID) é recusada antes de abrir a transação. Se a ação falha, nem a chave fica. Resposta que não grava nada (item de avaliação travado, versão velha do exercício, conclusão com avaliação incompleta) também não deixa recibo (`noReceipt`): a mesma chave, reenviada quando a situação mudar, é avaliada de novo. Modo prévia não grava nem a chave.
- `tx()` usa `BEGIN IMMEDIATE`: a leitura que decide a gravação acontece já com a trava de escrita.
- Guardas naturais: revisão com a versão que a tela mostrou (`card_state.reps` + `last_review`); se o cartão já mudou, nada é gravado e a ação responde `stale`. Leitura, conferência, `review_log`, `card_state` e recálculo de domínio na mesma transação. Concluir lição já concluída não muda `lesson_progress` nem duplica cartões. `lesson_view`: no máximo uma linha por lição e seção (seção nula = abertura) por dia local (nada lê a quantidade de visitas); por isso `recordLessonView` não usa chave de idempotência (um recibo por visita só acumularia linhas: 20 visitas = 20 recibos para 1 linha). Autoavaliação com o mesmo texto e nota no mesmo dia não duplica.
- Os recibos não expiram (uma linha pequena por envio).

**Persistência.** `openProgressDb(dataDir)` é o único caminho de abertura + migração (app, testes e `npm run verify:persistence`). O script grava num processo e confere em outro, sempre numa pasta temporária.

**Dimensões (sem migração).** `src/learning/dimensions.ts` calcula por conceito, só com evidência de lições publicadas. A dimensão de cada item vem da operação cognitiva (decisão do Paulo, 2026-12-02): campo opcional `Exercise.evidence` (`memorization` | `comprehension` | `application`); sem ele, a regra pelo nível (`transfer` → aplicação; `recognition`/`guided`/`open` → compreensão), aceita só em rascunho: lição `validated`/`published` precisa do campo em todo item de verificação rápida, prática e avaliação. `content:check` recusa `application` fora de `transfer`, item `transfer` marcado como outra coisa e variante com dimensão diferente da do item base (variantes herdam). Memorização = cartões (última revisão lembrada, estabilidade FSRS) + itens de memorização, incluindo todas as jogadas do jogo der/die/das; taxa sobre o conjunto; lembranças espaçadas de cartões e de itens (acerto ≥ 1 dia depois da tentativa contada anterior). Compreensão e aplicação: itens dessas dimensões. Por item vale a última tentativa contável (regra da ADR-0012). Estados: sem evidência / em desenvolvimento / sólido, com limiares hipotéticos em `DIMENSION_THRESHOLDS`. A tabela temporária `scope_item(id, level, dimension, assessment, concept_ids)` traz nível, dimensão e papel de cada exercício publicado (`scopeItems()` em `src/content/lifecycle.ts`; jogadas: `ARTICLE_GAME_ITEM`).

**Regra de domínio com aplicação.** Se a avaliação publicada do conceito tem item `transfer`, dominar exige que pelo menos um desses itens esteja certo na última tentativa contável, além de avaliação ≥ 80% e 2 revisões espaçadas (`computeMastery`, `MasteryDetail.transferItems/transferCorrect`). Para essa regra não virar cadeado, `content:check` recusa item `transfer` de avaliação que marque um conceito pré-requisito da própria lição (a lição ficaria bloqueada até o conceito ser dominado, e o conceito só se dominaria respondendo a lição).

**Variantes (migração `progress/0005_variantes.sql`).** `Exercise.variants` (opcional): versões com id próprio, mesmo tipo, nível e conceitos, e as mesmas regras de resposta; `content:check` confere ids únicos no catálogo e lacunas do cloze iguais às respostas (vale também para o item base). `attempt.variant_id` guarda a versão corrigida (NULL = base); `exercise_id` continua sendo o item base, então domínio, trava diária e estatísticas não mudam. Seleção em `src/learning/variants.ts`. **O servidor escolhe a versão, não o navegador:** dentro da transação do `submitAttempt`, recalcula a versão esperada (última tentativa + dia local) e só corrige se o `variantId` recebido for ela; fora da avaliação, também aceita a versão da última tentativa ("Tentar de novo" no mesmo cartão); na avaliação, nunca. Qualquer outra versão responde `stale`, sem gravar e sem recibo, e a tela recarrega o item (é o que acontece também na virada da meia-noite). Item de avaliação travado mostra a versão da última tentativa; a nova só aparece quando o item libera (`shownVersion`).

**Modo prévia.** A avaliação fica oculta (só a contagem de itens) e o servidor recusa corrigir item de avaliação: ver o gabarito antes da publicação estragaria a "avaliação não vista". `wordStatuses` filtra pelo escopo de lições publicadas.

## Migrações

`npm run db:migrate` aplica em `WEKODA_DATA_DIR` cada arquivo `.sql` uma única vez (tabela `_migration`), dentro de transação. Nunca editar uma migração já aplicada: criar `0002_…sql`.
