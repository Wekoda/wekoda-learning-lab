/**
 * Schemas do conteúdo publicado em content/ (ver docs/DATA_MODEL.md).
 * Todo arquivo em content/ deve passar por estes schemas antes de entrar no app.
 */
import { z } from "zod";

export const Id = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "id em kebab-case: letras minúsculas, números e hífens");

export const Discipline = z.enum(["physics", "german"]);
export const Cefr = z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]);
/** Estado de validação de uma fonte. */
export const ValidationStatus = z.enum(["draft", "in_review", "validated", "deprecated"]);
/**
 * Ciclo de vida de uma lição (docs/DATA_MODEL.md, "Ciclo de vida das lições").
 * Só `published` entra no fluxo de aprendizagem (progresso, domínio, cartões, recomendações).
 * `validated` e `published` exigem fontes `validated` (com direitos conferidos); ver load.ts.
 */
export const LessonStatus = z.enum(["draft", "in_review", "validated", "published", "archived"]);
export type LessonStatus = z.infer<typeof LessonStatus>;
export const UsageMode = z.enum(["embed", "quote", "link-only"]);

/**
 * platform "user" (texto do próprio Paulo) dispensa direitos e `ingest` na ingestão: o id precisa deixar isso
 * explícito, para uma ficha de terceiro não ganhar a exceção só trocando a plataforma. Mesma regra do Python
 * (tools/ingest/wekoda_ingest/model.py, USER_ID_PREFIXES).
 */
export const USER_SOURCE_ID_PREFIXES = ["paulo-", "user-"] as const;

/**
 * Perfis de transcrição (decisão do Paulo em 2026-12-02; ADR-0018). Mesma lista de
 * tools/ingest/wekoda_ingest/asr_profiles.py (um teste Python confere): dev e en-validado = small;
 * en, de e multilingue = large-v3; todos CPU int8. multilingue não força idioma.
 */
export const AsrProfileId = z.enum(["dev", "en-validado", "en", "de", "multilingue"]);
/** Idioma pedido à transcrição: "mixed" = bilíngue, sem idioma forçado. */
export const AsrLanguage = z.enum(["de", "en", "pt", "mixed"]);
const ASR_FIXED_LANGUAGE: Partial<Record<z.infer<typeof AsrProfileId>, z.infer<typeof AsrLanguage>>> = {
  "en-validado": "en", en: "en", de: "de", multilingue: "mixed",
};

/** Ficha pública de uma fonte (o texto integral fica só no knowledge.db). */
export const Source = z.object({
  id: Id,
  url: z.url({ protocol: /^https$/ }), // só https: nada de javascript:, data: ou file:
  title: z.string().min(1),
  author: z.string().optional(),
  platform: z.enum(["youtube", "podcast", "book", "article", "course", "document", "user", "other"]),
  language: z.string().min(2),
  discipline: z.enum(["physics", "german", "general"]),
  level: z.string().optional(),
  license: z.string().min(1),
  usageMode: UsageMode,
  reliability: z.enum(["academic", "institutional", "creator", "unknown"]),
  /** Data em que licença e termos foram conferidos na fonte. Obrigatória para usar em conteúdo `validated`. */
  rightsCheckedAt: z.iso.date().nullable(),
  validation: ValidationStatus,
  /**
   * Se o texto/áudio da fonte pode ser gravado no knowledge.db para curadoria local (tools/ingest).
   * Independe de `usageMode` (o que o conteúdo publicado faz). Ausente = "forbidden" (padrão seguro).
   * Ex.: Coffee Break German é link-only no conteúdo, mas "allowed" (áudio do feed oficial transcrito localmente);
   * OpenStax é "forbidden". Ver docs/INGESTION.md.
   */
  ingest: z.enum(["allowed", "forbidden"]).optional(),
  /** Transcrição publicada no feed (podcast:transcript): "official" = do autor/humana; ausente = origem não verificada (ASR). */
  feedTranscript: z.enum(["official", "unverified"]).optional(),
  /**
   * Transcrição local (tools/ingest): perfil e idioma desta fonte. Ausente = escolha pelo idioma
   * (de → de; en → en, isto é, large-v3). `en-validado` (small) exige `qualityCheckedAt`: a data em que a
   * qualidade do small foi conferida NESTA fonte. Ver docs/INGESTION.md ("Perfis de transcrição").
   */
  asr: z.strictObject({
    profile: AsrProfileId.optional(),
    language: AsrLanguage.optional(),
    qualityCheckedAt: z.iso.date().optional(),
  }).refine((a) => a.profile !== "en-validado" || a.qualityCheckedAt !== undefined, {
    message: "asr.profile en-validado exige asr.qualityCheckedAt",
  }).refine((a) => !a.profile || !a.language || !ASR_FIXED_LANGUAGE[a.profile] || ASR_FIXED_LANGUAGE[a.profile] === a.language, {
    message: "asr.profile não combina com asr.language",
  }).optional(),
}).refine((s) => s.validation !== "validated" || s.rightsCheckedAt !== null, {
  message: "fonte validated precisa de rightsCheckedAt",
}).refine((s) => s.ingest !== "allowed" || s.rightsCheckedAt !== null, {
  message: "ingest allowed precisa de rightsCheckedAt",
}).refine((s) => s.platform !== "user" || USER_SOURCE_ID_PREFIXES.some((p) => s.id.startsWith(p)), {
  message: `fonte com platform "user" precisa de id começando com ${USER_SOURCE_ID_PREFIXES.join(" ou ")}`,
  path: ["id"],
});
export type Source = z.infer<typeof Source>;

