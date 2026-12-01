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

## ADR-0008 — UI sem Tailwind, shadcn/ui e Recharts — aceita (2026-12-01)

**Contexto.** A arquitetura listava Tailwind, shadcn/ui e Recharts. O design aprovado na Fase 3 já existe como CSS com tokens próprios (`design/prototype/index.html`), validado com axe.
**Decisão.** O app reaproveita esse CSS (`src/app/globals.css`) e desenha gráficos em SVG próprio. Dependências de UI: só Next.js, React e KaTeX. Dependências só de desenvolvimento: `@playwright/test` 1.63.0 e `@axe-core/playwright` 4.14.1 (testes e2e e de acessibilidade previstos na Fase 4 da arquitetura; não vão para o app).
**Consequências.** Menos pacotes para auditar e atualizar; mudanças visuais começam no protótipo e passam pela mesma validação.

## ADR-0009 — ts-fsrs entra já na Fase 4 — aceita (aprovada pelo Paulo em 2026-12-01)

**Contexto.** O roadmap previa o FSRS na Fase 6, mas o MVP precisa de revisões funcionando e a tabela `card_state` já tem o formato do ts-fsrs.
**Decisão.** `src/learning/scheduler.ts` usa ts-fsrs 6.0.1 (MIT) com parâmetros padrão e sem fuzz. A migração `0002` adiciona `learning_steps` (campo novo do ts-fsrs 6) e a tabela `card` (texto do cartão no banco local, necessário para cartões criados no leitor).
**Consequências.** A Fase 6 fica com o ajuste de parâmetros, metas e a sessão diária intercalada, não com o agendador básico.

## ADR-0010 — Fontes e fórmulas sem rede — aceita (2026-12-01)

**Contexto.** Na revisão do PR #1 ficou pendente: Google Fonts revela o IP do visitante e a CDN do KaTeX executa código de terceiros. A proposta de resolver na Fase 4 foi aprovada junto com o design.
**Decisão.** Fontes via `@fontsource-variable/*` (OFL-1.1, arquivos servidos pelo próprio app) e KaTeX 0.19.1 renderizado no servidor com saída MathML. O navegador não faz nenhum pedido externo.
**Consequências.** O app funciona offline; `npm audit` sem vulnerabilidades em 2026-12-01.

## ADR-0011 — Pré-requisitos: bloqueiam só o que o app consegue medir — aceita (aprovada pelo Paulo em 2026-12-01)

**Contexto.** P1 pede domínio antes de avançar, mas os primeiros conceitos das trilhas ainda não têm lição no app; bloquear por eles travaria tudo.
**Decisão.** Um pré-requisito bloqueia (aviso forte na lição e na lista) só quando é ensinado por uma lição do catálogo e ainda não está dominado. Pré-requisitos sem lição aparecem como aviso de revisão. A leitura nunca é impedida.
**Consequências.** Quando a Fase 5 trouxer lições de base, o bloqueio passa a valer para elas automaticamente (`src/lib/plan.ts`).

## ADR-0012 — Regras contra domínio sem evidência — aceita (aprovada pelo Paulo em 2026-12-01)

**Contexto.** A revisão independente da Fase 4 mostrou três atalhos para "dominado": refazer a avaliação logo depois de ver o gabarito, um lapso apagado por uma revisão minutos depois, e duas revisões espaçadas de cartões diferentes na mesma sessão.
**Decisão.** (1) Cada item de avaliação aceita uma resposta por dia; o app trava o item e mostra quando libera, e só tentativas com ≥ 1 dia da anterior contam. (2) Uma revisão "De novo" zera as revisões espaçadas anteriores do conceito. (3) As 2 revisões espaçadas exigidas precisam estar em sessões separadas por ≥ 20 h. Também: o tipo de tentativa é decidido no servidor, as alternativas são embaralhadas de forma estável por exercício, o jogo der/die/das não usa substantivos da avaliação e a retenção do Painel ignora os passos de aprendizagem do mesmo dia.
**Consequências.** Dominar um conceito leva no mínimo dois dias com revisão. Limiares em `THRESHOLDS` (`src/learning/mastery.ts`) continuam hipóteses a calibrar na Fase 6.

## ADR-0013 — Ingestão só de fontes com download oficial — aceita (aprovada pelo Paulo em 2026-12-01)

**Contexto.** A conferência de licenças da Fase 5 mostrou que os Termos do YouTube proíbem baixar conteúdo e acessar o serviço por meios automatizados sem permissão, e que o OpenStax é CC BY-NC-SA 4.0 e pede que o texto não alimente IA generativa. O Paulo escolheu "só downloads oficiais" e pediu o Coffee Break German como base.
**Decisão.** Os adaptadores (`tools/ingest`, Python com uv e só biblioteca padrão) gravam evidência apenas de: arquivos do `<enclosure>` de feeds RSS oficiais, downloads oferecidos pelo próprio autor (ex.: MIT OCW), legendas/arquivos locais e texto do usuário. YouTube entra só como link ou player oficial, com metadados via oEmbed. O texto do OpenStax não entra no banco. A Watch roda sempre com `--engine local`.
**Consequências.** Menos fontes de vídeo no começo; o Coffee Break German e o MIT OCW cobrem alemão e física. Liberar o YouTube exige nova decisão.
**Condições do Paulo na aprovação.** Preservar rastreabilidade, licença e atribuição das fontes; Watch só com arquivos locais cujo processamento é autorizado; cache e prevenção de duplicidade; falhas de ingestão registradas sem interromper o pipeline.

