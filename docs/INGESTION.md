# Pipeline de ingestão e uso da skill Watch

> Status: **adaptadores implementados e testados com arquivos de exemplo** (Fase 5, `tools/ingest/`). Execução real com Watch, feeds e downloads: **planejada, no PC do Paulo** (a nuvem não alcança esses sites).

## Fluxo

```
Fonte autorizada → Metadados → Evidência → knowledge.db → Estruturação pedagógica → Validação → content/ → App
```

1. **Registrar a fonte** (`ingest-source`): URL, autor, plataforma, idioma, licença, modo de uso. Grava em `knowledge.db` (`source`) e cria a ficha em `content/sources/<id>.json`.
2. **Metadados**: `yt-dlp --skip-download --dump-json <url>` para vídeos; feed RSS para podcasts; metadados do PDF/página para documentos.
3. **Evidência**: legendas → Watch → texto colado (detalhes abaixo). Grava segmentos com tempo em `knowledge.db` (`segment`).
4. **Estruturação**: physics-agent ou german-agent escreve a lição em `content/` seguindo `docs/LEARNING_DESIGN.md`, consultando o banco.
5. **Validação**: `validate-knowledge` + reviewer-agent + testes automáticos.
6. **Publicação**: status `validated` em commit próprio.

## Como usar a Watch (pesquisa feita em 2026-11-30 sobre a versão 0.3.2)

Fonte: `skills/watch/SKILL.md` e `scripts/watch.py` do repositório bradautomates/claude-video, lidos sem executar.

### O que a Watch faz

Recebe uma URL ou arquivo de vídeo e devolve um relatório com **transcrição com tempo** (das legendas, ou transcrita localmente com WhisperX) e **quadros** (imagens) escolhidos ao longo do vídeo, que o Claude olha para responder perguntas. Ela é uma ferramenta **do Claude Code durante a curadoria**, não do app.

### Configuração recomendada para o Wekoda

Já está assim no seu PC (`~/.config/watch/.env`): motor `local`, transcrição `whisperx`, detalhe `balanced`. Recomendações adicionais:

| Opção | Valor recomendado | Por quê |
|---|---|---|
| `--engine` | `local` **sempre explícito** | Existe `GEMINI_API_KEY` no seu ambiente; no modo `auto` a Watch enviaria o vídeo ao Google. Passar `local` evita isso |
| `--out-dir` | `D:\ClaudeWatch\runs` | Mantém arquivos pesados fora do C: |
| `--detail` | `transcript` na 1ª passada | Sem quadros e sem baixar o vídeo quando há legenda: rápido e barato |
| `--sub-lang` | `de` para vídeos em alemão, `en` para física em inglês | Força a legenda no idioma original, não uma tradução automática |
| `WATCH_WHISPERX_LANGUAGE` | **não** pôr no `~/.config/watch/.env` | O wrapper passa o idioma do perfil por processo; no `.env` ele impediria a detecção automática do perfil `multilingue` (o wrapper recusa nesse caso) |
| `--start` / `--end` | Trechos de até ~10 min | A precisão é melhor em trechos curtos |
| `--timestamps` | Momentos de "olhem aqui" | Pega o quadro exato de uma derivação ou diagrama |
| `--resolution` | `1024` quando há texto/equação no quadro | 512 px pode deixar equações ilegíveis |
| Cookies | **nunca** | Política de conteúdo, regra 3 |

### Procedimento em duas passadas

1. **Passada de texto** (todo vídeo):
   `uv run python -m wekoda_ingest watch "<arquivo baixado do autor>" --source <id> --lang de` (chama `watch <arquivo> --engine local --detail transcript --sub-lang de --out-dir D:\ClaudeWatch\runs\watch-xxxx`, numa pasta própria por execução)
   → salvar a transcrição segmentada no `knowledge.db` → apagar a pasta da execução.
2. **Passada visual** (só quando o visual importa, ex.: física no quadro):
   ler a transcrição, escolher os momentos, e rodar
   `watch "<arquivo>" --engine local --start 4:00 --end 12:00 --timestamps 4:32,7:10 --resolution 1024 --out-dir D:\ClaudeWatch\runs` (só arquivo local, nunca URL)
   → descrever em texto o que os quadros mostram (equação em LaTeX, diagrama) e salvar como `segment` do tipo `visual_note` → apagar a pasta.

### Limites conhecidos

- WhisperX roda em CPU: um vídeo de 20 min sem legenda pode levar vários minutos.
- Benchmark no PC do Paulo (2026-12-01, CPU int8; ADR-0018): inglês técnico, small e large-v3 empatam em WER (1,3% × 1,2%) e o small é 2,4× mais rápido; alemão misturado com inglês, o small traduz e entra em repetição, o large-v3 acerta. Daí os **perfis de transcrição** (seção abaixo): alemão e áudio misto vão para large-v3 sozinhos (RTF ~1,35, pico ~6,3 GB de RAM: feche programas pesados); `--profile dev` (small) para testes. São **duas amostras**: ver "Limites do benchmark". Resultado completo em `D:\ClaudeWatch\bench\resultado.md` (PC) e em `docs/VALIDATION.md`.
- No Windows o cache do Hugging Face pode falhar ao criar symlink (`WinError 1314`) no fim do download; o conteúdo já está em `blobs/`: copie o blob para o nome que faltou em `snapshots/` (não é preciso ativar o Modo de Desenvolvedor).
- A Watch baixa mídia com yt-dlp; isso é feito só para estudo pessoal e o arquivo é descartado (ver `CONTENT_POLICY.md`).
- Watch não funciona no app em produção nem em sessões de nuvem sem o seu PC.

