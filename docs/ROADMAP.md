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
| 7. QA | 🟡 2026-12-01 | 7a: revisões independentes em 5 eixos + conteúdo, skill `audit-app` (ADR-0015). 7b: ciclo de vida das lições (ADR-0016), recibos contra duplicidade, `verify:persistence`, dimensões memorização/compreensão/aplicação e versões alternativas (ADR-0017), Poppler e ASR configurável com benchmark small × large-v3 no PC (ADR-0018), currículo MIT 8.01SC com 56 conceitos (ADR-0019), causa do `legacy-peer-deps` (ADR-0007) | Evidências em `VALIDATION.md` (linhas 7b): 155 testes Vitest, 82 Python, 18 e2e com axe, `verify:persistence` 15/15 e build na nuvem; benchmark, PDF e testes Python rodados no PC. Falta: correções de interface da auditoria, verificação final no PC e aprovação do Paulo |
| 8. Uso diário, iPhone e expansão | 🟡 2026-12-02 | 8.1 sessão do dia, backups versionados com restauração testada, início automático (ADR-0020/0021, `docs/OPERATIONS.md`); 8.2 acesso pelo iPhone via Tailscale (ADR-0022); 8.3 lançamento oblíquo e Perguntas W | 8.1 concluída: testada na nuvem e no PC (PR #9), início automático pela pasta Inicializar (as tarefas agendadas eram desativadas por um otimizador); 8.2 concluída (PR #10: iPhone pela Tailscale, só tailnet, testada no PC e no iPhone); 8.3 concluída (PR #11: lançamento oblíquo e Perguntas W publicadas) |

## Próximos passos imediatos

1. Fechar a Fase 7: integrar as correções de interface da auditoria, repetir a verificação completa na nuvem e no PC e registrar em `VALIDATION.md`.
2. Paulo revisa o PR da Fase 7b e decide quais lições publicar (sem lição `published`, o Painel fica vazio).
3. No PC, depois do merge: `npm ci`, `npm run db:migrate`, `uv run python -m wekoda_ingest register-all` (migração 0003 do `knowledge.db`) e reiniciar o servidor.
4. Fase 8 (PWA, backup, celular na rede de casa) só começa com a aprovação do Paulo; a preparação está em `ARCHITECTURE.md`.
