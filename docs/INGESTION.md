# Pipeline de ingestão e uso da skill Watch

> Status: **proposto** (Fase 2). Implementação dos adaptadores na Fase 5.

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
   `watch "<url>" --engine local --detail transcript --sub-lang de --out-dir D:\ClaudeWatch\runs`
   → salvar a transcrição segmentada no `knowledge.db` → apagar a pasta da execução.
2. **Passada visual** (só quando o visual importa, ex.: física no quadro):
   ler a transcrição, escolher os momentos, e rodar
   `watch "<url>" --engine local --start 4:00 --end 12:00 --timestamps 4:32,7:10 --resolution 1024 --out-dir D:\ClaudeWatch\runs`
   → descrever em texto o que os quadros mostram (equação em LaTeX, diagrama) e salvar como `segment` do tipo `visual_note` → apagar a pasta.

### Limites conhecidos

- WhisperX roda em CPU: um vídeo de 20 min sem legenda pode levar vários minutos.
- O modelo `small` pode errar em alemão rápido; `large-v3` (2,9 GB, ~6 GB de RAM) é a alternativa, com aprovação.
- A Watch baixa mídia com yt-dlp; isso é feito só para estudo pessoal e o arquivo é descartado (ver `CONTENT_POLICY.md`).
- Watch não funciona no app em produção nem em sessões de nuvem sem o seu PC.

## Adaptadores (Fase 5, em `tools/ingest/`, Python com uv)

| Adaptador | Entrada | Mecanismo |
|---|---|---|
| `youtube` | URL | yt-dlp (metadados, legendas) → Watch se precisar |
| `podcast_rss` | URL do feed | Leitura do RSS; transcrição publicada pelo podcast se houver; senão WhisperX local |
| `local_audio` | Arquivo próprio ou licenciado | WhisperX |
| `subtitle` | .srt / .vtt | Parser |
| `document` | PDF / HTML de fonte aberta | Extração de texto com número de página |
| `user_text` | Texto colado / .md | Direto |

Todos produzem o mesmo formato: `Source` + lista de `Segment` (validados por `src/content/schemas.ts`) e gravam no `knowledge.db`.