## Adaptadores (`tools/ingest/`, Python + uv, só biblioteca padrão)

| Comando | Entrada | O que faz | Estado |
|---|---|---|---|
| `register` / `register-all` | `content/sources/*.json` | Valida a ficha e grava em `source`; no lote, ficha inválida é registrada como falha e as outras seguem | testado |
| `subtitle` | .srt / .vtt | Remove marcação e repetição de legenda rolante, junta em janelas de ~30 s | testado |
| `html` | página salva | Texto por parágrafo com o título da seção; ignora script, menu e rodapé | testado |
| `pdf` | um ou vários PDFs | Texto por página (Poppler), metadados do `pdfinfo`, páginas sem texto marcadas `needs_ocr` | testado na nuvem (Poppler 24.02); **não verificado no PC** |
| `pdf-info` | PDF | Só os metadados (título, autor, páginas, datas) | testado na nuvem |
| `pdf-render` / `clean-run` | PDF + páginas | PNG das páginas escolhidas numa pasta descartável; `clean-run` apaga a pasta | testado na nuvem |
| `visual-note` | texto do curador | Descrição de equação/gráfico/tabela/quadro como segmento `visual_note` (página ou tempo); cada nota tem proveniência própria (`visual-note:p<N>:n-<hash do texto>`), então várias notas na mesma página convivem; a mesma nota de novo é pulada (`--force` regrava) | testado |
| `ocr-pending` | banco | Lista as páginas de PDF que precisam de OCR | testado |
| `text` | texto colado / .md | Parágrafos | testado |
| `rss-list` | feed oficial | Lista episódios, arquivo oferecido e transcrição publicada | testado (feed de exemplo) |
| `rss-episode` | feed + episódio(s) | Usa a transcrição publicada no feed se houver (VTT/SRT/JSON/HTML/texto; `asr` salvo se a ficha a declarar oficial); senão baixa o arquivo do `<enclosure>`, roda a Watch local e grava; apaga a mídia. `--index 0,1,2` processa vários | versão anterior testada no PC (2026-12-01, 1 episódio); mudanças da Fase 7b e da revisão de 2026-12-01 **não verificadas no PC** |
| `watch` | arquivo(s) local(is) | Watch com `--engine local`, `--out-dir` descartável, `--detail transcript`, perfil de transcrição (`--profile`/`--model`, ficha ou idioma) e cache; `--lang mixed` sem idioma forçado; `--chunk-s N` por trechos (experimental); recusa URLs, cookies e fonte sem ingestão permitida | idem; perfis, metadados e trechos testados com Watch simulada (2026-12-02), **não verificados no PC** |
| `asr-profiles` | `--source`/`--lang`/`--profile`/`--model` | Tabela dos perfis e o plano resolvido (perfil, modelo, idioma, origem de cada escolha, avisos), sem transcrever | testado |
| `asr-review` | id da transcrição | Revisão **humana** de uma transcrição ASR (`reviewed`/`rejected`/`unreviewed`, com quem e quando); recusa nomes de agente; não muda `kind` | testado |
| `benchmark` | áudios locais + referências | Compara modelos nos mesmos arquivos: tempo, memória de pico, segmentos, WER, timestamps | testado; **executado no PC em 2026-12-01** (small × large-v3) |
| `trace` | id do segmento | Fonte, licença, atribuição e execução (modelo, arquivo, sha256) do segmento | testado |
| `youtube-meta` | URL do YouTube | Título e canal via oEmbed, sem baixar | implementado |
| `note`, `search`, `stats` | — | Notas de curadoria, busca FTS5 (acentos e ß/ss), contagens | testado |
| `check` | `content/` + banco | validate-knowledge: direitos, citações conferidas na evidência, tempos dentro da duração, segmentos, alertas de injeção; **erro** se uma fonte sem ingestão permitida tem segmentos no banco; **alerta** para execuções que ficaram em `running` (processo morto, Ctrl+C) | testado |

Todo segmento passa por `safety.suspicious`: frases que parecem ordens a uma IA viram `injection_flag` (nunca são seguidas).

## Rastreabilidade, duplicidade e falhas (Fase 7b, migração `knowledge/0002`)

