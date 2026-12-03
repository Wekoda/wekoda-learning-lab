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

## ADR-0007 — `.npmrc` com `legacy-peer-deps` — substituída (2026-11-30; revista em 2026-12-01)

**Contexto.** Na instalação de teste (npm 10.9.9) o `npm install` falhou com "Cannot read properties of null (reading 'edgesOut')" e a saída provisória foi `legacy-peer-deps=true` no `.npmrc`. Em 2026-12-01 a auditoria pedida pelo Paulo mostrou que não há conflito de peer dependencies: todos os peers obrigatórios estão satisfeitos (react/react-dom 19.3.1 para next 16.4.6, vite 8.4.0 para vitest 4.1.12, @types/react 19.3.3, playwright-core 1.63.0 para @axe-core/playwright). O erro é um bug do resolvedor do npm 10.9.x (`#loadPeerSet` em `@npmcli/arborist`), que só aparece ao resolver do zero, sem lockfile, a cadeia de peers opcionais `vite → @vitejs/devtools → vitest@*`. Com o `package-lock.json` presente ele não ocorre, e o npm 11.21.3 resolve mesmo sem lockfile. Não há configuração de npm de usuário nem global nem variável de ambiente interferindo.
**Decisão.** Remover o `.npmrc`. Sem `overrides`, sem `--force` e sem mudança de versão. O lockfile muda só a marcação de `@playwright/test`, `playwright` e `playwright-core` (`dev` → `devOptional`, por serem peer opcional do next). O `package-lock.json` é obrigatório no repositório; se for preciso regenerá-lo, usar npm ≥ 11.
**Consequências.** `npm install` e `npm ci` sem flags passam (npm 10.9.9 e 11.21.3), assim como typecheck, Vitest, content:check, build e Playwright. O projeto não tem linter (criar um exige dependência nova e aprovação). Verificação no PC do Paulo (Node 26): ver `docs/VALIDATION.md`.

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

## ADR-0016 — Ciclo de vida das lições: só lições publicadas contam — aceita (pedido do Paulo em 2026-12-01)

**Contexto.** O Paulo pediu lições em rascunho visíveis no catálogo, com estados claros, bloqueio no fluxo regular, visão completa em modo de desenvolvimento e currículo planejado, nos dois laboratórios.
**Decisão.**
1. `Lesson.status`: `draft`, `in_review`, `validated`, `published`, `archived` (as fontes mantêm os estados próprios). `published` exige o que `validated` exige: toda fonte de `sourceRefs` validada.
2. Catálogo (`/fisica`, `/alemao`) mostra todas as lições com o estado escrito (cor e borda só reforçam), filtro por estado na URL (funciona sem JavaScript), arquivadas ocultas por padrão e o currículo planejado na ordem da trilha.
3. Só lições publicadas alimentam progresso, avaliação, cartões, revisão espaçada, recomendações e domínio. A regra é aplicada no servidor duas vezes (Server Action e `progress.ts`, `NotPublishedError`) e nas leituras por tabelas temporárias `scope_*` montadas a partir do catálogo. Nada é apagado: se uma lição for publicada de novo, a evidência antiga volta a contar.
4. `WEKODA_DEV_MODE=1` (só esse valor) abre lições não publicadas em prévia: corrige prática e verificação sem gravar nada e **esconde a avaliação**, para não estragar o "item de avaliação não visto" do único aluno.
5. Testes usam uma cópia publicada do conteúdo em `.e2e-data/` (`e2e/prepare-content.ts`); o app não tem código que trate rascunho como publicado.
**Consequências.** Enquanto nenhuma lição real estiver publicada, o Painel, as revisões e o Histórico do Paulo aparecem vazios (os dados continuam no `progress.db`). Publicar exige revisão e aprovação do Paulo (regra 7). Os cartões continuam envelhecendo no FSRS e podem acumular revisões atrasadas quando as lições forem publicadas.

## ADR-0017 — Duplicidade, persistência, três dimensões e variantes — aceita (condições do Paulo nas ADRs 0014 e 0015)

