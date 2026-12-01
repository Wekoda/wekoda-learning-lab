---
name: audit-app
description: Roda a auditoria de qualidade do Wekoda (tipos, testes, conteúdo, ingestão, e2e com axe e responsivo) e registra as saídas reais em docs/VALIDATION.md. Use antes de fechar uma fase ou abrir PR.
---

# Auditoria do app (Fase 7)

Nunca escreva "passou" sem a saída do comando. Depois de uma falha, rode de novo só o que falhou.

1. `npm run typecheck` → sem erros.
2. `npm test` → anote "N passed".
3. `npm run content:check` → "conteúdo ok".
4. `cd tools/ingest && uv run python -m unittest discover -s tests -t .` → "OK" (no Windows, `python` pode ser o atalho da Store).
5. `npx playwright test --trace off` (no PC: `npx playwright install chromium` uma vez). Cobre fluxos, axe em todas as páginas nos temas claro e escuro, 360 px sem rolagem horizontal, teclado e o bloqueio de Host (421).
6. Se algo mudou em conteúdo, chame o reviewer-agent antes do commit (quem escreveu ≠ quem revisou).
7. Registre em `docs/VALIDATION.md`: data, fase, comando, resultado resumido e estado (implementado / testado / parcial / planejado).

Para revisões amplas, use revisores independentes por eixo: segurança, arquitetura, pedagogia (LEARNING_DESIGN), acessibilidade (WCAG 2.2 AA) e funcionalidade. Cada achado vira correção com teste ou pergunta ao Paulo.
