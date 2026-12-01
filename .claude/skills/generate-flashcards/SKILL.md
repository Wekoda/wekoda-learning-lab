---
name: generate-flashcards
description: Escreve ou revisa os cartões de revisão (campo cards) de uma lição do Wekoda, com recuperação ativa, contexto e um conceito por cartão. Use ao criar ou corrigir cartões de uma lição.
---

# Gerar cartões de revisão

Os cartões vivem no campo `cards` da lição (`content/<disciplina>/<id>.json`) e entram na revisão (ts-fsrs) quando o Paulo conclui a lição. Leia antes `docs/LEARNING_DESIGN.md` (P2, P5, P6) e o schema `Card` em `src/content/schemas.ts`.

## Regras

1. **Um conceito por cartão**, ligado por `conceptIds` a um conceito ensinado na lição (`newConceptId` de uma seção).
2. **Frente pede recuperação**, não reconhecimento: uma pergunta que exige lembrar ou calcular. Evite "Verdadeiro ou falso".
3. **Contexto obrigatório**: uma frase de situação (física) ou frase de exemplo em alemão (o idioma vem da disciplina da lição).
4. **Verso curto e verificável**: resposta + o porquê em uma linha. Números com unidade SI e vírgula decimal.
5. **Nada copiado** de fonte de terceiros além de trechos curtos (`docs/CONTENT_POLICY.md`).
6. **Não repetir itens da avaliação** da lição: o cartão não pode virar gabarito.
7. Alemão: substantivo sempre com artigo e plural; verbo com Perfekt (auxiliar + Partizip II), conferidos na fonte de referência.
8. Física: recalcule todo número do verso; se usar g, use o mesmo valor da lição.

## Passos

1. Liste os conceitos da lição e escolha 1–2 cartões por conceito.
2. Escreva os cartões no JSON.
3. Rode `npm run content:check` e `npx vitest run tests/progress.test.ts`.
4. Peça revisão ao reviewer-agent (quem escreveu não aprova) e registre em `docs/VALIDATION.md`.
