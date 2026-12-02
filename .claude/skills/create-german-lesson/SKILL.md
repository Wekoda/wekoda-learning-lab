---
name: create-german-lesson
description: Cria uma lição de alemão (CEFR A1–B2) do Wekoda em content/german, com vocabulário, leitor e exercícios corretos. Use ao escrever ou refazer uma lição de alemão.
---

# create-german-lesson

1. Leia `docs/LEARNING_DESIGN.md`, o schema `Lesson` e `content/german/sich-vorstellen.json` como modelo.
2. Conceitos na ordem da trilha `content/german/track.json`. Explicações em português, exemplos em alemão, diálogo próprio em blockquote (`> `) para o leitor.
3. `vocab`: gênero, plural (ou `null`), `partizip2` e `perfektAux` conferidos item a item. O leitor gera formas do presente em `src/german/forms.ts`: confira verbos irregulares.
4. O jogo der/die/das usa só substantivos que não aparecem na avaliação nem em itens de memorização de gênero (`genero-artigo-definido`, `evidence: "memorization"`) da verificação rápida ou da prática (`articleGameNouns`); deixe ao menos 4.
5. Fontes com direitos conferidos (ex.: `coffee-break-german`, link-only). Tempos `startS` só depois de a evidência estar no knowledge.db (`ingest-source`), e conferidos por `python -m wekoda_ingest check`.
6. Avaliação com itens novos; lacunas aceitam variantes válidas. `status: "draft"`.
   Cada item de verificação rápida, prática e avaliação com `evidence` pela operação cognitiva (`docs/CONTENT_POLICY.md` regra 7): gênero/artigo de substantivo isolado, plural e forma irregular → `memorization`; regra ou artigo escolhido pelo contexto → `comprehension`; situação inédita → `application` (só `transfer`). O `content:check` exige o campo em lição `validated`/`published`; variantes herdam.
7. `npm run content:check`, `npx vitest run`, reviewer-agent, `validate-knowledge`.
