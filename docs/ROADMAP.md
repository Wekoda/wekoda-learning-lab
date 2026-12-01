# Roadmap

Legenda: ✅ concluído com evidência · 🟡 em andamento · ⬜ planejado

| Fase | Estado | Entregáveis | Aceite |
|---|---|---|---|
| 0. Auditoria do ambiente | ✅ 2026-11-30 | Diagnóstico | Versões de Git/npm confirmadas no PC (pendente, ver VALIDATION) |
| 1. Pesquisa e requisitos | ✅ 2026-11-30 | Plano aprovado pelo Paulo | Aprovação registrada nos ADRs 0002, 0004, 0006 |
| 2. Arquitetura e dados | ✅ 2026-11-30 | `CLAUDE.md`, docs, schemas Zod, verificador dimensional, migrações, 9 agentes | Testes passando; revisão do Paulo |
| 3. UI/UX | ✅ 2026-12-01 | Protótipo `design/prototype/`, `DESIGN_SYSTEM.md`, validação axe/responsiva | 0 violações axe em 18 combinações; aprovado pelo Paulo (PR #1) |
| 4. MVP | 🟡 2026-12-01 | App Next.js com persistência local, exercícios, revisões (ts-fsrs), leitor e jogo de artigos; 1+1 lições de exemplo | 48 testes de unidade + 10 e2e passando na nuvem; revisão independente feita e corrigida (ADR-0012); rodado no PC do Paulo em 2026-12-01 (68 testes, build e app no ar; e2e só na nuvem). Skills `create-*-lesson` e `validate-knowledge` ficam para a Fase 5, junto com o conteúdo real |
| 5. Ingestão | 🟡 2026-12-01 | Adaptadores, `SOURCES.md` completo, 3+3 lições validadas, skill `ingest-source` | Adaptadores testados com arquivos de exemplo; 3+3 lições com revisão independente (física `in_review`, alemão `draft`); ingestão real no PC feita em 2026-12-01 (1 episódio do Coffee Break, 63 segmentos); falta a aprovação final do Paulo |
| 6. Motor de aprendizagem | 🟡 2026-12-01 | Retenção ajustável, fila diária com limite e intercalação, recomendações explicadas, prática intercalada, histórico (minutos, acerto, calibração, retenção, eventos, critérios do §8), autoavaliação, telas Hoje/Histórico/Ajustes, skill `generate-flashcards` (ADR-0014) | 16 testes de unidade novos com datas fixas + 12 e2e com axe; falta aprovação do Paulo |
| 7. QA | 🟡 2026-12-01 | Revisões independentes em 5 eixos + conteúdo, correções, skill `audit-app` (ADR-0015) | 68 testes de unidade, 30 Python, 13 e2e com axe passando na nuvem; falta aprovação do Paulo e rodar no PC |
| 8. Entrega | ⬜ | PWA, backup, docs finais | App em uso no PC e no celular (rede local) |

## Próximos passos imediatos

1. Paulo roda o MVP no PC (`npm install`, `npm test`, `npm run build`, `npm start`) e revisa o PR da Fase 4.
2. Conferir licenças de OpenStax e CEFR em `docs/SOURCES.md` para as lições saírem de `draft`.
3. Fase 5: ingestão e 3+3 lições validadas.