/** Referência a um trecho de fonte: tempo (vídeo/áudio) ou página (documento). */
export const SourceRef = z
  .object({
    sourceId: Id,
    startS: z.number().nonnegative().optional(),
    endS: z.number().nonnegative().optional(),
    page: z.number().int().positive().optional(),
    /** Localizador textual quando não há página nem tempo (ex.: "Seção 4.3"). */
    locator: z.string().min(1).optional(),
    summary: z.string().min(1),
    quote: z.string().max(300).optional(),
  })
  .refine((r) => r.startS !== undefined || r.page !== undefined || r.locator !== undefined, {
    message: "SourceRef precisa de startS (tempo), page (página) ou locator",
  })
  .refine((r) => r.startS === undefined || r.endS === undefined || r.endS >= r.startS, {
    message: "endS deve ser >= startS",
  });

/** Conceito: a unidade de medida de domínio (docs/LEARNING_DESIGN.md §3). */
export const Concept = z.object({
  id: Id,
  discipline: Discipline,
  name: z.string().min(1),
  description: z.string().min(1),
  prerequisites: z.array(Id).default([]),
  /** Onde o conceito é tratado nas fontes (ex.: "Lesson 1.6 Derivatives", "Seção 3.4"). sourceId conferido em load.ts. */
  refs: z.array(z.object({ sourceId: Id, locator: z.string().min(1) })).optional(),
});
export type Concept = z.infer<typeof Concept>;

/** Dimensão SI como expoentes de M, L, T, I, Θ, N, J. */
export const Dimension = z.object({
  M: z.number().default(0),
  L: z.number().default(0),
  T: z.number().default(0),
  I: z.number().default(0),
  Th: z.number().default(0),
  N: z.number().default(0),
  J: z.number().default(0),
});
export type Dimension = z.infer<typeof Dimension>;

export const Variable = z.object({
  symbol: z.string().min(1),
  name: z.string().min(1),
  unit: z.string().min(1), // unidade SI, ex.: "m/s"
  dimension: Dimension,
});

/** Equação testável: dimensão e caso numérico verificados por testes. */
export const Equation = z.object({
  id: Id,
  latex: z.string().min(1),
  /** Expressão do lado esquerdo e direito em termos dos símbolos (para teste numérico). */
  lhs: z.string().min(1),
  rhs: z.string().min(1),
  variables: z.array(Variable).min(1),
  assumptions: z.array(z.string().min(1)).min(1),
  testCases: z
    .array(z.object({ inputs: z.record(z.string(), z.number()), expected: z.number(), tolerance: z.number().positive() }))
    .min(1),
});
export type Equation = z.infer<typeof Equation>;

