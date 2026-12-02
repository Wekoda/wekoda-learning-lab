# Desenho de aprendizagem

> Status: **proposto** (Fase 2). Este é o documento mais importante do projeto: o app existe para executar este desenho. Toda decisão de produto, conteúdo ou código deve poder ser justificada por uma seção daqui.

## 1. A tese em uma frase

O Wekoda Learning Lab ensina por **ciclos curtos de explicação → prática de recuperação → feedback → revisão espaçada**, sobre um **grafo de conceitos com pré-requisitos**, e só considera algo aprendido quando há **evidência de desempenho repetida ao longo do tempo**, nunca por ter lido ou assistido.

## 2. Princípios pedagógicos

Cada princípio tem uma consequência concreta no app. As referências estão listadas em `docs/SOURCES.md` (seção "Pesquisa em aprendizagem") e precisam ser conferidas antes de serem citadas em conteúdo publicado.

| # | Princípio | O que diz | Consequência no app |
|---|---|---|---|
| P1 | Domínio antes de avançar (mastery learning) | Avançar com lacunas acumula dificuldade | Uma lição só "destrava" a seguinte quando os conceitos-pré-requisito atingem o limiar de domínio (§5) |
| P2 | Prática de recuperação (testing effect) | Tentar lembrar fortalece mais do que reler | Toda seção teórica termina com 1 a 3 perguntas curtas antes de continuar |
| P3 | Repetição espaçada | Revisões em intervalos crescentes retêm mais | Cada conceito e cada palavra vira cartões agendados por FSRS |
| P4 | Intercalação (interleaving) | Misturar tipos de problema melhora a escolha de método | Sessões de revisão misturam conceitos e, depois do nível básico, misturam lições |
| P5 | Exemplos resolvidos com retirada gradual (worked examples → fading) | Iniciantes aprendem melhor vendo a solução antes de resolver | Física: exemplo completo → exemplo com passos faltando → problema aberto |
| P6 | Carga cognitiva controlada | Memória de trabalho é limitada | Um conceito novo por seção; equações sempre com tabela de variáveis; sem decoração competindo com o conteúdo |
| P7 | Codificação dupla | Palavra + imagem/simulação reforçam um ao outro | Simulações e diagramas ao lado da equação; em alemão, áudio + texto |
| P8 | Feedback imediato e explicativo | Saber *por que* errou corrige o modelo mental | Cada alternativa errada tem explicação própria ligada a um equívoco comum |
| P9 | Input compreensível (alemão) | Aquisição cresce com input um pouco acima do nível atual | Textos e áudios classificados por nível CEFR; ≥ 90–95% de palavras conhecidas por texto como meta |
| P10 | Metacognição | Estimar o próprio domínio é falho | O app mostra domínio medido ao lado da confiança declarada e aponta divergências |

## 3. A unidade de aprendizagem

```
Disciplina (Física | Alemão)
└── Trilha (ex.: Mecânica clássica | Alemão A1)
    └── Módulo (ex.: Cinemática | Begrüßung und Vorstellung)
        └── Lição (20–40 min)
            └── Seção (5–10 min, UM conceito novo)
                ├── Explicação (texto + equação/exemplo/áudio)
                ├── Verificação rápida (recuperação, 1–3 itens)
                └── Conceitos tocados → geram cartões
```

O **conceito** é a unidade de medida de domínio. Lições, seções, exercícios e cartões apontam para conceitos. Isso permite dizer "você domina MRUV mas não vetores" em vez de "você concluiu 3 lições".

### Estrutura fixa de uma lição

1. **Por que isto importa** (1 parágrafo, pergunta motivadora).
2. **Objetivos** em verbos observáveis ("calcular", "distinguir", "conjugar"), no máximo 4.
3. **Pré-requisitos** (links para conceitos; o app avisa se algum está abaixo do limiar).
4. **Ativação**: 2 a 3 perguntas de revisão dos pré-requisitos (recuperação, P2).
5. **Seções** (P6), cada uma com explicação → verificação rápida.
6. **Exemplos resolvidos com retirada gradual** (P5, Física) / **Texto ou diálogo com áudio** (P9, Alemão).
7. **Prática** progressiva: reconhecimento → aplicação guiada → aplicação aberta → transferência.
8. **Avaliação da lição**: itens novos, não vistos na prática, cobrindo todos os objetivos.
9. **Fontes** verificáveis e **próximo passo**.

## 4. Progressões por disciplina

### Física

Sequência da trilha (do plano aprovado): fundamentos matemáticos → cinemática → dinâmica → trabalho e energia → momento linear → gravitação → termodinâmica → ondulatória → óptica → eletromagnetismo → relatividade → introdução à mecânica quântica.

Regras específicas:

- **Matemática sob demanda.** Fundamentos matemáticos não são um bloco a vencer antes de tudo: cada conceito de física declara os conceitos matemáticos de que depende (ex.: "vetores 2D" antes de "lançamento oblíquo"), e o grafo garante a ordem.
- **Três representações** para cada lei: verbal, simbólica (KaTeX) e visual/simulação (P7). A avaliação pede tradução entre elas.
- **Equações são objetos testáveis**: variáveis com unidade SI e dimensão, hipóteses explícitas, pelo menos um caso numérico de teste. O physics-agent verifica a dimensão automaticamente (ver `docs/VALIDATION.md`).
- **Equívocos conhecidos** (ex.: "força é necessária para manter movimento") viram distratores de múltipla escolha com explicação (P8).
- **Problemas** progridem em 4 níveis: substituição direta → dois passos → modelagem (escolher a lei) → transferência (contexto novo).

### Alemão

Referência: CEFR (Quadro Europeu Comum), níveis A1 → A2 → B1 → B2. C1/C2 e alemão profissional ficam para depois do MVP.

- **Descritores "consigo…" (can-do)** do CEFR viram os objetivos das lições. Ex. A1: "consigo me apresentar e perguntar o nome de alguém".
- **Quatro habilidades** em cada módulo: compreensão oral, leitura, produção escrita, produção oral (esta última por gravação e autoavaliação no MVP; sem reconhecimento de voz).
- **Vocabulário sempre em contexto**: cada palavra entra com frase exemplo da fonte; substantivos SEMPRE com artigo e plural (*der Tisch, -e*); verbos com conjugação e particularidades (separável, irregular, auxiliar do Perfekt).
- **Gramática em espiral**: casos (Nominativ → Akkusativ → Dativ → Genitiv) aparecem primeiro como padrões em frases, depois como regra explícita, depois em produção.
- **Leitor com estados de palavra** (inspirado em Lute/LingQ, sem copiar código): nova / aprendendo / conhecida. Marcar "aprendendo" cria cartão. Isso mede cobertura de vocabulário por texto (P9).
- **Alemão de dados e tecnologia** (pós-MVP): trilha paralela a partir de B1 com vocabulário de análise de dados, reuniões e documentação.

## 5. Medição de domínio

Exposição ≠ domínio. O app registra os dois separadamente.

| Sinal | Conta como | Peso |
|---|---|---|
| Abriu a lição / assistiu o vídeo | Exposição | 0 no domínio |
| Acertou verificação rápida logo após explicar | Evidência fraca (memória de curto prazo) | Baixo |
| Acertou exercício de prática | Evidência média | Médio |
| Acertou item de avaliação não visto | Evidência forte | Alto |
| Revisão FSRS bem-sucedida após ≥ 1 dia | Evidência de retenção | Alto |
| Errou / lapso em revisão | Evidência contrária | Reduz |

**Três dimensões** (ADR-0017 §3), mostradas ao lado do estado: **memorização** (cartões e itens de recuperação: gênero e artigo de substantivo isolado, plural, formas irregulares, fórmula ou definição decorada; inclui o jogo der/die/das), **compreensão** (identificar ou explicar uma regra, interpretar o contexto para escolher a forma) e **aplicação** (usar a regra numa situação inédita, itens de transferência). O que define a dimensão é a operação cognitiva que o item exige, não o formato: uma múltipla escolha pode ser memorização ou compreensão. Recuperação lexical nunca conta como compreensão ou aplicação. Os limiares de "sólido" também são hipóteses iniciais.

**Estados de um conceito**: `não visto` → `exposto` → `em prática` → `dominado` (avaliação ≥ 80% **e** ≥ 2 revisões espaçadas bem-sucedidas, a primeira com ≥ 1 dia de intervalo) → `retido` (revisão bem-sucedida com intervalo ≥ 21 dias). Lapsos rebaixam o estado.

Os limiares (80%, 1 dia, 21 dias) são **hipóteses iniciais** registradas em `docs/DECISIONS.md` e serão ajustados com os dados reais de uso. A fórmula exata fica em `src/learning/mastery.ts` (Fase 6) com testes.

## 6. O ciclo diário

1. **Revisões devidas primeiro** (FSRS), limitadas a uma meta diária para não virar dívida impagável.
2. **Continuar a lição atual** (ou a próxima destravada).
3. **Prática intercalada** curta (P4) dos conceitos mais fracos.
4. **Registro**: tempo, acertos, confiança declarada.

O Dashboard mostra **domínio por conceito e retenção**, não "streaks". Metas são de tempo e de conceitos dominados por semana, definidas pelo usuário.

## 7. Como o conteúdo é produzido (resumo)

Conteúdo é escrito a partir de fontes verificadas, nunca "de memória" do modelo: fonte → evidência (banco de conhecimento) → lição estruturada neste formato → validação independente → publicação. Detalhes em `docs/INGESTION.md` e `docs/CONTENT_POLICY.md`.

## 8. Critérios para avaliar se o desenho funciona

- Após 4 semanas de uso, a taxa de retenção nas revisões FSRS fica perto da retenção-alvo configurada (padrão 90%).
- Itens de avaliação não vistos têm taxa de acerto ≥ 70% nos conceitos marcados como dominados.
- O usuário consegue explicar, com as próprias palavras, os objetivos de cada lição concluída (autoavaliação registrada).

Se esses números não forem atingidos, o problema é tratado como bug de desenho, não do aluno.
