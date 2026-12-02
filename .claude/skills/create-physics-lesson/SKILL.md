---
name: create-physics-lesson
description: Cria uma lição de física do Wekoda (JSON em content/physics) seguindo o desenho pedagógico, com equações verificadas e fontes conferidas. Use ao escrever ou refazer uma lição de física.
---

# create-physics-lesson

1. Leia `docs/LEARNING_DESIGN.md`, o schema `Lesson` em `src/content/schemas.ts` e uma lição existente como modelo (`content/physics/lancamento-obliquo.json`).
2. Escolha o conceito na trilha (`content/physics/track.json`); a lição ensina conceitos novos na ordem dos pré-requisitos.
3. Fontes: só as de `content/sources` com direitos conferidos. Texto 100% próprio. OpenStax: só `locator` de seção, sem `quote` e sem buscar o texto do livro.
4. Estrutura: ativação com previsão, seções curtas com verificação rápida, exemplo resolvido, prática (≥4), avaliação (≥5) com itens novos, 3 cartões. Distratores com feedback que ataca concepções erradas comuns.
5. Equações com dimensões declaradas (o verificador dimensional roda no `content:check`). Recalcule cada número duas vezes; numéricos com `relativeTolerance` e `solution`.
6. Cada item de verificação rápida, prática e avaliação com `evidence` pela operação cognitiva (`docs/CONTENT_POLICY.md` regra 7): só lembrar fórmula/definição → `memorization`; interpretar, explicar ou calcular com a lei → `comprehension`; contexto novo → `application` (só `transfer`). O `content:check` exige o campo em lição `validated`/`published`; variantes herdam.
7. `status: "draft"`. Rode `npm run content:check` e `npx vitest run`.
8. Revisão independente (reviewer-agent); depois `validate-knowledge`.