- **Cada execução** fica em `ingestion_run`: adaptador, status (`running`, `ok`, `skipped`, `failed`), **etapa** (`precheck`, `hash`, `download`, `extract`, `transcribe`, `parse`, `store`…), mensagem, arquivo/feed de entrada (`input_ref`), `content_sha256`, **cópia da licença e da atribuição** da fonte naquele momento, e modelo/device/compute type quando há transcrição.
- **Cada segmento** aponta para a execução que o gravou (`segment.run_id`). `trace <id>` mostra fonte, URL, licença atual, licença e atribuição da execução, arquivo, sha256, modelo e os metadados da execução (`run_meta`, ex.: origem da transcrição do feed).
- **Proveniência = chave de substituição.** Toda proveniência de arquivo inclui os 12 primeiros caracteres do sha256 e, quando há, a faixa ou o trecho:
  - PDF: `document-pdf:sha-<12>` (inteiro) ou `document-pdf:sha-<12>:p<ini>-<fim>` (`--first/--last`; `fim` = até o fim). Ingerir p.1 e depois p.2 guarda as duas; o PDF inteiro é outra chave (pode repetir páginas, nunca apaga).
  - `text`, `html`, `subtitle`: `<rótulo>:sha-<12>`; o rótulo é o `--provenance` (padrão `user-text`, `document-html`, `subtitle-file`). `a.txt` e `b.txt` não se apagam.
  - `watch`: `watch-local:whisperx-<modelo>:<idioma>:sha-<12>[:t<ini>-<fim>][:c<N>]` (trecho em segundos, normalizado; `<idioma>` = `de`/`en`/`pt` forçado ou `auto` na detecção automática; `:c<N>` = processado em trechos de N s); `--provenance` troca só o rótulo. Passada visual (`--detail` diferente de `transcript` ou `--timestamps`) ganha `:visual` e não substitui a de texto. Dois arquivos com nomes parecidos têm sha256 diferentes.
  - Episódio de podcast: `watch-local:whisperx-<modelo>:<idioma>:ep-<id>[:t<ini>-<fim>][:c<N>]`; transcrição do feed: `feed-transcript-unverified:<idioma>:ep-<id>` ou, se a ficha declarar oficial, `podcast-transcript:<idioma>:ep-<id>`.
  - `visual-note`: `visual-note:p<N>:n-<12 do sha256 do texto>` ou `visual-note:t<s>:n-<…>`.
- **Substituição** só acontece com `--force` e só na **mesma** chave (mesmo arquivo, mesma faixa/trecho, mesmo modelo/idioma). Segmentos de outra faixa, trecho ou arquivo nunca são apagados.
- **Duplicidade**: documentos e legendas têm chave por conteúdo (`sha256` do arquivo + faixa, tabela `ingested_item`); o mesmo PDF com outro nome, ou em outra fonte, não é gravado de novo (`skipped`). Episódios de podcast têm chave estável pelo feed + `guid` (+ trecho), conferida **antes** de baixar. Um item só conta como "já ingerido" se os segmentos daquela proveniência ainda são os que **aquela execução** gravou (`segment.run_id = ingested_item.run_id`; o mesmo vale para o cache de transcrição). Assim, num banco antigo em que `b.txt` sobrescreveu `a.txt` na proveniência fixa `user-text`, `a.txt` volta a ser ingerido (agora com chave própria) em vez de "pulado". `--force` regrava.
- **Pulado não é falha**: duplicado ou em cache imprime `pulado: …` e sai com 0, também nos comandos de um arquivo (`text`, `html`, `subtitle`, `visual-note`).
- **Lotes** (`register-all`, `pdf a.pdf b.pdf`, `watch a.m4a b.m4a`, `rss-episode --index 0,1,2`, `benchmark` com vários arquivos): um item que falha é registrado (`failed`, com etapa e mensagem) e os demais continuam; no fim o comando sai com código 1 se algum falhou. Fichas inválidas no `register-all` ficam registradas sem fonte (`source_id` nulo).
- **Execução interrompida**: uma execução que ficou em `running` (processo morto antes de registrar o fim) aparece como alerta no `check` (`running_runs`). Confira a etapa e rode o item de novo.
- **Watch só com arquivo local de fonte autorizada**: `watch`, `rss-episode` e `benchmark` passam pela mesma checagem de ingestão (abaixo); sem ela, nada é baixado nem transcrito. URLs (inclusive YouTube) continuam recusadas.

## Quem pode gravar evidência (`ingest` na ficha, migração `knowledge/0003`)

`usageMode` diz o que o **conteúdo publicado** faz com a fonte (`embed`, `quote`, `link-only`). Ele não diz se o texto ou o áudio pode entrar no `knowledge.db`. Isso fica num campo próprio da ficha `content/sources/<id>.json`:

| Campo | Valores | Padrão (ausente) | Efeito |
|---|---|---|---|
| `ingest` | `"allowed"`, `"forbidden"` | `"forbidden"` | Só `"allowed"` (e com `rightsCheckedAt`) permite gravar segmentos, baixar ou transcrever. O schema recusa `"allowed"` sem `rightsCheckedAt` |
| `feedTranscript` | `"official"`, `"unverified"` | origem não verificada | Transcrição publicada no feed (`podcast:transcript`) só vira `caption` com `"official"` |

**Checagem única** (`store.require_ingest_allowed`), na etapa `precheck` de toda execução que grava segmento (`pdf`, `html`, `text`, `subtitle`, `visual-note`, `watch`, `rss-episode`) e no `benchmark` (que transcreve), e de novo dentro de `replace_segments` como salvaguarda: fonte registrada, `rights_checked_at` preenchido e `ingest = 'allowed'`. **Exceção**: fonte com `platform: "user"` (texto do próprio Paulo), que dispensa os dois, desde que o id comece com `paulo-` ou `user-` (o `validate` da ficha exige o prefixo; ficha antiga sem ele no banco passa pelas checagens normais). `check` e `register` avisam quando uma ficha `user` tem URL externa (http/https fora de `localhost`), que sugere material de terceiro. A recusa fica em `ingestion_run` como `failed`, etapa `precheck`; em lote, os outros itens seguem; o comando sai com 1. No `rss-episode` a recusa acontece antes de baixar até o feed.