**Contexto.** Condições do Paulo: proteção contra respostas e registros duplicados, persistência validada após reiniciar, diferenciar memorização, compreensão e aplicação, domínio só por evidência objetiva, versões diferentes dos exercícios para reavaliação.
**Decisão.**
1. **Idempotência.** Toda Server Action que grava (exceto a visita à lição, protegida por uma linha por lição e seção por dia) recebe uma chave UUID por envio, gravada em `action_receipt` na mesma transação (`BEGIN IMMEDIATE`); repetir a chave devolve o resultado guardado; chave de outra ação ou outro alvo é recusada; recusas (`ok:false`, item travado, versão velha) não gravam recibo. Guardas naturais: versão do cartão na revisão (cartão já revisado → nada é gravado), conclusão idempotente, uma visita por lição e seção por dia, autoavaliação idêntica no mesmo dia não duplica. No navegador, trava síncrona e `aria-busy` durante o envio.
2. **Persistência.** `openProgressDb` é o único caminho de abertura e migração. `npm run verify:persistence` grava e confere em dois processos Node separados, numa pasta temporária (recusa a pasta real). Há teste com banco em arquivo e e2e que reinicia o servidor.
3. **Três dimensões por conceito**, só com lições publicadas. **Revisão de 2026-12-02 (decisão do Paulo): a evidência é classificada pela operação cognitiva que o exercício exige, não pelo formato.** Identificar o gênero de substantivo isolado e recuperar artigos e plurais é **memorização** (o jogo der/die/das conta prioritariamente aqui); identificar e explicar regras gramaticais e escolher o artigo quando isso exige interpretar o contexto é **compreensão**; usar artigos, gêneros e casos em situações inéditas é **aplicação**. Exercício de recuperação lexical nunca ganha compreensão ou aplicação automaticamente. Regra final:
   - Campo `evidence: "memorization" | "comprehension" | "application"` em cada exercício (schema Zod). Em rascunho (`draft`, `in_review`) é opcional e, sem ele, vale a regra antiga pelo nível (`transfer` → aplicação; `recognition`, `guided`, `open` → compreensão). **Lição `validated` ou `published` precisa de `evidence` explícito em todo item de verificação rápida, prática e avaliação** (o `content:check` recusa; variantes herdam). Em itens de **ativação** o campo é aceito, mas não tem efeito: a ativação fica fora das dimensões.
   - Coerência conferida no `content:check`: `application` só com nível `transfer`, e todo `transfer` é aplicação (marcar `transfer` como memorização ou compreensão é recusado), para a dimensão "aplicação" e a regra de domínio do item 4 usarem o mesmo conjunto de itens. Item que exige a regra numa situação nova e não é `transfer` deve mudar de nível por revisão de conteúdo, não ganhar `application`. Variantes herdam a dimensão do item base e não podem declarar outra.
   - **Memorização** = cartões + itens de memorização (todas as jogadas do jogo de artigos, com nível `recognition` e dimensão `memorization`). Taxa sobre o conjunto: cada cartão revisado vale 1 (última revisão; lembrou = nota ≥ 2) e cada item respondido vale 1 (última tentativa contável). Lembrança espaçada = revisão lembrada com ≥ 1 dia de intervalo **ou** acerto de item de memorização feito ≥ 1 dia depois da tentativa contada anterior do mesmo item. Estabilidade FSRS só dos cartões. **Compreensão** e **aplicação** = itens dessas dimensões.
   - O jogo der/die/das usa só substantivos que não aparecem na avaliação nem em itens de memorização do gênero (`genero-artigo-definido`) da verificação rápida ou da prática da mesma lição, para o mesmo fato não contar duas ou três vezes logo depois do gabarito. O prefixo de id `artigo-` é reservado às jogadas.
   - Estados "sem evidência", "em desenvolvimento" e "sólido" (≥ 80% com evidência mínima: min(2, disponíveis na dimensão), em que disponíveis são os itens publicados do conceito naquela dimensão e, na memorização, também os cartões já criados para o usuário (ao concluir a lição ou marcar a palavra), não todos os cartões das lições; na memorização, também ≥ 1 lembrança espaçada). Os limiares (`DIMENSION_THRESHOLDS` em `src/learning/dimensions.ts`) são **hipóteses iniciais sem calibração**, a ajustar com o histórico de uso; o Histórico diz que são provisórios. Sem tela de ajuste por enquanto.
   - Aparecem no Histórico e nas recomendações com os números ("lembra 9 de 10 cartões, mas acertou 0 de 2 itens de aplicação"; "acertou 0 de 2 itens de memorização"). Memorização fraca pelos itens aponta para onde estão os erros: se a maioria das tentativas erradas (última contável) é de jogadas, para o jogo da lição publicada com mais desses substantivos; senão, para o primeiro item errado da lição (empate → lição). Dimensão sem item publicado no conceito aparece como "sem itens publicados". Exposição nunca conta.