const ChoiceOption = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  correct: z.boolean(),
  /** Explicação específica desta alternativa (P8: feedback explicativo). */
  feedback: z.string().min(1),
  misconception: z.string().optional(),
});

export const ExerciseLevel = z.enum(["recognition", "guided", "open", "transfer"]);

/**
 * Dimensão de aprendizagem que o item mede, pela OPERAÇÃO COGNITIVA exigida, não pelo formato (decisão do Paulo,
 * 2026-12-02; ADR-0017 §3). Opcional: sem o campo vale a regra pelo nível (transfer → application;
 * recognition/guided/open → comprehension), para o conteúdo antigo continuar igual.
 * - memorization: recuperação lexical ou de fato isolado (artigo/gênero de substantivo solto, plural, forma
 *   irregular, tradução de palavra, fórmula ou definição decorada);
 * - comprehension: identificar ou explicar uma regra, interpretar o contexto para escolher a forma;
 * - application: usar a regra numa situação inédita. Só com level "transfer" (e todo transfer é application):
 *   a regra de domínio da ADR-0017 §4 e a dimensão "aplicação" usam o mesmo conjunto de itens.
 * Variantes herdam a dimensão do item base e não podem mudá-la (conferido no Exercise abaixo).
 */
export const EvidenceDimension = z.enum(["memorization", "comprehension", "application"]);
export type EvidenceDimension = z.infer<typeof EvidenceDimension>;

/** Dimensão efetiva de um exercício: `evidence` explícito ou a regra pelo nível. */
export function exerciseDimension(e: { level: z.infer<typeof ExerciseLevel>; evidence?: EvidenceDimension }): EvidenceDimension {
  return e.evidence ?? (e.level === "transfer" ? "application" : "comprehension");
}

/** Combinações incoerentes de nível e dimensão (vazio = coerente). */
function evidenceIssues(e: { id: string; level: z.infer<typeof ExerciseLevel>; evidence?: EvidenceDimension }): string[] {
  if (e.evidence === "application" && e.level !== "transfer") return [`${e.id}: evidence "application" exige level "transfer" (é ${e.level})`];
  if (e.level === "transfer" && e.evidence !== undefined && e.evidence !== "application") {
    return [`${e.id}: item transfer (contexto novo) não pode ser marcado como ${e.evidence}; use "application" ou mude o nível`];
  }
  return [];
}

const MultipleChoiceBody = z.object({
  type: z.literal("multiple_choice"),
  id: Id,
  conceptIds: z.array(Id).min(1),
  level: ExerciseLevel,
  evidence: EvidenceDimension.optional(),
  prompt: z.string().min(1),
  options: z
    .array(ChoiceOption)
    .min(2)
    .refine((o) => o.filter((x) => x.correct).length === 1, { message: "exatamente uma alternativa correta" }),
});
const NumericBody = z.object({
  type: z.literal("numeric"),
  id: Id,
  conceptIds: z.array(Id).min(1),
  level: ExerciseLevel,
  evidence: EvidenceDimension.optional(),
  prompt: z.string().min(1),
  answer: z.number(),
  unit: z.string().min(1),
  relativeTolerance: z.number().positive().max(0.1),
  solution: z.string().min(1),
});
const ClozeBody = z.object({
  type: z.literal("cloze"),
  id: Id,
  conceptIds: z.array(Id).min(1),
  level: ExerciseLevel,
  evidence: EvidenceDimension.optional(),
  /** Texto com lacunas marcadas como {{1}}, {{2}}... */
  text: z.string().regex(/\{\{\d+\}\}/, "precisa ter ao menos uma lacuna {{n}}"),
  answers: z.record(z.string(), z.array(z.string().min(1)).min(1)),
  explanation: z.string().min(1),
  /**
   * Respostas "quase certas" por lacuna: contam como erro, mas recebem um feedback próprio (ex.: "du" em vez de "dir").
   * Decisão de 2026-12-02: o motor não tem meio acerto; o erro próximo vira feedback específico.
   */
  nearMiss: z.record(z.string(), z.array(z.object({ answers: z.array(z.string().min(1)).min(1), feedback: z.string().min(1) })).min(1)).optional(),
});