Fichas atuais: `coffee-break-german` é `link-only` no conteúdo **e** `ingest: "allowed"` (o áudio do feed oficial é transcrito localmente para curadoria, como em `SOURCES.md`); `mit-ocw-8-01sc-2016` e `mit-ocw-18-01sc-2010` são `"allowed"`; `openstax-university-physics-1` é `"forbidden"` (explícito); as demais não declaram e ficam proibidas (PhET, DW, CEFR e Wiktionary também não têm `rightsCheckedAt`).

**Depois de atualizar** (migração 0003): as fontes já registradas ficam `forbidden` até rodar `register-all` de novo, que copia o campo da ficha para o banco. Segmentos gravados antes por uma fonte proibida aparecem como **erro** no `check` e devem ser apagados.

## PDFs acadêmicos (Poppler)

- **Executáveis**: `pdfinfo` (metadados), `pdftotext` (texto), `pdftoppm` (imagens de páginas), `pdfimages` (saber se a página sem texto tem imagem). Procurados primeiro na pasta `WEKODA_POPPLER_BIN`, depois no PATH.
- **Atenção no PC do Paulo**: o `pdftotext` que aparece primeiro no PATH é o do Git for Windows (xpdf 4.06, `C:\Program Files\Git\ucrt64\bin`), não o do Poppler 26.09. Por isso defina `WEKODA_POPPLER_BIN` com a pasta `bin` do Poppler. Se o executável usado não for do Poppler (a versão do xpdf diz "xpdfreader"), o comando avisa.
- **Texto por página**: o número gravado em `segment.page` é o **índice físico** da página no arquivo (1 = primeira página do PDF), que é o que `pdftotext -f/-l` e `pdftoppm` usam. O número impresso (rótulo, ex. "xii") só é gravado em `document_page.label` quando o PyMuPDF está instalado. Referências bibliográficas e numeração ficam no texto da página como estão.
- **Modo**: o padrão é a ordem de leitura do `pdftotext` (melhor para artigos em duas colunas); `--layout` preserva a disposição física (melhor para tabelas).
- **Páginas sem camada de texto** (menos de 25 letras/dígitos): `needs_ocr` se têm imagem (provável digitalização) ou se não dá para saber; `blank` se não têm imagem. Ficam em `document_page` e no `meta_json` da execução; `ocr-pending` lista. **OCR não é feito**: só quando não houver texto e com decisão própria.
- **PyMuPDF** (`import fitz`) é **opcional**: se estiver instalado, entra quando o `pdftotext` falta/falha ou quando uma página vem vazia pelo `pdftotext` mas tem texto pelo PyMuPDF. Sem ele, tudo segue só com o Poppler. Não é dependência do projeto.
- **Análise visual** (equações, gráficos, tabelas, diagramas): `pdf-render <pdf> --pages 3,7` gera PNG a 150 dpi numa pasta descartável dentro de `WEKODA_WATCH_OUT`; o curador olha, descreve em texto (equação em LaTeX) e grava com `visual-note --page N`; depois `clean-run <pasta>`. Como na passada visual da Watch, a imagem não é guardada.

## Transcrição configurável (WhisperX via Watch local)