4. **Domínio** (ADR-0012 mais uma condição): avaliação ≥ 80% (última tentativa contável por item) + 2 revisões espaçadas bem-sucedidas em sessões ≥ 20 h depois do último lapso + **se a avaliação publicada do conceito tem item `transfer`, pelo menos um deles certo na última tentativa contável** (acerto em prática não substitui). Retido continua igual.
5. **Variantes.** Exercícios podem ter `variants` (mesmo tipo, nível e conceitos). Primeira tentativa usa a base; a reavaliação mostra primeiro uma versão **ainda não vista** (semente id + data) e, quando todas já foram vistas, a vista há mais tempo, nunca a da última tentativa. Item travado continua mostrando a versão já respondida, para o enunciado novo não aparecer um dia antes. O **servidor** recalcula a versão esperada na transação e recusa qualquer outra (`stale`, sem gravar), inclusive a base já vista com gabarito; grava `attempt.variant_id`; as variantes nunca vão ao navegador. Na prévia (`WEKODA_DEV_MODE=1`) há seletor de versão para conferir prática e verificação. Domínio e estatísticas continuam pelo item base.
**Consequências.** Sem dependência nova. Migrações progress 0004 e 0005. Dominar conceitos com item transfer fica mais exigente. Limiares das dimensões são hipóteses a calibrar com dados. **Trade-off da taxa conjunta da memorização** (revisão de 2026-12-02): somar cartões e itens numa taxa só dá um número simples e evita duas memorizações concorrentes, mas pesa cada cartão e cada item igualmente e deixa a fonte mais numerosa dominar (muitas jogadas podem esconder cartões esquecidos, e vice-versa); as partes ficam separadas no resultado (`cards`, `items`) e na frase do Histórico, e o peso de cada fonte é hipótese a rever com o histórico de uso. Recibos não expiram (uma linha pequena por envio).

## ADR-0018 — Ingestão: PDFs com Poppler, transcrição configurável, benchmark e rastreabilidade — aceita (diretrizes do Paulo em 2026-12-01)

