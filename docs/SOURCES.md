# Fontes

> Nenhuma fonte pode ser usada em conteúdo `in_review` ou `validated` sem a coluna "Verificado em" preenchida (`python -m wekoda_ingest check` confere).
> "Verificado" significa: licença ou titular dos direitos lidos na página oficial na data indicada. Fonte só com titular conhecido e "todos os direitos reservados" pode ser usada **só como link** (com tempo `&t=` ou localizador), nunca citada nem incorporada.

## Conferidas em 2026-12-01 (Fase 5)

| Fonte (id) | Licença / termos lidos | Onde | Uso no Wekoda | Ingestão no knowledge.db |
|---|---|---|---|---|
| OpenStax University Physics Vol. 1 (`openstax-university-physics-1`) | **CC BY-NC-SA 4.0** (não é CC BY, como estava anotado). O livro pede que o texto **não seja usado para treinar ou alimentar IA generativa** sem permissão escrita | Prefácio e rodapé das seções 3.4 e 3.5 | Referência por seção (`locator`), texto próprio, sem citação | **Não**: o texto não entra no banco nem é lido por agentes |
| MIT OpenCourseWare | CC BY-NC-SA 4.0. Termos conferidos em 2026-12-02 ("Last Updated: 08/11/2026", string literal): a seção "Permitted Use of AI Training" trata **só de treinar modelos** (permitido com atribuição, uso não comercial do modelo e mesma licença); o Wekoda não treina modelos. Extrair texto, transcrever localmente e consultar o `knowledge.db` para estudo pessoal é cópia/adaptação técnica coberta pela CC (2(a)(1) e 2(a)(4)). Uso comercial vedado ("based on the use, not the user"). ShareAlike só quando se **compartilha material adaptado** (exercício traduzido/adaptado publicado em `content/` → CC BY-NC-SA 4.0 com atribuição e nota de mudança); lição escrita do zero com link não é adaptação. Conteúdo marcado "All rights reserved" ou de terceiros sem "Used with permission" **não** está coberto. Atribuição: "[Autor]. [Curso]. [Período]. Massachusetts Institute of Technology: MIT OpenCourseWare, https://ocw.mit.edu/. License: Creative Commons BY-NC-SA." | ocw.mit.edu/pages/privacy-and-terms-of-use | Fonte principal de evidência de física (notas e vídeos baixados pelo próprio site) | Sim, no PC (curso e URLs a escolher; a busca do site não abre na nuvem) |
| MIT 8.01SC Classical Mechanics, Fall 2016 (`mit-ocw-8-01sc-2016`) | **CC BY-NC-SA 4.0** (página do curso). Termos do OCW conferidos em 2026-12-02 (ver linha acima: cláusula de IA só sobre treino; processamento local para estudo coberto pela CC; itens "All rights reserved" excluídos). O item `MIT8.01F16` do Internet Archive (vídeos e legendas oficiais) declara BY-NC-SA 3.0; prevalece o OCW | Página do curso no OCW, termos do OCW e item `MIT8.01F16` no Internet Archive | **Espinha dorsal** da trilha de física (ordem dos conceitos e `refs` por lição do curso); trechos curtos; exercícios adaptados com atribuição. Adaptações publicadas em `content/` ficam sob CC BY-NC-SA 4.0. Estrutura conferida em 2026-12-02: Lesson 0 (0.1–0.6) em Review: Vectors; Lessons 1–3 em Week 1; Lesson 5 (5.1–5.3) em Week 2; Online Textbook com 31 PDFs (notas de 2022, prefixo `mit8_01scs22_chapterN`); Readings associa as lições a seções do livro. Nenhuma das páginas conferidas traz "All rights reserved". Não use como localizador os slugs `resources/N-M` das páginas de vídeo, porque não coincidem com a numeração das lições: use as URLs `pages/...` | Sim, no PC: transcrições oficiais (PDF/SRT) e livro-texto do curso |
| MIT 18.01SC Single Variable Calculus, Fall 2010 (`mit-ocw-18-01sc-2010`) | **CC BY-NC-SA 4.0** (página do curso); mesmos termos do OCW, conferidos em 2026-12-02 (ver linha "MIT OpenCourseWare") | Página do curso no OCW e termos do OCW | Matemática **sob demanda** (conceitos `mat-*` da trilha de física), nas mesmas condições do 8.01SC | Sim, no PC, nas mesmas condições do 8.01SC (materiais oficiais do curso) |
| PhET Interactive Simulations (`phet-colorado`) | **CC BY-NC 4.0** para simulações HTML publicadas a partir de 29/03/2026 (phet.colorado.edu/en/licensing, lida em 2026-12-02 com o Edge no PC); versões anteriores ("Historical", data no menu About) em CC BY 4.0 (/en/licensing/html). Atribuição obrigatória, junto do ponto de uso e legível: "Simulation by PhET Interactive Simulations, University of Colorado Boulder, licensed under CC BY-NC 4.0 (https://phet.colorado.edu)."; logo visível e inalterado. Uso comercial (inclui anúncios, produto pago, distribuição institucional) exige licença comercial. Termos de uso (Version 1.0, 20/09/2026) proíbem enquadrar o site ("Frame the Site"); embed/iframe não é autorizado expressamente; baixar a sim pelo botão oficial é oferecido (/en/offline-access) | /en/licensing, /en/licensing/html, /en/terms-of-use, /en/offline-access | **Link para a página oficial da simulação**, com a atribuição. Cópia local baixada pelo botão oficial, sem modificar, só se o Paulo aprovar (uso pessoal não comercial é coerente com a CC BY-NC, mas não está escrito literalmente). Sem iframe do site. Simulações próprias do projeto quando a integração não couber | Não |
| 3Blue1Brown | Licença **não verificada** | — | Só link com tempo (`&t=`) | Não |
| Coffee Break German (`coffee-break-german`) | © Radio Lingua Ltd; áudio gratuito no feed RSS oficial (Acast, `feeds.acast.com/public/shows/coffeebreakgerman`); transcrições oficiais são pagas (Coffee Break Academy) | Página do episódio na Acast e feed de outro programa da mesma editora | Só link com tempo | Sim, no PC: MP3 do feed → Watch local → transcrição própria; mídia apagada |
| YouTube (qualquer vídeo) | Termos (versão de 17/03/2025) proíbem baixar conteúdo e acessar o serviço por meios automatizados sem permissão escrita; permitem assistir para uso pessoal | youtube.com/static?template=terms | Link ou player oficial (`embed`) | **Não** (decisão do Paulo em 2026-12-01: só downloads oficiais). Metadados via oEmbed |
| Goethe-Institut | A página de termos lida cobre só a área de comunidade; não há licença de reuso para PDFs (ex.: listas de palavras) | goethe.de/ins/ru/en/nut.html | Só referência de nível, sem copiar listas | Não |
| DW Nicos Weg (`dw-nicos-weg-a1`) | © DW; termos do site **não conferidos**; o feed RSS oficial foi bloqueado na nuvem | — | Rascunho, link-only | Pendente (conferir no PC) |
| CEFR Companion Volume (`coe-cefr-companion-2020`) | © Council of Europe 2020, "All rights reserved"; reprodução só com autorização escrita | PDF oficial rm.coe.int/16809ea0d4, verso da folha de rosto (2026-12-01) | Link-only; objetivos parafraseados. Descritores A1 conferidos no PDF (parafraseados): Conversation (p. 74), conversa simples e apresentações; Sustained monologue: describing experience (p. 63), descrever a si mesmo, o que faz e onde mora; Obtaining goods and services (p. 78), números, quantidades, preço e horas; Information exchange (p. 79), perguntas simples sobre si e outras pessoas. Dizer o próprio nome fica no Pre-A1 | Não **Validada em 2026-12-02 (aprovação do Paulo):** páginas conferidas no PDF do Companion Volume (cópia em goethe.de/resources/files/pdf342/cefr-companion-volume_eng-v1.pdf): Conversation A1 p. 74 (cumprimentos, apresentações e despedidas; também Pre-A1), Sustained monologue A1 p. 63, Obtaining goods and services A1 p. 78, Information exchange A1 p. 79. Uso continua só link e paráfrase própria; referência de competência, não fonte lexical. |
| Wiktionary alemão (`de-wiktionary`) | CC BY-SA 4.0 (rodapé atual dos verbetes; a página Lizenzbestimmungen está desatualizada e cita 3.0/GFDL) | Rodapé de /wiki/Glas (2026-12-01) | Referência lexical, link-only, sem copiar verbetes. Os 46 substantivos do conteúdo conferidos em 2026-12-01 (gênero e plural na tabela do verbete), todos batendo; variantes regionais anotadas (der Radio, der Kilo, der Taxi); verbos ainda não conferidos | Não **Validada em 2026-12-02 (aprovação do Paulo):** rodapé reconfirmado ("Creative Commons Namensnennung – Weitergabe unter gleichen Bedingungen 4.0", de.wiktionary.org/wiki/es). Conferidos em 2026-12-02 (Wiktionary e Duden): gênero/plural de Morgen, Abend, Nacht, Frau, Herr, Wiedersehen, Hunger, Durst, Zeit, Lehrerin, Schülerin, Ärztin, Arzt, Tisch, Buch, Kind, Apfel, Computer, Kätzchen, Handy, Foto (das; die Foto só na Suíça); registro de servus, tschüss, auf Wiedersehen/Wiederschauen, Ciao/Tschau, wie geht's; pronomes; liegen (sein no sul/Áustria/Suíça) e warten; 24 verbos da tabela anterior. |


## Física

| Fonte | Tipo | Uso pretendido | Licença (a confirmar) | Verificado em |
|---|---|---|---|---|
| OpenStax University Physics (vol. 1–3) | Livro-texto aberto | Referência por seção, só link (ver tabela acima) | CC BY-NC-SA 4.0 | 2026-12-01 |
| MIT OpenCourseWare (8.01SC 2016, 18.01SC 2010; ver tabela acima) | Curso | Espinha dorsal da física (8.01SC) e matemática sob demanda (18.01SC); evidência baixada do próprio site | CC BY-NC-SA 4.0, uso com IA permitido com atribuição, NC e SA | 2026-12-01 |
| PhET Colorado (`phet-colorado`) | Simulações | Link para a sim oficial com atribuição; sem iframe | CC BY-NC 4.0 (desde 29/03/2026; anteriores CC BY 4.0) | 2026-12-02 |
| Khan Academy | Vídeos/exercícios | Link | A confirmar | — |
| 3Blue1Brown | Vídeos | Só link com tempo (`&t=`) | Não verificada | — |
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
| Council of Europe — CEFR Companion Volume (2020) | Referência | Descritores can-do | © CoE, all rights reserved: só link e paráfrase | — |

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
