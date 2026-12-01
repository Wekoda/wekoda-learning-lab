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
| 2026-11-30 | 0 | Git e npm no PC | Git 2.56.0 → 2.56.1; npm 11.20.0 → 12.2.3; Node 26.13.0 | testado |
| 2026-11-30 | 2 | Testes no PC do Paulo (Node 26, Windows) | `npm test` 22/22; `tsc` sem erros; `db:migrate` criou os 2 bancos em D:\WekodaData | testado |
| 2026-12-01 | 3 | Protótipo: acessibilidade e responsividade | `design/qa/validate.cjs` (Playwright + axe-core 4.10.3): 0 violações, 0 px de rolagem horizontal, 3 telas × 360/768/1440 px × claro/escuro; resultados em `design/qa/results-2026-12-01.json` | testado (automático) |
| 2026-12-01 | 3 | Protótipo após revisão do PR #1 | mesmo script, agora com saída 1 em falha e checagens de navegação (#s3 abre a lição, pular para o conteúdo mantém a tela) e de fila de cartões: `OK: 18 combinações sem falhas; navegação e teclado conferidos.` | testado (automático) |
| 2026-12-01 | 3 | Rodada 2 (interação e engajamento) | mesmo script, com checagens novas: lançar exige previsão, acerto com confiança leva a "em prática", jogo der/die/das devolve a palavra errada ao fim da pilha: `OK: 18 combinações sem falhas; navegação, interações e teclado conferidos.` | testado (automático) |
| 2026-12-01 | 4 | Unidade e integração do MVP | `npx vitest run` → 5 arquivos, 44 testes (correção, domínio com datas fixas, FSRS, formas do alemão, progress.db com banco em memória, conteúdo publicado) | testado (nuvem, Node 22.23.5) |
| 2026-12-01 | 4 | Conteúdo publicado | `npm run content:check` → 6 arquivos: 2 trilhas, 2 lições, 2 fontes; schemas, equações (dimensão + caso numérico) e referências cruzadas ok. Lições em `draft`: fontes ainda sem licença conferida | testado |
| 2026-12-01 | 4 | Fluxos de ponta a ponta | `npx playwright test` → 10/10: Painel zerado; verificação exige confiança e grava; simulação exige previsão; avaliação 5/5 cria 3 cartões; revisão por teclado; palavra "Aprendendo" vira cartão; jogo der/die/das; axe 0 violações em 6 páginas × 360/1440 px × claro/escuro; sem rolagem horizontal; foco visível | testado (nuvem, Chromium) |
| 2026-12-01 | 4 | Revisão independente (reviewer-agent) | 10 achados (1 alto, 4 médios, 5 baixos): avaliação refazível após ver o gabarito, lapso apagado por revisão minutos depois, revisões da mesma sessão contando como espaçadas, jogo de artigos com itens da avaliação, `context` vindo do cliente, entradas sem Zod, alternativa correta quase sempre a primeira, retenção com passos do mesmo dia, ADRs sem aprovação registrada. Corrigidos 1–8 e 10 (ADR-0012; ADRs 0009/0011/0012 como propostas). 9 (tabela temporária `concept_section`) fica como limitação conhecida | corrigido |
| 2026-12-01 | 4 | Reexecução após as correções | `npx tsc --noEmit` OK; `npx vitest run` → 5 arquivos, 48 testes; `npm run content:check` OK; `npx playwright test` → 10/10 (inclui item de avaliação travado depois de recarregar) | testado (nuvem) |
| 2026-12-01 | 4 | Typecheck e build | `npx tsc --noEmit` sem erros; `next build` ok (6 rotas dinâmicas); `npm audit` 0 vulnerabilidades | testado (nuvem) |
| 2026-12-01 | 5 | Licenças e termos das fontes | Leitura das páginas oficiais (OpenStax prefácio e seções 3.4/3.5, MIT OCW termos, Termos do YouTube de 17/03/2025, Goethe-Institut, Acast/Coffee Break German). CEFR e feed da DW não abriram; Wiktionary abriu sem rodapé de licença. Resultado em `docs/SOURCES.md` | testado (leitura manual) |
| 2026-12-01 | 5 | Adaptadores de ingestão | `cd tools/ingest; python3 -m unittest discover -s tests -t .` → 23 testes OK (legendas rolantes, SRT, HTML, feed RSS e recusa de entidades, Watch com motor local e bloqueio de YouTube/cookies, leitura de saída JSON/Markdown e limpeza da pasta, migração compatível com o Node, reingestão idempotente, injection_flag, busca com ß/ss, validate-knowledge) | testado (arquivos de exemplo) |
| 2026-12-01 | 5 | CLI de ponta a ponta | `uv run python -m wekoda_ingest register-all` → 5 fontes; `uv run python -m wekoda_ingest check --no-db` → 0 erros | testado (nuvem) |
| 2026-12-01 | 5 | Ingestão real (Watch local + feed do Coffee Break German) | Precisa do PC do Paulo; estava offline | planejado |
| 2026-12-01 | 5 | Lições novas (2 física, 2 alemão) | physics-agent e german-agent escreveram; reviewer-agent: física reprovada na 1ª rodada (avaliação repetia a prática), aprovada com ajustes na 2ª e ajustes feitos; alemão aprovado com ajustes duas vezes, ajustes feitos (R1/R2 aplicados por mim). Física `in_review`; alemão `draft` até conferir Wiktionary/CEFR e ligar trechos do Coffee Break | revisado |
| 2026-12-01 | 5 | Regressão do app | `npx vitest run` → 49 testes; `npm run content:check` → 13 arquivos OK; `npx playwright test` → 10/10 com axe nas 6 lições | testado (nuvem) |
| 2026-12-01 | 6 | Motor de aprendizagem (unidade) | `npx vitest run` → 6 arquivos, 65 testes; `tests/motor.test.ts` (16): ajustes e retenção (97% dá intervalo menor que 80%), fila diária com limite, intercalação, eventos de domínio, minutos e calibração, autoavaliação sem efeito no domínio, 6 regras de recomendação (incluindo "ver não gera reforço"), prática intercalada sem itens de avaliação e com no máximo 2 por conceito | testado (nuvem, datas fixas) |
| 2026-12-01 | 6 | Motor de aprendizagem (ponta a ponta) | `npx playwright test` → 12/12: recomendações no Painel sem dados (só próxima lição), autoavaliação ao concluir, /hoje grava tentativa com contexto `interleaved` (conferido no banco), /historico com critérios e eventos, /ajustes recusa limite fora da faixa e persiste; axe 0 violações e sem rolagem horizontal em 13 páginas × 360/1440 px × claro/escuro | testado (nuvem, Chromium) |
| 2026-12-01 | 6 | Achados durante a verificação | a lista da prática intercalada era recalculada pelo servidor após cada resposta e o item respondido sumia com o feedback (corrigido guardando a rodada no estado do cliente); tabelas roláveis sem foco (axe `scrollable-region-focusable`) e botão sem cor no tema escuro (contraste) corrigidos; azul e roxo das disciplinas reprovam no validador de paleta para daltonismo, então os gráficos mostram uma disciplina por gráfico | corrigido |
| 2026-12-01 | 5 | Revisão automática do PR #3 (Sourcery) | 26 apontamentos conferidos no código. Corrigidos: download do episódio quebrava (`urllib.request.urlparse` não existe); episódios do mesmo podcast se sobrescreviam (proveniência agora inclui o episódio); lote vazio apagava evidência; avisos de injeção ficavam órfãos; pasta da Watch e mídia parcial ficavam após erro; execuções simultâneas se misturavam (pasta própria por execução); Watch sem tempo-limite (padrão 4 h); citação aceita fora do trecho citado; intervalo de tempo sem cobertura completa; legenda normal perdia repetição proposital (deduplicação só em legenda rolante); feeds e redirecionamentos para endereço local; Watch só aceita arquivo local, sem exceção para YouTube; transcrição da Watch marcada como ASR; dependência de build `hatchling` removida (`uv run python -m wekoda_ingest`). Testes reforçados. `python3 -m unittest discover -s tests -t .` → 30 testes OK | corrigido |
| 2026-12-01 | 7 | Ingestão após a revisão de segurança (Fase 7) | Opções da Watch comparadas por prefixo (`--cookie`, `--user`, `-o`…); alvo começando com "-" recusado; WEKODA_WATCH_CMD não pode ser .cmd/.bat (cmd.exe interpretaria & e ^); extensão do arquivo baixado só com letras e números; feed com DOCTYPE em qualquer posição recusado; download com prazo total (2 h); `--source` só em kebab-case. `python3 -m unittest discover -s tests -t .` → 30 testes OK | corrigido |
| 2026-12-01 | 7 | Revisões independentes (5 agentes: segurança, arquitetura, pedagogia, acessibilidade, funcionalidade) + revisor de conteúdo | Achados corrigidos: Host fora da lista recebe 421 (DNS rebinding); cabeçalhos anti-iframe; entradas das Server Actions com limite; gravação + domínio em transação e `busy_timeout`; avaliação com ordem diária das alternativas e acerto por conceito; ativação não conta como evidência; aprendizagem/reaprendizagem fora do limite diário; Painel mostra o número de hoje com limite; pausa de lições novas quando a fila passa de um dia; sem "terminar avaliação" de lição bloqueada; dias por calendário; revisão sem duplo envio e com foco correto; foco no feedback após "Conferir"; estado da palavra sem depender de cor; tabelas alternativas aos gráficos; contraste das bordas; 320–360 px sem rolagem. Conteúdo: g = 9,8 em tudo, itens de avaliação novos (situações novas), cartões sem entregar a resposta, `version` 2 nas 6 lições | corrigido |
| 2026-12-01 | 7 | Verificação na nuvem após as correções | `npx tsc --noEmit` → sem erros; `npx vitest run` → 68 passed (6 arquivos); `npm run content:check` → "13 arquivos: 2 trilhas, 6 lições, 5 fontes / conteúdo ok"; `python3 -m unittest discover -s tests -t .` → 30 OK; `npx playwright test --trace off` → 13 passed (axe sem violações em 13 páginas × 360/1440 px × claro/escuro, sem rolagem horizontal, teclado, Host 421 e cabeçalhos) | testado |
| 2026-12-01 | 7 | Revisor de conteúdo: pendências que dependem do Paulo | `ql-av-explicacao-massa` avalia a "prévia de Newton" ainda sem fonte; formas novas do alemão conferidas só de memória (Wiktionary não abriu aqui); cartão de gênero traz também o plural | planejado (perguntas no PR) |
| 2026-12-01 | 4–7 | MVP no PC do Paulo (Windows 11, Node v26.13.0, branch fase-7-qa @ a4400e7) | `npm install` → 0 vulnerabilidades (npm bloqueou o postinstall do esbuild, sem efeito no build); `npm run typecheck` → sem erros; `npm test` → 68 passed; `npm run content:check` → conteúdo ok; `npm run db:migrate` → progress 0002 e 0003 aplicadas em D:\WekodaData; `npm run build` → ok; `npm start` → 200 em /, /hoje, /revisoes, /historico, /ajustes e /licao/lancamento-obliquo. e2e no PC **não verificado**: download do Chromium do Playwright expirou 3 vezes (provável Avast) | testado (e2e só na nuvem) |
| 2026-12-01 | 5 | Ingestão real no PC: Coffee Break German, feed oficial (episódio 5, ~25 min) | `register-all` → 5 fontes; `rss-list` → 5 episódios, nenhum com transcrição publicada; `rss-episode --index 0` → 1ª tentativa falhou (Watch sem `HF_HOME`, erro de certificado do Avast ao consultar o Hugging Face; pasta apagada), 2ª com `HF_HOME`/`TORCH_HOME` no D: e CA do Avast → 63 segmentos ASR, 0 alertas de injeção, pasta da execução apagada; `stats` → 63 segmentos, 22.621 caracteres; `check` → 0 erros, 12 avisos de fontes ainda sem evidência (CEFR, Wiktionary, OpenStax); nenhuma mídia no repositório. Testes Python no PC: 30 OK (`py -3` e `uv run`) | testado |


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