**Contexto.** PDFs acadêmicos e transcrições precisam de proveniência completa e licença. O PC é Windows, Ryzen 7 5700G, 16 GB, sem GPU NVIDIA; o `pdftotext` que aparece primeiro no PATH é o xpdf do Git. Condições da ADR-0013: rastreabilidade/licença/atribuição, Watch só com arquivo local autorizado, cache e prevenção de duplicidade, falhas registradas sem parar o lote.
**Decisão.**
1. **PDF** pelo Poppler (`pdfinfo -isodates`, `pdftotext`, `pdftoppm`, `pdfimages`), localizado por `WEKODA_POPPLER_BIN` antes do PATH, com aviso se o executável não for Poppler. Página = índice físico. Páginas sem texto ficam `needs_ocr` (ou `blank`), sem OCR automático. PyMuPDF só se já estiver instalado. Análise visual de equações, gráficos e tabelas por PNG descartável + `visual-note`.
2. **Ingestão permitida por ficha.** Campo `ingest: "allowed" | "forbidden"` (padrão `forbidden`; `allowed` exige `rightsCheckedAt`), separado de `usageMode` (o que o conteúdo mostra). OpenStax é `forbidden`. Uma checagem única (`require_ingest_allowed`) roda antes de gravar qualquer segmento, em todos os comandos; texto do próprio Paulo (`platform: "user"`) é a exceção.
3. **Transcrição sem modelo fixo**: padrão `small`/`cpu`/`int8` (desenvolvimento e passada preliminar); modelo, device e compute type por opção ou `WEKODA_ASR_*`, repassados à Watch por `WATCH_WHISPERX_*` (nomes conferidos na Watch 0.3.2); idioma sempre explícito. Legenda ou transcrição oficial autorizada vem primeiro (no 8.01SC há SRT oficiais). Cache por sha256 + modelo + idioma + trecho. Toda saída de modelo, e a transcrição de feed de origem não verificada, é `asr` e nunca validada.
4. **Benchmark** (`benchmark`) com tempo, RTF, memória de pico amostrada (PowerShell/CIM; /proc), WER (NFC, minúsculas, preservando ä/ö/ü/ß) e qualidade de timestamps. **Resultado no PC (2026-12-01, Ryzen 7 5700G, CPU int8):** em inglês técnico (MIT 8.01, 339 s, referência = SRT oficial) os dois modelos empatam (WER 1,3% small × 1,2% large-v3), e o small é 2,4× mais rápido (RTF 0,44 × 1,07; pico 2,0 GB × 5,8 GB). No Coffee Break German (alemão e inglês misturados, sem referência oficial) o small descartou o inglês, traduziu falas para o alemão e entrou em repetição ("auch, auch, auch…"); o large-v3 transcreveu corretamente as duas línguas (RTF 1,35; pico 6,3 GB). **Escolha:** `large-v3` para todo áudio em alemão ou misto que vire conteúdo; `small` para desenvolvimento, testes e inglês sem legenda oficial (o 8.01SC usa as legendas oficiais). Os marcadores de tempo da Watch vêm a cada ~30 s, então o benchmark ainda não mede a qualidade dos timestamps do modelo.
5. **Rastreabilidade**: cada execução registra etapa, entrada, sha256, cópia da licença e da atribuição, modelo/device/compute type; segmentos apontam para a execução (`trace`). Proveniência inclui sha256[:12] e faixa/trecho, para nada ser sobrescrito por engano. Lotes registram a falha e seguem (código 1 no fim).
**Consequências.** Migrações knowledge 0002 e 0003 (depois da 0003, rodar `register-all`). Nenhuma dependência nova. Gravações antigas com proveniência no formato anterior continuam no banco.
**Atualização 2026-12-02 (decisão do Paulo): perfis de processamento.** Substitui o "padrão small" do item 3.
1. **small** para desenvolvimento, testes e inglês cuja qualidade tenha sido validada; **large-v3** para alemão, conteúdo multilíngue e material de maior complexidade linguística; **CPU int8** é a configuração local validada.
2. Perfis declarativos (`asr_profiles.py`, ids iguais ao Zod `AsrProfileId`): `dev` (small), `en-validado` (small, exige `asr.qualityCheckedAt` na ficha), `en` (large-v3), `de` (large-v3), `multilingue` (large-v3 sem idioma forçado); `manual` para `--model`. Precedência: CLI (`--profile`/`--model`) > ficha (`asr`) > idioma (de → `de`, mixed → `multilingue`, en → `en`) > `WEKODA_ASR_*` > `dev`. Inglês sem validação vai para large-v3 por cautela: uma amostra não valida outras fontes.
3. Bilíngue sem idioma forçado (`--lang mixed`/`multilingue`). O WhisperX detecta um idioma por arquivo (primeiros 30 s), então o processamento por trechos (`--chunk-s`, cada trecho com detecção própria) existe atrás de opção, **experimental**, testado só com Watch simulada. Os tempos dos trechos são lidos como absolutos ou relativos por uma decisão única; ambíguo ou discordante falha sem gravar. Nenhuma ficha passa a `multilingue` sem teste no PC. **Coffee Break (pendente, decisão do Paulo)**: a ficha continua `language: "de"`, então o perfil é `de` (large-v3 com alemão forçado) num conteúdo bilíngue. É o que funcionou na única amostra do benchmark, mas forçar `de` pode fazer o modelo traduzir as falas em inglês; a detecção automática pode errar no sentido oposto. A escolha entre `de`, `multilingue` e `--chunk-s` fica para depois de comparar episódios no PC.
4. Preservados: modelo, versão do modelo (ou "não informado"), perfil e origem de cada escolha, device, compute type, idioma pedido e identificado (ou "não identificado"; forçado não conta), tempos originais das deixas, tempo de processamento, duração do áudio, RTF, indicadores de qualidade que vierem e status de revisão (`unreviewed` até ação humana por `asr-review`; ASR continua `asr`). `tool_version` passa a ser sempre preenchida.
5. Cache pela configuração efetiva (revisão independente de 2026-12-02): sha256 + modelo + idioma forçado/`auto` + trecho + device + compute type + trechos + batch size + versão da Watch (curinga quando desconhecida). O perfil é só metadado: perfis com a mesma configuração, `--model` à mão e transcrições legadas compartilham o cache; a variante do episódio em `ingested_item` mantém o formato antigo (`asr:large-v3:de`) na configuração cpu/int8, para o Coffee Break já transcrito não ser baixado de novo.
6. Duas amostras não viram regra geral (ver "Limites do benchmark" em `INGESTION.md`).
Consequências: migração knowledge 0004 (transcrições antigas ficam com perfil `legado` e continuam valendo como cache; rodar `register-all` para copiar o bloco `asr` das fichas). Revisão humana de ASR (`asr-review`) é registrada na mesma transação e arquivada em `ingestion_run` quando a transcrição é refeita; o bloqueio de nomes de agente é política, não garantia. Alemão passa a usar large-v3 mesmo com `WEKODA_ASR_MODEL=small` no ambiente (aviso no terminal); testes rápidos usam `--profile dev`. Nada disso foi executado no PC ainda.

