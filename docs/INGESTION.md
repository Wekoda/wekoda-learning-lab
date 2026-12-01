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
| `WATCH_WHISPERX_LANGUAGE` | `de` ou `en` conforme o vídeo | Sem legenda, a dica de idioma melhora a transcrição local |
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
- O modelo `small` pode errar em alemão rápido; `large-v3` (2,9 GB, ~6 GB de RAM) é a alternativa, com aprovação.
- A Watch baixa mídia com yt-dlp; isso é feito só para estudo pessoal e o arquivo é descartado (ver `CONTENT_POLICY.md`).
- Watch não funciona no app em produção nem em sessões de nuvem sem o seu PC.

## Adaptadores (`tools/ingest/`, Python + uv, só biblioteca padrão)

| Comando | Entrada | O que faz | Estado |
|---|---|---|---|
| `register` / `register-all` | `content/sources/*.json` | Valida a ficha e grava em `source` | testado |
| `subtitle` | .srt / .vtt | Remove marcação e repetição de legenda rolante, junta em janelas de ~30 s | testado |
| `html` | página salva | Texto por parágrafo com o título da seção; ignora script, menu e rodapé | testado |
| `pdf` | PDF aberto | Texto por página (precisa do `pdftotext`, que **não** está instalado: pedir aprovação antes) | implementado |
| `text` | texto colado / .md | Parágrafos | testado |
| `rss-list` | feed oficial | Lista episódios, arquivo oferecido e transcrição publicada | testado (feed de exemplo) |
| `rss-episode` | feed + episódio | Usa a transcrição do feed se houver; senão baixa o arquivo do `<enclosure>`, roda a Watch local e grava; apaga a mídia | testado no PC (2026-12-01, 1 episódio) |
| `watch` | arquivo local | Watch com `--engine local`, `--out-dir` descartável, `--detail transcript`; recusa URLs e cookies | testado no PC via `rss-episode` (2026-12-01) |
| `youtube-meta` | URL do YouTube | Título e canal via oEmbed, sem baixar | implementado |
| `note`, `search`, `stats` | — | Notas de curadoria, busca FTS5 (acentos e ß/ss), contagens | testado |
| `check` | `content/` + banco | validate-knowledge: direitos, citações conferidas na evidência, tempos dentro da duração, segmentos, alertas de injeção | testado |

Todo segmento passa por `safety.suspicious`: frases que parecem ordens a uma IA viram `injection_flag` (nunca são seguidas).

## Regras de fonte decididas na Fase 5

- **YouTube**: só link ou player oficial. Nada de yt-dlp nem Watch em URL do YouTube (Termos do YouTube; decisão do Paulo em 2026-12-01). O wrapper da Watch só aceita arquivo local e recusa qualquer URL (inclusive do YouTube); liberar exige nova decisão do Paulo e mudança de código.
- **Podcasts**: só o arquivo do feed RSS oficial. Transcrições pagas não são usadas.
- **OpenStax**: o texto não entra no banco (o livro pede que não alimente IA). Fica como referência por seção.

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
cd tools\ingest
uv run python -m wekoda_ingest register-all
uv run python -m wekoda_ingest rss-list https://feeds.acast.com/public/shows/coffeebreakgerman --limit 5
uv run python -m wekoda_ingest rss-episode https://feeds.acast.com/public/shows/coffeebreakgerman --index 0 --source coffee-break-german --lang de
uv run python -m wekoda_ingest stats
uv run python -m wekoda_ingest check
uv run python -m unittest discover -s tests -t .   # ou: py -3 -m unittest ... ("python" no PATH pode ser o atalho da Microsoft Store)
```

Sem `HF_HOME`, a Watch tenta baixar o modelo do Hugging Face e falha com `CERTIFICATE_VERIFY_FAILED` (Avast), mesmo com o modelo já no D: (visto em 2026-12-01).

Se `uv` falhar com erro de certificado (Avast), use só no processo `$env:SSL_CERT_FILE = "$HOME\.config\watch\ca-bundle-avast.pem"`.