- **Configuração**: por **perfil de processamento** (seção "Perfis de transcrição" abaixo): `--profile`, ou `--model` (perfil `manual`), ou o bloco `asr` da ficha, ou o idioma. `--device`, `--compute-type` e `--batch-size` continuam valendo na CLI. As variáveis `WEKODA_ASR_*` só decidem quando nada acima decide.
- **Como chega à Watch**: a Watch 0.3.2 não tem opção de linha de comando para isso; ela lê `WATCH_WHISPERX_MODEL`, `WATCH_WHISPERX_DEVICE`, `WATCH_WHISPERX_COMPUTE_TYPE` (default/int8/float16/float32), `WATCH_WHISPERX_BATCH_SIZE` (padrão 8) e `WATCH_WHISPERX_LANGUAGE` do ambiente (ou de `~/.config/watch/.env`; a variável do processo vale mais). Nomes conferidos no PC em 2026-12-01 (`config.py` 154–159, `local_whisperx.py` 19–37). O idioma vai explícito (`de`/`en`/`pt`) em todos os perfis, **exceto** `multilingue` (ou `--lang mixed`): aí a variável de idioma não é definida e a herdada do processo é retirada; se o `~/.config/watch/.env` definir `WATCH_WHISPERX_LANGUAGE`, a execução falha com mensagem (senão a Watch forçaria aquele idioma sem ninguém ver). Os nomes ficam num só lugar (`wekoda_ingest/transcribe.py`, `WATCH_ENV`).
- **Cache**: chave = **configuração efetiva** (migração `knowledge/0004`): sha256 do arquivo + modelo + idioma forçado (ou `auto`) + trecho (`--start/--end`, normalizados em segundos) + device + compute type + tamanho dos trechos + batch size + versão da Watch. O **perfil não entra** (é metadado): `--profile de`, `--model large-v3 --lang de` e uma transcrição legada large-v3/de/cpu/int8 são a mesma coisa e não transcrevem de novo; `dev` e `en-validado` (os dois small/en/cpu/int8) também compartilham. Mudar modelo, idioma, device, compute type, trechos ou batch size transcreve de novo; repetir não. A versão da Watch (tirada da pasta do plugin no `WEKODA_WATCH_CMD`) é curinga quando desconhecida: registro antigo (sem versão) casa com qualquer versão; duas versões conhecidas e diferentes não casam. A versão do modelo informada pela saída só é conhecida depois de transcrever, então fica só como metadado. Transcrições anteriores à 0004 ficam com perfil `legado` e continuam servindo de cache. Se já existe transcrição com essa chave e seus segmentos (gravados por aquela execução) ainda estão no banco, a Watch **não** roda de novo (`skipped`); se ela foi feita para outra fonte, os segmentos são reaproveitados sem transcrever. `--force` refaz. Passadas visuais (`--detail` diferente de `transcript` ou `--timestamps`) não usam nem alimentam o cache; repetir a mesma passada visual exige `--force`.
- **Proveniência**: `watch-local:whisperx-<modelo>:<idioma>:sha-<12>[:t<ini>-<fim>][:c<N>]` (ou `…:ep-<id>[:t…]` nos episódios). Assim `small` e `large-v3` do mesmo arquivo convivem para comparação, e um trecho não substitui a transcrição completa. O perfil, o device e o compute type **não** entram na proveniência: só uma transcrição por (arquivo, modelo, idioma, trecho) fica ativa no banco; a nova substitui a anterior (com `--force` ou com outra configuração), e o histórico fica em `ingestion_run`. Para comparar configurações lado a lado use o `benchmark`. Gravações anteriores usam `watch-local:whisperx-<modelo>:<idioma>:<nome do arquivo, 40 caracteres>` (até a revisão de 2026-12-01) ou `watch-local:whisperx:<idioma>:…` (antes da Fase 7b, modelo não registrado); continuam no banco.
- **Legendas oficiais primeiro**: se a fonte publica legenda/transcrição (no feed, `podcast:transcript` em VTT, SRT, JSON, HTML ou texto; ou um arquivo `.srt/.vtt` do autor via `subtitle`), ela é usada e nada é transcrito. O feed não diz se a transcrição é humana ou de máquina: por padrão ela é gravada como **`asr`**, com proveniência `feed-transcript-unverified:…` e a nota de origem "transcrição do feed (origem não verificada)" nos metadados da execução (`trace` mostra em `run_meta.origin`). Só vira `caption` se a ficha declarar `"feedTranscript": "official"` (depois de conferir que o autor a publica como transcrição oficial/humana).
- **ASR nunca é validado**: tudo o que um modelo gera, **inclusive `large-v3`**, é gravado como `kind = 'asr'` (o banco recusa outro valor em `transcription.kind`). Validação pedagógica é do curador/reviewer-agent conferindo com o áudio.
- **Rede**: a Watch não define `HF_HOME`. No PC, `~/.cache/huggingface` e `~/.cache/torch` já apontam para o D:, mas a consulta ao Hugging Face falhou pelo Avast sem `HF_HOME` explícito; continue definindo `HF_HOME`, `TORCH_HOME`, `REQUESTS_CA_BUNDLE` e `SSL_CERT_FILE` só no processo (bloco do PowerShell abaixo). O wrapper repassa o ambiente do processo à Watch.

## Perfis de transcrição (decisão do Paulo em 2026-12-02; ADR-0018)

Mapa declarativo em `tools/ingest/wekoda_ingest/asr_profiles.py` (a lista de ids é a mesma do Zod, `AsrProfileId` em `src/content/schemas.ts`; um teste confere). Todos em **CPU int8**, a configuração local validada.

| perfil | modelo | idioma passado ao WhisperX | uso |
|---|---|---|---|
| `dev` | small | o pedido (forçado) | desenvolvimento, testes, passada preliminar; nunca conteúdo definitivo |
| `en-validado` | small | `en` | inglês de uma fonte cuja qualidade com small foi conferida (a ficha diz, com data) |
| `en` | large-v3 | `en` | inglês sem validação para aquela fonte (cautela) |
| `de` | large-v3 | `de` | alemão |
| `multilingue` | large-v3 | nenhum (detecção automática) | bilíngue/misto (ex.: Coffee Break German) |
| `manual` | o de `--model`/`WEKODA_ASR_MODEL` | o pedido | escolha à mão, fora dos perfis |

`uv run python -m wekoda_ingest asr-profiles --source <id> [--lang …] [--profile …]` mostra a tabela e o plano resolvido para a fonte (perfil, modelo, idioma, de onde veio cada escolha e avisos), sem transcrever.

### Como o perfil é escolhido (precedência)

1. **CLI**: `--profile P` ou `--model M` (perfil `manual`); os dois juntos são erro. `--lang` que contradiz o perfil da CLI (ex.: `--profile de --lang en`) é erro.
2. **Ficha** (`content/sources/<id>.json`, opcional): `"asr": {"profile": "…", "language": "de|en|pt|mixed", "qualityCheckedAt": "AAAA-MM-DD"}`. `en-validado` exige `qualityCheckedAt`. O `register` copia o bloco para `source.asr_json` (rode `register-all` depois de mudar uma ficha). Se `--lang` na CLI contradiz o perfil da ficha, a CLI vence e o perfil da ficha é ignorado com aviso.
3. **Idioma pedido** (`--lang`, senão `asr.language`, senão `language` da ficha): `de` → `de`; `mixed` → `multilingue`; `en` → `en`. `pt` não tem regra (não há fonte em português com áudio).
4. **Variáveis**: `WEKODA_ASR_PROFILE`, senão `WEKODA_ASR_MODEL` (perfil `manual`).
5. **Padrão**: `dev`.