## ADR-0019 — Currículo de física: MIT 8.01SC como espinha dorsal — aceita (diretriz do Paulo em 2026-12-01)

**Contexto.** O Paulo definiu o MIT 8.01SC Classical Mechanics (Fall 2016) como espinha dorsal, o 18.01SC como referência de matemática, e OpenStax, PhET e 3Blue1Brown como complementos, com ordem progressiva, lições estruturadas (não catálogo de vídeos) e licenças preservadas.
**Decisão.**
1. A trilha de física (`content/physics/track.json`) segue a ordem do 8.01SC (56 conceitos), com **matemática sob demanda**: os conceitos `mat-*` entram quando a física precisa (o 8.01SC usa integral na semana 1, muito antes do 18.01SC). Cada conceito pode ter `refs` (fonte + locator) para 8.01SC, 18.01SC e OpenStax; o content:check confere que a fonte existe.
2. Licenças: MIT OCW é CC BY-NC-SA 4.0 e os termos de 08/11/2026 permitem uso com IA com atribuição, sem fins comerciais e ShareAlike (texto integral da cláusula ainda não conferido; fichas em revisão). Exercícios adaptados do MIT publicados em `content/` ficam sob CC BY-NC-SA 4.0 com atribuição. OpenStax só como link e locator. PhET: CC BY-NC desde 30/03/2026, só link ou embed oficial. 3Blue1Brown: licença não verificada, só link com tempo.
3. Transcrições de física vêm dos PDFs e SRT oficiais do 8.01SC; WhisperX só para áudio sem legenda oficial.
**Consequências.** Os pré-requisitos da trilha não travam lições (ADR-0011: só os `prerequisiteConceptIds` da lição bloqueiam). A linha da trilha passa a ter 56 conceitos. As referências do 8.01SC nas lições existentes entram quando a transcrição oficial estiver no `knowledge.db`, com resumo conferido.


## ADR-0020 — Fase 8.1: sessão do dia e início automático — aceita (escopo aprovado pelo Paulo em 2026-12-02)

