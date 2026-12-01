# Design system

> Status: **aprovado pelo Paulo em 2026-12-01**, com pedido de mais interação e gatilhos de engajamento (rodada 2, abaixo). Protótipo navegável em `design/prototype/index.html` com dados de exemplo.

## Direção

Um **caderno de laboratório digital**: fundo neutro frio, coluna de leitura com serifa para estudar com calma e interface em sans-serif para operar. A cor só diz duas coisas: em qual laboratório você está (azul = Física, roxo = Alemão) e o que exige ação.

O elemento-assinatura é o **trilho de conceitos**: cada trilha aparece como uma linha de estações em ordem de pré-requisito. Cada estação mostra o estado de domínio pela forma do ícone, não só pela cor. Isso torna visível o princípio central do `LEARNING_DESIGN.md`: exposição não é domínio.

| Estado | Ícone | Significado |
|---|---|---|
| Não visto | círculo vazio | nunca aberto |
| Exposto | ¼ preenchido | leu ou assistiu, sem prática |
| Em prática | ½ preenchido | tem tentativas, ainda abaixo do limiar |
| Dominado | cheio | avaliação ≥ 80% + 2 revisões espaçadas |
| Retido | cheio com anel | revisão bem-sucedida após ≥ 21 dias |

## Tokens

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--paper` | #f6f7f9 | #0f1521 | fundo da página |
| `--sheet` | #ffffff | #151d2c | superfícies de leitura e painéis |
| `--ink` | #17202e | #e8ecf3 | texto principal |
| `--ink-2` | #4a5568 | #a9b4c6 | texto secundário |
| `--rule` | #d9dee7 | #2a3549 | bordas e divisórias |
| `--phys` | #1d4fd7 | #8fb0ff | Physics Lab |
| `--deu` | #6a35c9 | #c3a6ff | Deutsch Lab |
| `--ok` / `--bad` | #17703c / #b3261e | #7fd69c / #ff9c94 | acerto e erro, sempre com ícone e texto |
| `--der` / `--die` / `--das` | azul / vermelho / verde | versões claras | gênero; o artigo aparece sempre escrito, a cor só reforça |

**Tipografia:** Bricolage Grotesque (interface e títulos) e Source Serif 4 (texto de lição, leitor de alemão, cartões). Escala: 13, 16, 19, 24 e 32 px. A coluna de leitura tem no máximo 68 caracteres; o leitor de alemão, 62 caracteres com entrelinha 1,9 para facilitar tocar nas palavras.

**Matemática:** KaTeX com saída MathML. O navegador desenha as fórmulas sem baixar fontes extras, e leitores de tela leem a fórmula.

## Telas

### Painel
1. **Hoje**: revisões devidas (primeira ação), continuar a lição e minutos estudados vs. meta.
2. **Trilhos** de Física e Alemão com o estado de cada conceito, mais a legenda.
3. **Retenção nas revisões** (linha com meta de 90%) e **Precisa de reforço** (conceitos com mais erros ou esquecimentos).

Sem pontos nem ligas. Em vez de streak, a **semana de estudo** (decisão do Paulo em 2026-12-01): dias estudados nos últimos 7 e meta semanal; faltar um dia não zera nada.

### Physics Lab (lição)
- Sumário lateral com seções vistas (✓) e a atual; vira faixa horizontal em telas estreitas.
- Objetivos e pré-requisitos com o estado de domínio de cada um.
- **Bloco de equação**: fórmula, tabela de variáveis (símbolo, grandeza, unidade SI, dimensão) e hipóteses.
- **Simulação**: lançamento oblíquo com controles de ângulo e velocidade, mostrando o alcance pela fórmula e pela integração numérica (Δt = 1 ms) lado a lado.
- **Verificação**: múltipla escolha com feedback próprio para cada alternativa e confiança declarada antes de conferir (P10 do desenho pedagógico).

### Deutsch Lab
- **Leitor**: cada palavra é um botão com estado nova / aprendendo / conhecida; o painel mostra artigo colorido e escrito, plural, presente, Perfekt e tradução. A cobertura de palavras conhecidas aparece no topo.
- **Lacunas**: conjugação com correção explicada.
- **Revisão**: cartão com frase de contexto, notas 1 a 4 pelo teclado; os intervalos virão do FSRS.

## Rodada 2: engajamento que reforça aprendizagem

Pedido do Paulo: deixar mais visual e interativo, com gatilhos usados em outros apps. Regra adotada: cada gatilho precisa empurrar para prática real, nunca recompensar só abrir ou ler (`LEARNING_DESIGN.md`).

| Gatilho (de onde vem) | Como aparece | Por que ajuda a aprender |
|---|---|---|
| Meta que se fecha (anéis de atividade) | Anel da meta do dia em minutos de **prática** | Gradiente de meta: perto do fim, a pessoa termina; conta só prática |
| Hábito visível (streak), sem punição | Semana de estudo: 5 de 7 dias | Constância sem o medo de perder a sequência |
| Desbloqueio (jogos) | "Domine Lançamento oblíquo para abrir Movimento circular" | Pré-requisitos visíveis; avançar exige domínio |
| Destaque do lugar atual | Estação atual do trilho pulsa 3 vezes ao abrir | Mostra onde continuar (só com movimento permitido) |
| Aposta antes de ver (prever) | Simulação só lança depois de marcar a previsão; valores aparecem depois | Prever → observar → explicar; o erro de previsão vira feedback |
| Subir de nível | Selo do conceito muda de "exposto" para "em prática" ao acertar | Progresso ligado a desempenho, não a leitura |
| Feedback instantâneo | Jogo der/die/das com toque ou arraste, som e tremida no erro | Recuperação com correção imediata; erro volta para o fim da pilha |
| Barra de sessão | Progresso da revisão e resumo final | Fim claro da sessão; mostra quantos lembrou de primeira |
| Confiança × resultado | Mensagem de calibração depois de conferir | Ensina a perceber o que sabe de verdade |

Pronúncia: botão "Ouvir" usa a voz do próprio navegador (`speechSynthesis`, `de-DE`), sem serviço externo; some se o navegador não tiver.

## Navegação

- Desktop (> 760 px): trilho lateral fixo com Painel, Física, Alemão, Revisões (Fase 6) e Biblioteca (Fase 5).
- Celular (≤ 760 px): barra inferior com 5 itens de 52 px de altura, respeitando a área segura do aparelho.
- Entre 761 e 1100 px: sumário da lição e painel de palavras passam para cima/baixo do conteúdo.

## Acessibilidade (critérios do projeto)

- WCAG 2.1 AA: contraste ≥ 4,5:1 em texto; alvos de toque ≥ 44 px.
- Link "Pular para o conteúdo", landmarks, `aria-current` na navegação, foco visível de 3 px.
- Cor nunca é o único sinal (estados de domínio por forma; acerto/erro por ícone e texto; gênero com artigo escrito).
- Feedback em regiões `aria-live`; texto alemão marcado com `lang="de"`.
- Atalhos: Espaço mostra a resposta, 1 a 4 avaliam o cartão.
- `prefers-reduced-motion` respeitado (animações só quando permitido).

## Validação feita em 2026-12-01

Script: Playwright (Chromium) + axe-core 4.10.3, regras WCAG 2.0/2.1 A e AA + boas práticas. Telas: Painel, Física, Alemão. Larguras: 360, 768 e 1440 px. Temas: claro e escuro.

| Verificação | Resultado |
|---|---|
| Violações axe | **0** nas 18 combinações (depois de corrigir 3 achados: regiões roláveis sem foco, `aside` aninhado, telas ocultas recebendo foco) |
| Rolagem horizontal da página | 0 px nas 18 combinações |
| Fórmulas renderizadas (MathML) | sim nas 18 |
| Erros de JavaScript | nenhum |
| Teclado | ordem de Tab: pular → navegação → tema → conteúdo; foco visível (3 px) em todos os elementos testados; Espaço revelou o cartão e a tecla 3 avançou para o cartão 2 |

**Reexecução após a revisão do PR #1 (mesmo dia):** corrigidos navegação por trechos (sumário e "pular para o conteúdo" não voltam mais ao Painel), seções 1b e 5 que faltavam, `aria-current` do sumário, confiança obrigatória antes de conferir (P10), fila de cartões real (palavras em "Aprendendo" viram cartões; "De novo" volta para o fim), toda palavra do leitor selecionável, alvos de toque de 44 px (controles da simulação, confiança, sumário), tema sincronizado entre abas e KaTeX com `defer`. O script agora termina com erro em qualquer falha. Resultado: 0 falhas nas 18 combinações.

**Limites desta validação:** contraste verificado por ferramenta automática, não por inspeção manual de todos os estados (hover, selecionado); sem teste com leitor de tela real (NVDA/VoiceOver); a simulação no celular tem rótulos pequenos (12 px no canvas reduzido); fontes do Google e KaTeX vieram de rede, e na validação o KaTeX foi servido localmente com a mesma versão (0.16.11).

## Decisões que pedem aprovação

1. Direção visual (caderno de laboratório, neutros frios, azul e roxo).
2. Par tipográfico Bricolage Grotesque + Source Serif 4.
3. Trilho de conceitos com estados por forma como elemento central do Painel.
4. Cores de gênero no alemão (der azul, die vermelho, das verde) sempre com o artigo escrito. É uma convenção comum em material didático; dá para desligar.
5. Navegação inferior com 5 itens no celular.