Device e compute type: `--device`/`--compute-type` > o do perfil (cpu/int8) > `WEKODA_ASR_DEVICE`/`WEKODA_ASR_COMPUTE_TYPE` (só no perfil `manual`) > cpu/int8. Uma variável ignorada por causa de uma regra mais forte gera **aviso** no terminal; por exemplo, `WEKODA_ASR_MODEL=small` (bloco de desenvolvimento) não rebaixa mais alemão para small.

**Inglês sem validação vai para large-v3.** A decisão diz "small para inglês cuja qualidade tenha sido validada", e o small foi medido numa amostra só (MIT 8.01, 339 s, aula com áudio limpo e legenda oficial como referência). Isso não garante outras fontes (sotaque, ruído, música, vocabulário). O custo da cautela é tempo (~2,4× no benchmark), não qualidade. Quando o Paulo conferir o small numa fonte (amostra contra referência confiável), a ficha passa a ter `"asr": {"profile": "en-validado", "qualityCheckedAt": "…"}`. Nenhuma ficha foi marcada assim nesta mudança; o 8.01SC usa as legendas oficiais e não precisa de ASR.

### Conteúdo bilíngue

- `--lang mixed` ou perfil `multilingue`: nenhum idioma é forçado (nem `--sub-lang`). **Limite técnico**: o WhisperX detecta **um** idioma nos primeiros 30 s do áudio e usa esse idioma para o arquivo todo; não é detecção por segmento. Se o episódio abre em inglês, o resto pode ser tratado como inglês. Por isso a ficha do Coffee Break **não** foi mudada: `language: "de"` → perfil `de`, isto é, large-v3 **com idioma forçado em alemão**, num podcast em que o professor fala inglês. No benchmark, com `de` forçado, o small traduziu o inglês para alemão e o large-v3 manteve as duas línguas, mas isso é uma amostra: o large-v3 também pode traduzir trechos em inglês em outros episódios, e a detecção automática (que escolhe um idioma pelo começo do áudio) pode errar no sentido oposto. Escolher entre `de` forçado, `multilingue` e `--chunk-s` para o Coffee Break é **decisão do Paulo**, depois de comparar no PC alguns episódios nas três formas.
- **Por trechos (experimental)**: `--chunk-s N` (mínimo 30) roda a Watch em trechos de N s com `--start/--end`, cada um com a própria detecção de idioma, e junta o resultado. Custos: o modelo é recarregado em cada trecho (bem mais lento) e o corte fixo pode partir palavras. Precisa da duração do áudio (WAV, `ffprobe` no PATH ou `--end`). Tem chave própria (`:c<N>`) e não substitui a transcrição do arquivo de uma vez. Testado só com Watch simulada.
- **Tempos de trecho**: não foi verificado se a Watch 0.3.2 devolve os tempos de um trecho contados do início do arquivo ou do trecho. O pipeline decide pelos dados, com 1 s de tolerância nas bordas: cada trecho é `absoluto` (todas as deixas cabem em [início, fim] e não em [0, duração do trecho]), `relativo` (o contrário), `neutro` (trecho que começa em 0) ou `ambíguo` (cabem nas duas leituras, ex. uma só deixa em 119,5–120,5 s num trecho 120–240, ou em nenhuma). A decisão é **uma só** para todos os trechos da execução: se algum é ambíguo, ou se um trecho parece relativo e outro absoluto, a execução **falha** (etapa `parse`) sem gravar segmentos nem cache; as pastas já foram apagadas. Vale para `--start` e para `--chunk-s`; fica em `config_json.clip_times` e `passes[].clip_times`.
- **Idioma identificado por segmento**: gravado em `segment.meta_json` (`language_detected` e `language_scope`: `segmento` se a saída trouxe o idioma da deixa, `trecho` ou `arquivo` se veio da detecção do WhisperX). Com idioma forçado é sempre **"não identificado"** (forçar não é identificar). Sem informação na saída, **"não identificado"**. A junção em janelas de ~30 s nunca mistura idiomas diferentes.

### O que fica gravado (migração `knowledge/0004`)

| Onde | O quê |
|---|---|
| `ingestion_run` | `profile` (coluna nova), `model`, `device`, `compute_type`, `tool_version` (agora sempre preenchida: `watch 0.3.2 (pasta do plugin)` tirado do `WEKODA_WATCH_CMD`, ou `watch (versão não informada)`; versão do `pdftotext` no PDF; `wekoda_ingest 0.1.0` nos adaptadores próprios; a migração copia a versão do `pdftotext` de `meta_json.tool` nas execuções antigas). `meta_json.asr`: perfil e origem de cada escolha, idioma pedido/forçado/identificado, versão do modelo, o que a saída informou, tempo de processamento, duração do áudio, RTF, formato lido e trechos |
| `transcription` | chave de cache (configuração efetiva, com `batch_size` e `watch_version`); `profile` como metadado; `wall_s`, `audio_duration_s`, `rtf`, `language_requested`, `language_detected`, `model_version` (o que a saída informar; senão **"não informado"**), `tool_version`, `config_json`, `quality_json` (só os indicadores que vierem: `avg_logprob`, `no_speech_prob`, `compression_ratio`, média do `score` das palavras, `language_probability`; nada se não vierem), `review_status` |
| `segment` | `start_s`/`end_s` da janela e `meta_json` com os tempos originais das deixas, idioma e qualidade da janela |