**Contexto.** O Paulo pediu uso diário sem execução manual e uma sessão do dia que considere revisões pendentes, dificuldades, domínio, pré-requisitos e tempo disponível, sem virar sorteio de exercícios.
**Decisão.**
1. **Sessão do dia** (`src/learning/session.ts`, função pura e determinística) monta um roteiro a partir das recomendações do motor (ADR-0014) e do tempo escolhido em Hoje (`?tempo=`, padrão = o que falta da meta diária, mínimo 15 min). Ordem fixa: revisões vencidas (tempo = mediana real do aluno por cartão, 8–60 s, padrão 20 s) → reforço de até 2 conceitos com dificuldade → avaliação começada → próxima lição liberada ou a lição do pré-requisito que a libera (disciplina menos estudada na semana primeiro; lição maior que o tempo entra como "parte" se sobrarem ≥ 10 min) → prática intercalada. O que não coube aparece com o motivo. Nada é sorteado.
2. **Início automático** pelo atalho `Wekoda.lnk` na pasta Inicializar do usuário (`scripts/windows/install-startup.ps1`), que roda `start-wekoda.mjs` (node.exe direto em `conhost --headless`, sem janela): sobe `next start` em 127.0.0.1:3000, espera `/api/health`, grava log diário em `<dados>\logs` e tenta de novo até 5 vezes se o processo cair. O mesmo processo faz o backup do dia (ADR-0021).
   *Revisão de 2026-12-02:* a primeira versão usava Tarefas Agendadas "ao fazer logon". No PC do Paulo um otimizador de inicialização (não identificado; não estava no Avast) desativa toda tarefa de terceiros (Adobe, OneDrive, AMD, Opera e as do Wekoda) uns 5 minutos depois de criada, com ou sem PowerShell. O Paulo pediu seguir por outro caminho; a pasta Inicializar não depende do Agendador.
3. `/api/health` só informa se o `progress.db` responde (sem dados pessoais).
**Alternativas descartadas.** Serviço do Windows (NSSM/WinSW): instalação de terceiro e conta de serviço com acesso aos dados, sem ganho para um aluno só. Tarefas Agendadas (primeira versão; desativadas pelo otimizador do PC, ver acima; também davam o backup às 12:30 com o PC desligado recuperado ao ligar, o que o backup a cada hora cobre). Chave `Run` do registro: mesmo efeito da pasta Inicializar, mas menos visível para o Paulo conferir e remover. Tarefa "ao iniciar o sistema" sem logon: exige guardar a senha do Windows na tarefa ou rodar como SYSTEM (avaliado na 8.2 com o modo Run Unattended do Tailscale). Sessão por sorteio ponderado: contraria o pedido e a P4 já é coberta pela prática intercalada.
**Consequências.** Sem dependência nova. As recomendações completas continuam em Hoje, recolhidas sob "Todas as recomendações".

## ADR-0021 — Fase 8.1: backups versionados com restauração testada — aceita (escopo aprovado pelo Paulo em 2026-12-02)

