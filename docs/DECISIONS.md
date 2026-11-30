# Registro de decisões (ADR)

Formato: contexto → decisão → consequências. Status: `proposta`, `aceita`, `substituída`.

## ADR-0001 — App local com conteúdo pré-processado — aceita (2026-11-30)

**Contexto.** O app deve funcionar sem chamar a API do Claude a cada interação e sem custos recorrentes.
**Decisão.** Conteúdo é gerado e revisado no Claude Code e publicado como JSON em `content/`; o app só lê. Next.js roda localmente.
**Consequências.** Zero custo de API em uso; atualizar conteúdo exige um ciclo de curadoria. Acesso fora de casa fica para depois.

## ADR-0002 — Pasta no D: e repositório GitHub privado — aceita (2026-11-30)

**Contexto.** C: com ~12 GB livres; D: com ~277 GB. Paulo pediu "mover para o local com mais espaço" e "utilizar repositório remoto".
**Decisão.** Projeto em `D:\Projetos\wekoda-learning-lab`; dados locais em `D:\WekodaData`; remoto privado `Wekoda/wekoda-learning-lab` no GitHub.
**Consequências.** O GitHub guarda código, docs e conteúdo publicado; bancos e mídia nunca vão para o remoto. A pasta antiga `C:\Users\ASUS\wekoda-learning-lab` (só `git init` vazio) pode ser apagada pelo Paulo.

## ADR-0003 — `node:sqlite` em vez de better-sqlite3 — proposta (2026-11-30)

**Contexto.** better-sqlite3 é um módulo nativo; no Windows, com o Avast interceptando HTTPS, downloads de binários e compilação costumam falhar. O Node 26 traz SQLite embutido (`node:sqlite`) com FTS5.
**Decisão.** Usar `node:sqlite` com SQL escrito à mão e migrações versionadas. Sem ORM por enquanto.
**Consequências.** Zero dependência nativa. A API ainda é marcada como experimental pelo Node (mostra aviso). Se mudar, só `src/db/` é afetado. Rever na Fase 4 se um ORM (Drizzle) passar a suportar `node:sqlite` de forma estável.

## ADR-0004 — Três camadas de dados e banco de conhecimento — aceita (2026-11-30)

**Contexto.** Paulo: "fazer um banco de dados para trabalhar como memória, assim não perdemos nenhuma informação e pode ser consultada", sem gastar muito espaço.
**Decisão.** `knowledge.db` local guarda evidências integrais segmentadas e indexadas; `content/` guarda só o que o projeto escreveu; mídia é descartada. Ver `docs/CONTENT_POLICY.md`.
**Consequências.** Nada se perde e a busca é instantânea; nenhum material integral de terceiros é publicado. Backup local dos dois `.db` é necessário.

## ADR-0005 — Conceito como unidade de domínio — aceita (2026-11-30)

**Contexto.** "Não confunda exposição ao conteúdo com domínio efetivo." Paulo pediu prioridade para "uma linha de pensamento que faça sentido para um verdadeiro aprendizado".
**Decisão.** Domínio é medido por conceito, a partir de tentativas e revisões; exposição é registrada à parte. Limiares iniciais: avaliação ≥ 80% + 2 revisões espaçadas (1ª após ≥ 1 dia) = dominado; revisão bem-sucedida com intervalo ≥ 21 dias = retido. Ver `docs/LEARNING_DESIGN.md` §5.
**Consequências.** Limiares são hipóteses; serão ajustados com dados reais.

## ADR-0006 — Watch só na curadoria, motor local explícito — aceita (2026-11-30)

**Contexto.** Paulo pediu pesquisar a melhor forma de usar a Watch. Existe `GEMINI_API_KEY` no ambiente; no modo `auto` a Watch enviaria vídeos ao Google.
**Decisão.** Sempre `--engine local`, `--out-dir D:\ClaudeWatch\runs`, primeira passada `--detail transcript`. Ver `docs/INGESTION.md`.
**Consequências.** Nada sai do PC; transcrição sem legenda é lenta em CPU.

## ADR-0007 — `.npmrc` com `legacy-peer-deps` — proposta (2026-11-30)

**Contexto.** Na instalação de teste (npm 10.9.9) o `npm install` falhou com "Cannot read properties of null (reading 'edgesOut')" ao resolver dependências opcionais do Vitest 4.1.
**Decisão.** `legacy-peer-deps=true` no `.npmrc` do projeto.
**Consequências.** Verificar no PC do Paulo (npm atualizado) se ainda é necessário; remover se não for.