A saída da Watch é lida em JSON primeiro (é o formato que pode trazer idioma, qualidade e versão), depois `.vtt/.srt`, depois Markdown; o formato lido fica registrado. Quais campos a Watch 0.3.2 escreve de fato **não foi verificado**: no PC, confira `trace <segmento>` depois da primeira execução.

### Revisão humana

`review_status` começa sempre `unreviewed`, inclusive ao transcrever de novo ou reaproveitar o cache. Só muda pelo comando `asr-review <id> --status reviewed|rejected --reviewer paulo [--note …]`, depois de conferir com o áudio; o banco exige quem e quando, e a mudança e o registro em `ingestion_run` (`asr-review`, etapa `review`, com o estado anterior) vão na **mesma transação**. "Revisado" **não** é "validado": o segmento continua `kind = 'asr'`, e a lição passa pelo reviewer-agent e pelo Paulo.

- **Recusar nomes de agente é política, não garantia**: o código não tem como provar que quem rodou o comando é uma pessoa. A regra é que agentes não rodam `asr-review` (CLAUDE.md, regra 7); o nome e a hora ficam registrados para auditoria.
- **Retranscrever não apaga a revisão em silêncio**: quando uma transcrição revisada é substituída (`--force`, ou outra configuração na mesma proveniência), a revisão anterior (quem, quando, nota) é gravada em `ingestion_run` (`asr-review`, etapa `archive`) na mesma transação, o terminal avisa e a nova transcrição começa `unreviewed`.

### Limites do benchmark (duas amostras)

O benchmark de 2026-12-01 teve **uma** amostra em inglês (MIT, 339 s) e **uma** em alemão/inglês (Coffee Break, sem referência oficial, avaliada a olho), as duas com idioma forçado (o código não permitia outra coisa). Ele mostra que o small pode falhar feio em áudio misto e que large-v3 não perdeu em nenhum dos dois; não mede sotaques, ruído, outras fontes, nem a detecção automática. Os perfis são o ponto de partida, não verdade geral: cada fonte nova em inglês começa em large-v3 até ser conferida, e o `multilingue`/`--chunk-s` precisam de benchmark próprio no PC antes de virar padrão de alguma ficha.

## Benchmark de modelos

`benchmark` roda cada modelo (`--models small,large-v3`) sobre os mesmos arquivos locais e mede:

| Medida | Como |
|---|---|
| Tempo de parede | relógio do processo da Watch (inclui carregar o modelo, como no uso real) |
| RTF | tempo ÷ duração do áudio (duração por `wave` para .wav ou `ffprobe`; ou `duration_s` no manifesto) |
| Memória de pico | **amostrada de fora a cada ~0,5 s**, só com biblioteca padrão (psutil não está no PC e não será instalado). Windows: um PowerShell auxiliar consulta `Get-CimInstance Win32_Process` e soma o `WorkingSetSize` da Watch e de todos os descendentes (ela chama `whisperx.exe`); também guarda o maior `PeakWorkingSetSize` de um processo da árvore. Linux: o mesmo pela `/proc` (VmRSS/VmHWM). Picos mais curtos que o intervalo podem escapar da soma; por isso as duas medidas |
| Segmentos | número de deixas da saída |
| WER | só com referência confiável (`<áudio>.ref.txt` ao lado, `--ref áudio=ref.txt` ou `ref` no manifesto): distância de edição por palavras, minúsculas, sem pontuação, **mantendo ä/ö/ü/ß** (`Straße` ≠ `Strasse`). Apóstrofo (`'`, `’`, `ʼ`…) e hífen **dentro** da palavra são apagados igualmente na referência e na hipótese, juntando a palavra (`geht's` = `gehts`; `E-Mail` = `Email`); hífen solto (`Hin- und`) vira espaço. **Continuam contando como erro**: números por extenso × algarismos (`drei` ≠ `3`), hífen × espaço (`E-Mail` ≠ `E Mail`) e contração × forma longa (`geht's` ≠ `geht es`). Prefira referências escritas no mesmo estilo que o modelo usa |
| Timestamps | inícios monotônicos, fim ≥ início, sobreposições, segmentos além da duração, maior lacuna e cobertura (união dos intervalos ÷ duração) |

Saída: Markdown na tela e nos arquivos `--json` / `--md`. Cada medição também vai para `ingestion_run` (adaptador `benchmark`). Um arquivo que falha é registrado e os outros seguem. O benchmark **não** valida transcrição: a saída de qualquer modelo continua sendo ASR.

Manifesto (caminhos relativos ao arquivo do manifesto):

```json
[
  {"file": "amostras/fisica-en-01.wav", "lang": "en", "ref": "amostras/fisica-en-01.ref.txt", "source": "id-da-fonte-de-fisica", "label": "aula 1, 2 min"},
  {"file": "amostras/cbg-de-01.wav", "lang": "de", "source": "coffee-break-german", "label": "episódio, 2 min"}
]
```