**Contexto.** Os bancos locais são a única cópia do histórico (ARCHITECTURE, backup manual da Fase 7). O Paulo pediu backups automáticos e versionados de progresso, histórico, configurações e conteúdo local, com a restauração validada.
**Decisão.**
1. `npm run backup` (`src/ops/backup.ts`) grava `<dados>\backups\auto-AAAA-MM-DD-HHmmss\` com `knowledge.db` e `progress.db` pela API de backup do SQLite do próprio Node (`node:sqlite`, cópia consistente com o app no ar e com o WAL), `config/` (arquivos `.env*` locais), `content/` e `MANIFEST.json` (sha256, integridade, linhas por tabela, migrações, commit do código).
2. **Todo backup é restaurado** numa pasta temporária, migrado com o código atual e comparado (sha256, `integrity_check`, contagens). Se falhar, o comando sai com erro e a retenção não roda.
3. Retenção só nas pastas `auto-*`: o mais recente de cada um dos últimos 7 dias, 4 semanas e 6 meses. Backups manuais (`pre-*`) nunca são apagados. Espelho opcional em outro disco por `WEKODA_BACKUP_MIRROR`.
4. Automático: o iniciador do servidor (`start-wekoda.mjs`, ADR-0020) roda o backup 10 min depois de subir e confere a cada hora; se ainda não existe `auto-<hoje>`, faz um. (Antes era a tarefa "Wekoda - Backup", trocada junto com o início automático.)
5. `npm run backup -- restore <pasta> --confirm` recusa se o servidor responde, testa o backup, faz um backup de segurança do estado atual e move os bancos atuais para `substituido-*` (nunca apaga).
**Alternativas descartadas.** Copiar o `.db` direto (perde o que está no `-wal`); script Python do backup manual (mais um interpretador no caminho crítico); VACUUM INTO (não mostra progresso nem é testado aqui melhor que a API de backup); serviço de nuvem (custo e dados fora de casa).
**Consequências.** Sem dependência nova. Restaurar `config/` e `content/` é manual (o conteúdo está no Git; ver `docs/OPERATIONS.md`).

## ADR-0022 — Fase 8.2: acesso pelo iPhone via Tailscale, sem porta pública — aceita (Tailscale autorizado pelo Paulo em 2026-12-02)

**Contexto.** O Paulo quer usar o app no iPhone, inclusive fora de casa, sem expor portas nem usar Funnel, só para dispositivos autorizados e com o progresso no mesmo `progress.db` do PC.
**Decisão.**
1. **Tailscale** no PC e no iPhone (plano Personal, grátis). O app continua escutando só em `127.0.0.1:3000`; `tailscale serve --bg 3000` publica `https://<pc>.<tailnet>.ts.net` **apenas dentro da tailnet**, com certificado HTTPS automático. Funnel fica desligado.
2. **Portão em camadas** (`src/lib/access.ts`, usado por `src/proxy.ts`): hosts locais como antes; o nome `*.ts.net` (`WEKODA_REMOTE_HOSTS`) só passa com o cabeçalho `Tailscale-User-Login` que o `serve` acrescenta, e só para os logins em `WEKODA_TAILSCALE_USERS` (dispositivo com tag, sem usuário, ou outro login: 403); qualquer outro Host: 421. Requisição repassada (`Tailscale-User-*`, `X-Forwarded-Proto: https` ou `X-Forwarded-For` com endereço que não é do PC; o Next só preenche esses dois quando faltam, com valores locais) é tratada como remota mesmo com Host local, porque o `serve` encaminha pela porta, não pelo Host (achado da revisão independente). Sem configuração remota, o acesso local continua como na Fase 7 (`[::1]` passou a contar como local). A lista de dispositivos é controlada na própria tailnet (só os aparelhos do Paulo entram); como defesa extra, a ACL/grants da tailnet pode limitar a porta 443 do PC aos aparelhos do Paulo, e o PC não deve ser compartilhado com outras tailnets (*node sharing*).
**Dependência registrada:** o portão confia que o `tailscale serve` remove cabeçalhos `Tailscale-User-*` vindos do cliente antes de pôr os seus (comportamento documentado do serve, conferido no PC com um teste que deve dar 403; ver OPERATIONS.md). **Risco aceito:** um iPhone desbloqueado ou roubado com a sessão do Tailscale dá acesso ao app; mitigação é remover o aparelho no painel da Tailscale.
3. **Tela de Início**: manifesto (`display: standalone`, `start_url: /hoje`), ícones gerados no build (`next/og`, sem binário no Git) e metadados `apple-mobile-web-app-*`. **Sem service worker**: o app depende do PC ligado, e um cache offline mostraria fila de revisões e domínio desatualizados (risco pedagógico maior que o ganho).
4. **Um banco**: o iPhone grava pelas mesmas Server Actions, com as mesmas chaves de idempotência; não há sincronização.
5. **Safari**: e2e `e2e/mobile.spec.ts` em tela de celular no Chromium e, no CI, no WebKit com o perfil do iPhone 13; a conferência final é no iPhone real.
**Alternativas descartadas.** Funnel/Cloudflare Tunnel (publica na internet); rede local + mkcert (CA própria no iPhone, não funciona fora de casa); abrir porta no roteador; senha local própria (segundo segredo para guardar sem ganho real sobre a identidade da tailnet; pode voltar como camada extra se o Paulo quiser); service worker com cache offline (acima).
**Run Unattended (avaliado).** Faz o Tailscale do Windows ficar conectado sem ninguém logado. Como o servidor sobe no logon do Paulo (ADR-0020), sozinho ele não resolve o caso "PC reiniciou e ninguém entrou": o iPhone alcançaria o PC, mas não o app. Ligar o app sem logon exigiria tarefa "ao iniciar" com a senha do Windows guardada ou conta SYSTEM com acesso aos dados. Recomendação: manter desligado; tela bloqueada não desconecta nada. Decisão final do Paulo (segurança).
**Consequências.** Sem dependência npm nova. Instalação de terceiro: Tailscale (autorizada). O PC precisa estar ligado e sem suspensão para o acesso remoto.