/**
 * Versão alternativa de um exercício, para reavaliação (o mesmo item com outros dados/enunciado/alternativas).
 * Tem o próprio id (kebab-case, único no catálogo) e as mesmas regras de resposta do item base; o tipo, o nível e
 * os conceitos precisam ser os mesmos do item base (conferido no Exercise abaixo). `evidence` é herdado do item
 * base; se a variante o declarar, precisa dar a mesma dimensão (a dimensão é do item, não da versão).
 */
export const ExerciseVariant = z.discriminatedUnion("type", [MultipleChoiceBody, NumericBody, ClozeBody]);
export type ExerciseVariant = z.infer<typeof ExerciseVariant>;

const Variants = z.array(ExerciseVariant).min(1).optional();

/** Lacunas do texto ({{n}}) e chaves de `answers` precisam coincidir. */
function clozeIssues(e: ExerciseVariant): string[] {
  if (e.type !== "cloze") return [];
  const inText = [...new Set([...e.text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]))].sort();
  const keys = Object.keys(e.answers).sort();
  const issues = inText.join() === keys.join() ? [] : [`${e.id}: lacunas do texto (${inText.join(", ")}) diferentes das respostas (${keys.join(", ")})`];
  for (const [k, list] of Object.entries(e.nearMiss ?? {})) {
    if (!(k in e.answers)) issues.push(`${e.id}: nearMiss da lacuna ${k}, que não existe`);
    const ok = new Set((e.answers[k] ?? []).map((x) => x.trim().toLocaleLowerCase("de-DE")));
    for (const n of list) for (const x of n.answers)
      if (ok.has(x.trim().toLocaleLowerCase("de-DE"))) issues.push(`${e.id}: nearMiss repete uma resposta aceita (${x})`);
  }
  return issues;
}

export const Exercise = z
  .discriminatedUnion("type", [
    MultipleChoiceBody.extend({ variants: Variants }),
    NumericBody.extend({ variants: Variants }),
    ClozeBody.extend({ variants: Variants }),
  ])
  .superRefine((ex, ctx) => {
    for (const m of clozeIssues(ex)) ctx.addIssue({ code: "custom", message: m });
    for (const m of evidenceIssues(ex)) ctx.addIssue({ code: "custom", path: ["evidence"], message: m });
    const dimension = exerciseDimension(ex);
    const seen = new Set([ex.id]);
    const concepts = [...ex.conceptIds].sort().join();
    for (const [i, v] of (ex.variants ?? []).entries()) {
      const at = { path: ["variants", i] };
      if (seen.has(v.id)) ctx.addIssue({ code: "custom", ...at, message: `variante ${v.id} repete um id do item ${ex.id}` });
      seen.add(v.id);
      if (v.type !== ex.type) ctx.addIssue({ code: "custom", ...at, message: `variante ${v.id}: tipo ${v.type} diferente do item base (${ex.type})` });
      if (v.level !== ex.level) ctx.addIssue({ code: "custom", ...at, message: `variante ${v.id}: nível ${v.level} diferente do item base (${ex.level})` });
      if ([...v.conceptIds].sort().join() !== concepts) ctx.addIssue({ code: "custom", ...at, message: `variante ${v.id}: conceitos diferentes do item base` });
      for (const m of clozeIssues(v)) ctx.addIssue({ code: "custom", ...at, message: m });
      if (v.evidence !== undefined && v.evidence !== dimension) {
        ctx.addIssue({ code: "custom", ...at, message: `variante ${v.id}: evidence ${v.evidence} diferente da dimensão do item base (${dimension})` });
      }
    }
  });
export type Exercise = z.infer<typeof Exercise>;

export const Card = z.object({
  id: Id,
  conceptIds: z.array(Id).min(1),
  front: z.string().min(1),
  back: z.string().min(1),
  context: z.string().min(1), // frase ou situação; cartões sem contexto não são aceitos
  sourceRef: SourceRef.optional(),
});
export type Card = z.infer<typeof Card>;

