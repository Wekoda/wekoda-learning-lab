# Fontes

> Nenhuma fonte pode ser usada em conteúdo `in_review` ou `validated` sem a coluna "Verificado em" preenchida (`python -m wekoda_ingest check` confere).
> "Verificado" significa: licença ou titular dos direitos lidos na página oficial na data indicada. Fonte só com titular conhecido e "todos os direitos reservados" pode ser usada **só como link** (com tempo `&t=` ou localizador), nunca citada nem incorporada.

## Conferidas em 2026-12-01 (Fase 5)

| Fonte (id) | Licença / termos lidos | Onde | Uso no Wekoda | Ingestão no knowledge.db |
|---|---|---|---|---|
| OpenStax University Physics Vol. 1 (`openstax-university-physics-1`) | **CC BY-NC-SA 4.0** (não é CC BY, como estava anotado). O livro pede que o texto **não seja usado para treinar ou alimentar IA generativa** sem permissão escrita | Prefácio e rodapé das seções 3.4 e 3.5 | Referência por seção (`locator`), texto próprio, sem citação | **Não**: o texto não entra no banco nem é lido por agentes |
| MIT OpenCourseWare | CC BY-NC-SA 4.0; seção "Permitted Use of AI Training" permite uso com IA com atribuição, sem fins comerciais e ShareAlike (atualizado em 08/11/2026) | ocw.mit.edu/pages/privacy-and-terms-of-use | Fonte principal de evidência de física (notas e vídeos baixados pelo próprio site) | Sim, no PC (curso e URLs a escolher; a busca do site não abre na nuvem) |
| Coffee Break German (`coffee-break-german`) | © Radio Lingua Ltd; áudio gratuito no feed RSS oficial (Acast, `feeds.acast.com/public/shows/coffeebreakgerman`); transcrições oficiais são pagas (Coffee Break Academy) | Página do episódio na Acast e feed de outro programa da mesma editora | Só link com tempo | Sim, no PC: MP3 do feed → Watch local → transcrição própria; mídia apagada |
| YouTube (qualquer vídeo) | Termos (versão de 17/03/2025) proíbem baixar conteúdo e acessar o serviço por meios automatizados sem permissão escrita; permitem assistir para uso pessoal | youtube.com/static?template=terms | Link ou player oficial (`embed`) | **Não** (decisão do Paulo em 2026-12-01: só downloads oficiais). Metadados via oEmbed |
| Goethe-Institut | A página de termos lida cobre só a área de comunidade; não há licença de reuso para PDFs (ex.: listas de palavras) | goethe.de/ins/ru/en/nut.html | Só referência de nível, sem copiar listas | Não |
| DW Nicos Weg (`dw-nicos-weg-a1`) | © DW; termos do site **não conferidos**; o feed RSS oficial foi bloqueado na nuvem | — | Rascunho, link-only | Pendente (conferir no PC) |
| CEFR Companion Volume (`coe-cefr-companion-2020`) | **Não conferido**: a página oficial não abriu | — | Rascunho, link-only | Não |


## Física

| Fonte | Tipo | Uso pretendido | Licença (a confirmar) | Verificado em |
|---|---|---|---|---|
| OpenStax University Physics (vol. 1–3) | Livro-texto aberto | Referência por seção, só link (ver tabela acima) | CC BY-NC-SA 4.0 | 2026-12-01 |
| MIT OpenCourseWare (8.01, 8.02…) | Curso | Evidência (download do próprio site) | CC BY-NC-SA 4.0, uso com IA permitido | 2026-12-01 |
| PhET Colorado | Simulações | Link/embed conforme termos | A confirmar | — |
| Khan Academy | Vídeos/exercícios | Link | A confirmar | — |
| 3Blue1Brown | Vídeos | Embed YouTube + link `&t=` | A confirmar | — |
| PBS Space Time | Vídeos | Embed + link | A confirmar | — |
| Physics Girl | Vídeos | Embed + link | A confirmar | — |

## Alemão

| Fonte | Tipo | Uso pretendido | Licença (a confirmar) | Verificado em |
|---|---|---|---|---|
| DW — Nicos Weg | Curso A1–B1 | Link/embed conforme termos | A confirmar | — |
| Easy German | Vídeos/podcast | Embed + link | A confirmar | — |
| Coffee Break German | Podcast | Link | A confirmar | — |
| Slow German | Podcast | Link | A confirmar | — |
| Goethe-Institut (materiais públicos, descritores e listas de vocabulário) | Referência | Referência de nível | A confirmar | — |
| Council of Europe — CEFR Companion Volume (2020) | Referência | Descritores can-do | A confirmar | — |

## Pesquisa em aprendizagem (base de `LEARNING_DESIGN.md`)

Referências conhecidas, a localizar e conferir antes de citar em conteúdo:

- Dunlosky et al. (2013), "Improving Students' Learning With Effective Learning Techniques", *Psychological Science in the Public Interest* — prática de recuperação, prática distribuída, intercalação.
- Roediger & Karpicke (2006) — efeito de testagem.
- Sweller — teoria da carga cognitiva e efeito do exemplo resolvido.
- Bloom (1984), "The 2 Sigma Problem" — aprendizagem para o domínio.
- Krashen — hipótese do input compreensível.
- Documentação do FSRS (open-spaced-repetition) — algoritmo de agendamento.

## Repositórios de referência técnica (lidos em 2026-11-30)

ts-fsrs (MIT, integrar), bradautomates/claude-video (MIT, curadoria), anthropics/skills (Apache-2.0/mista), source-to-skill (MIT), course-builder (MIT), learnframe (MIT), learncache (MIT), Lector (**AGPL-3.0**, não copiar código), lute-v3 (MIT).
