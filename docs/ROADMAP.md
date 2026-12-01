# Roadmap

Legenda: ✅ concluído com evidência · 🟡 em andamento · ⬜ planejado

| Fase | Estado | Entregáveis | Aceite |
|---|---|---|---|
| 0. Auditoria do ambiente | ✅ 2026-11-30 | Diagnóstico | Versões de Git/npm confirmadas no PC (pendente, ver VALIDATION) |
| 1. Pesquisa e requisitos | ✅ 2026-11-30 | Plano aprovado pelo Paulo | Aprovação registrada nos ADRs 0002, 0004, 0006 |
| 2. Arquitetura e dados | ✅ 2026-11-30 | `CLAUDE.md`, docs, schemas Zod, verificador dimensional, migrações, 9 agentes | Testes passando; revisão do Paulo |
| 3. UI/UX | 🟡 2026-12-01 | Protótipo `design/prototype/`, `DESIGN_SYSTEM.md`, validação axe/responsiva | 0 violações axe em 18 combinações; aguarda aprovação do Paulo |
| 4. MVP | ⬜ | App Next.js, fluxos completos, skills `create-*-lesson` e `validate-knowledge` | Unidade + e2e dos fluxos |
| 5. Ingestão | ⬜ | Adaptadores, `SOURCES.md` completo, 3+3 lições validadas, skill `ingest-source` | Revisão independente por lição |
| 6. Motor de aprendizagem | ⬜ | ts-fsrs, domínio por conceito, metas, skill `generate-flashcards` | Testes do agendador com datas fixas |
| 7. QA | ⬜ | Suíte completa, axe, responsivo, links; skill `audit-app` | Relatório com saídas reais |
| 8. Entrega | ⬜ | PWA, backup, docs finais | App em uso no PC e no celular (rede local) |

## Próximos passos imediatos

1. Paulo revisa `LEARNING_DESIGN.md` (o documento mais importante) e os agentes.
2. Confirmar Git/npm no PC e mover o projeto para `D:\Projetos\wekoda-learning-lab`.
3. Começar a Fase 3 só depois dessa revisão.