/** Vocabulário alemão: substantivo sempre com gênero e plural. */
export const Vocab = z.discriminatedUnion("pos", [
  z.object({
    pos: z.literal("noun"),
    lemma: z.string().min(1),
    gender: z.enum(["der", "die", "das"]),
    plural: z.string().min(1).nullable(), // null = sem plural (ex.: incontáveis)
    level: Cefr,
    translation: z.string().min(1),
    example: z.string().min(1),
    sourceRef: SourceRef.optional(),
  }),
  z.object({
    pos: z.literal("verb"),
    lemma: z.string().min(1),
    separable: z.boolean(),
    irregular: z.boolean(),
    perfektAux: z.enum(["haben", "sein"]),
    partizip2: z.string().min(1),
    level: Cefr,
    translation: z.string().min(1),
    example: z.string().min(1),
    sourceRef: SourceRef.optional(),
  }),
  z.object({
    pos: z.enum(["adjective", "adverb", "preposition", "pronoun", "conjunction", "phrase", "other"]),
    lemma: z.string().min(1),
    level: Cefr,
    translation: z.string().min(1),
    example: z.string().min(1),
    sourceRef: SourceRef.optional(),
  }),
]);
export type Vocab = z.infer<typeof Vocab>;

export const Section = z.object({
  id: Id,
  title: z.string().min(1),
  /** UM conceito novo por seção (P6). */
  newConceptId: Id,
  body: z.string().min(1), // Markdown; equações via referência a Equation.id
  equationIds: z.array(Id).default([]),
  quickCheck: z.array(Exercise).min(1).max(3),
});

export const Lesson = z
  .object({
    id: Id,
    discipline: Discipline,
    trackId: Id,
    moduleId: Id,
    order: z.number().int().positive(),
    title: z.string().min(1),
    version: z.number().int().positive(),
    status: LessonStatus,
    level: z.union([Cefr, z.enum(["intro", "intermediate", "advanced"])]),
    estimatedMinutes: z.number().int().min(5).max(60),
    whyItMatters: z.string().min(1),
    objectives: z.array(z.string().min(1)).min(1).max(4),
    prerequisiteConceptIds: z.array(Id).default([]),
    activation: z.array(Exercise).max(3).default([]),
    sections: z.array(Section).min(1),
    equations: z.array(Equation).default([]),
    practice: z.array(Exercise).min(1),
    assessment: z.array(Exercise).min(1),
    cards: z.array(Card).default([]),
    vocab: z.array(Vocab).default([]),
    sourceRefs: z.array(SourceRef).min(1),
    simulationId: Id.optional(),
  })
  .superRefine((lesson, ctx) => {
    const eqIds = new Set(lesson.equations.map((e) => e.id));
    for (const s of lesson.sections) {
      for (const id of s.equationIds) {
        if (!eqIds.has(id)) ctx.addIssue({ code: "custom", message: `seção ${s.id} usa equação inexistente ${id}` });
      }
    }
    const practiceIds = new Set(lesson.practice.map((e) => e.id));
    for (const a of lesson.assessment) {
      if (practiceIds.has(a.id)) {
        ctx.addIssue({ code: "custom", message: `item de avaliação ${a.id} repete item de prática (deve ser novo)` });
      }
    }
    if (lesson.discipline === "physics" && lesson.equations.length === 0 && lesson.sections.some((s) => s.equationIds.length)) {
      ctx.addIssue({ code: "custom", message: "lição de física referencia equações sem defini-las" });
    }
  });
export type Lesson = z.infer<typeof Lesson>;

/** Trilha: conceitos em ordem de pré-requisito (o "trilho de conceitos" do Painel). */
export const Track = z
  .object({
    id: Id,
    discipline: Discipline,
    title: z.string().min(1),
    concepts: z.array(Concept).min(1),
  })
  .superRefine((t, ctx) => {
    const seen = new Set<string>();
    for (const c of t.concepts) {
      for (const p of c.prerequisites) {
        if (!seen.has(p)) ctx.addIssue({ code: "custom", message: `conceito ${c.id}: pré-requisito ${p} precisa vir antes na trilha` });
      }
      if (seen.has(c.id)) ctx.addIssue({ code: "custom", message: `conceito repetido: ${c.id}` });
      seen.add(c.id);
    }
  });
export type Track = z.infer<typeof Track>;
