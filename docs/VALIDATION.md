# Validação e evidências

Regra: nada é marcado como concluído sem evidência registrada aqui (comando + resultado, captura, ou revisão).

Estados usados no projeto: **implementado** · **testado** · **parcial** · **planejado**.

## Registro

| Data | Fase | O que | Evidência | Estado |
|---|---|---|---|---|
| 2026-11-30 | 2 | Schemas de conteúdo (Zod) | `npm test` → 3 arquivos, 22 testes passando (ambiente de nuvem, Node 22.23.5) | testado |
| 2026-11-30 | 2 | Verificador dimensional e numérico | `tests/dimensions.test.ts` (6 testes) | testado |
| 2026-11-30 | 2 | Migrações knowledge/progress + FTS5 | `tests/migrations.test.ts` (5 testes); `npm run db:migrate` aplicou `0001_init.sql` nos dois bancos | testado |
| 2026-11-30 | 2 | Typecheck | `npx tsc --noEmit` sem erros | testado |
| 2026-11-30 | 0 | Git e npm no PC | Pendente: rodar no PowerShell do Paulo | planejado |
| 2026-11-30 | 2 | Testes no PC do Paulo (Node 26, Windows) | Pendente | planejado |

## Validação de conteúdo (obrigatória para status `validated`)

1. `npm run content:check` passa (schemas + equações).
2. **Física**: toda equação com variáveis, unidades SI, hipóteses e ≥ 1 caso numérico; verificação dimensional passa; exemplos resolvidos recalculados; simulação comparada com solução analítica.
3. **Alemão**: gênero e plural de todo substantivo, conjugação e auxiliar do Perfekt conferidos contra fonte de referência registrada; nível CEFR coerente com os descritores.
4. Cada afirmação ligada a um `SourceRef` com evidência no `knowledge.db` ou fonte acadêmica.
5. Revisão do reviewer-agent registrada (quem escreveu ≠ quem revisou).
6. Aprovação do Paulo para mudanças críticas.

## MVP — critérios de aceitação

- [ ] Dashboard com dados reais do banco (revisões, continuar, minutos vs. meta, domínio).
- [ ] Navegação por mouse, toque e teclado entre as 5 áreas.
- [ ] 3 lições de mecânica validadas.
- [ ] 3 lições A1 validadas.
- [ ] Equações com KaTeX, tabela de variáveis e testes passando.
- [ ] Simulação de lançamento oblíquo com hipóteses e teste contra a solução analítica.
- [ ] Exercícios com feedback por alternativa, gravados como tentativas.
- [ ] Flashcards com contexto agendados por ts-fsrs.
- [ ] Progresso persiste após reiniciar (e2e).
- [ ] Biblioteca com busca e filtros.
- [ ] Layout de 360 a 1440 px, claro e escuro, sem rolagem horizontal.
- [ ] axe sem violações graves.
- [ ] Nenhuma API paga; nenhuma transcrição integral no repositório.
- [ ] Docs descrevem o estado real.