Amostras: trechos curtos (1–3 min) de fontes **registradas com direitos conferidos**; a referência só conta se for confiável (legenda oficial, transcrição do autor, ou transcrição conferida pelo Paulo).

## Regras de fonte decididas na Fase 5

- **YouTube**: só link ou player oficial. Nada de yt-dlp nem Watch em URL do YouTube (Termos do YouTube; decisão do Paulo em 2026-12-01). O wrapper da Watch só aceita arquivo local e recusa qualquer URL (inclusive do YouTube); liberar exige nova decisão do Paulo e mudança de código.
- **Podcasts**: só o arquivo do feed RSS oficial. Transcrições pagas não são usadas.
- **OpenStax**: o texto não entra no banco (o livro pede que não alimente IA). Fica como referência por seção. A ficha declara `"ingest": "forbidden"` e todo comando que grava segmento recusa a fonte (etapa `precheck`).

## Como rodar no PC (PowerShell, na pasta do projeto)

```powershell
$env:WEKODA_DATA_DIR = "D:\WekodaData"
$env:WEKODA_WATCH_OUT = "D:\ClaudeWatch\runs"
# Não há "watch" no PATH: aponte para o python.exe + script da skill (nada de .cmd/.bat)
$env:WEKODA_WATCH_CMD = "$env:LOCALAPPDATA\Programs\Python\Python314\python.exe $HOME\.claude\plugins\cache\claude-video\watch\0.3.2\skills\watch\scripts\watch.py"
# A Watch/WhisperX precisa achar o modelo no D: e passar pelo Avast (só neste processo)
$env:HF_HOME = "D:\ClaudeWatch\huggingface"
$env:TORCH_HOME = "D:\ClaudeWatch\torch"
$env:REQUESTS_CA_BUNDLE = "$HOME\.config\watch\ca-bundle-avast.pem"
$env:SSL_CERT_FILE = $env:REQUESTS_CA_BUNDLE
# Poppler: a pasta bin do Poppler 26.09 (ajuste o caminho; o pdftotext do PATH é o xpdf do Git)
$env:WEKODA_POPPLER_BIN = "<pasta do Poppler>\Library\bin"
# Transcrição: o perfil vem da CLI, da ficha ou do idioma (alemão → large-v3). As variáveis WEKODA_ASR_* só valem
# quando nada disso decide; para testes rápidos use --profile dev no comando.
cd tools\ingest
uv run python -m wekoda_ingest register-all   # também depois de atualizar: copia `ingest`/`feedTranscript` das fichas
uv run python -m wekoda_ingest rss-list https://feeds.acast.com/public/shows/coffeebreakgerman --limit 5
uv run python -m wekoda_ingest asr-profiles --source coffee-break-german          # plano: perfil de (large-v3), sem transcrever
uv run python -m wekoda_ingest rss-episode https://feeds.acast.com/public/shows/coffeebreakgerman --index 0 --source coffee-break-german   # perfil de (pela ficha)
uv run python -m wekoda_ingest rss-episode https://feeds.acast.com/public/shows/coffeebreakgerman --index 0 --source coffee-break-german --profile dev   # teste rápido (small)
uv run python -m wekoda_ingest rss-episode https://feeds.acast.com/public/shows/coffeebreakgerman --index 0 --source coffee-break-german --lang mixed --chunk-s 120   # experimental
uv run python -m wekoda_ingest watch "D:\Amostras\aula.m4a" --source <id> --lang en --start 0:00 --end 10:00   # perfil en (large-v3)
uv run python -m wekoda_ingest asr-review 12 --status reviewed --reviewer paulo --note "conferido com o áudio, 0–10 min"
# PDFs
uv run python -m wekoda_ingest pdf-info "D:\Fontes\notas.pdf"
uv run python -m wekoda_ingest pdf "D:\Fontes\notas.pdf" --source <id>
uv run python -m wekoda_ingest ocr-pending --source <id>
uv run python -m wekoda_ingest pdf-render "D:\Fontes\notas.pdf" --pages 12,15
uv run python -m wekoda_ingest visual-note --source <id> --page 12 --text "Diagrama de corpo livre: peso m g para baixo, normal N para cima; equação \(N - mg = 0\)."
uv run python -m wekoda_ingest clean-run "D:\ClaudeWatch\runs\pdf-xxxx"
# Benchmark (amostras curtas; não grava segmentos)
uv run python -m wekoda_ingest benchmark --manifest "D:\Amostras\bench.json" --models small,large-v3 --device cpu --compute-type int8 --json "D:\Amostras\bench-resultado.json" --md "D:\Amostras\bench-resultado.md"
uv run python -m wekoda_ingest trace 123
uv run python -m wekoda_ingest stats
uv run python -m wekoda_ingest check
uv run python -m unittest discover -s tests -t .   # ou: py -3 -m unittest ... ("python" no PATH pode ser o atalho da Microsoft Store)
```

Sem `HF_HOME`, a Watch tenta baixar o modelo do Hugging Face e falha com `CERTIFICATE_VERIFY_FAILED` (Avast), mesmo com o modelo já no D: (visto em 2026-12-01).

Se `uv` falhar com erro de certificado (Avast), use só no processo `$env:SSL_CERT_FILE = "$HOME\.config\watch\ca-bundle-avast.pem"`.