## ADR-0014 — Motor de aprendizagem: fila diária, ajustes e recomendações explicadas — aceita (aprovada pelo Paulo em 2026-12-01)

**Contexto.** A Fase 6 pede revisão espaçada, histórico de desempenho e recomendações a partir de resultados reais. O desenho pedagógico (§6, P4, P8, P9, §8) exige ciclo diário curto, intercalação, nenhuma métrica de exposição e critérios de sucesso medidos.
**Decisão.**
1. **Retenção desejada ajustável** (80–97%, padrão 90%) em `setting`; o ts-fsrs usa um agendador por valor de retenção. Mudança vale para as próximas notas; vencimentos já marcados não são recalculados.
2. **Fila diária com limite** (`reviewCap`, padrão 60, conta revisões já feitas hoje). O excedente fica para o dia seguinte, sem castigo. A fila alterna disciplina e evita dois cartões seguidos da mesma lição.
3. **Recomendações por regras, sem modelo opaco** (`src/learning/recommend.ts`, função pura): revisões vencidas → reforço (esquecimentos ou ≥ 3 tentativas com ≥ 40% de erro em 14 dias) → avaliação incompleta → próxima lição liberada ou o que falta para liberar → prática intercalada → equilíbrio entre laboratórios → calibração. Toda recomendação mostra o motivo com os números.
4. **Prática intercalada** só com itens de prática e verificação rápida de conceitos já praticados (nunca avaliação), no máximo 2 por conceito, gravada com contexto `interleaved`. Conta como prática, não como avaliação para domínio.
5. **Histórico** registra mudanças de estado em `mastery_event`; autoavaliação em `reflection` não é evidência de domínio.
6. **Critérios do §8** calculados no app: retenção espaçada em 4 semanas × alvo, acerto de primeira na avaliação dos conceitos dominados (meta 70%), lições concluídas com autoavaliação.
**Consequências.** Sem dependência nova. As regras são simples e testáveis; um otimizador de parâmetros do FSRS fica para depois de existir histórico suficiente (o `review_log` já guarda o necessário).
**Condições do Paulo na aprovação.** Retenção inicial de 90%, ajustável; domínio só por evidência objetiva de desempenho; diferenciar memorização, compreensão e aplicação; recomendações explicáveis e baseadas em indicadores reais.

## ADR-0015 — Endurecimento da Fase 7 (QA) — aceita (aprovada pelo Paulo em 2026-12-01)

**Contexto.** Cinco revisões independentes (segurança, arquitetura, pedagogia, acessibilidade, funcionalidade) apontaram riscos que não dependem de funcionalidade nova.
**Decisão.**
1. **Host permitido** (`src/proxy.ts`): o app só responde a `127.0.0.1` e `localhost` (lista em `WEKODA_ALLOWED_HOSTS`); outro `Host` recebe 421. Bloqueia DNS rebinding contra o servidor local. Cabeçalhos `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`; Server Actions com corpo de até 64 kB e entradas com tamanho máximo.
2. **Gravação atômica**: tentativa, revisão, exposição e conclusão de lição gravam junto com o recálculo de domínio numa transação (`tx`); `busy_timeout` de 5 s.
3. **Avaliação**: ordem das alternativas muda a cada dia (semente = id do item + data); item de ativação (previsão antes da lição) não liga a conceito nem entra na calibração; o resultado da conclusão mostra o acerto por conceito.
4. **Fila**: cartões em aprendizagem/reaprendizagem não esperam o limite diário; o Painel mostra o número de hoje (com limite) e quantos ficam para amanhã; com mais vencidos do que um dia comporta, a recomendação é pausar lições novas.
5. **Dias por calendário** (não por 24 h), para o horário de verão não deslocar as janelas.
6. **Cartão de palavra**: a frente esconde o artigo (`___ Buch`) e o substantivo conta para o conceito "gênero e artigo definido".
**Consequências.** Sem dependência nova. Abrir o app pelo IP da máquina (celular) passa a exigir `WEKODA_ALLOWED_HOSTS` e fica para a Fase 8, junto com autenticação.
**Condições do Paulo na aprovação.** Acesso só por localhost nesta fase; consistência transacional entre respostas, progresso e domínio; proteção contra respostas e registros duplicados; persistência validada após reiniciar o app; arquitetura preparada para o acesso seguro pelo celular na Fase 8 sem retrabalho estrutural. Fase 8 só depois de a Fase 7 estar concluída e validada.
