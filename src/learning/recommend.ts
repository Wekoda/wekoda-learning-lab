/**
 * Recomendações de estudo a partir de resultados reais (LEARNING_DESIGN §6).
 * Função pura: recebe a evidência já calculada e devolve a lista ordenada.
 * Cada recomendação traz o motivo com os números que a justificam; nada é inventado nem baseado em "ver".
 */
import type { Exercise, Lesson } from "../content/schemas";
import type { Mastery, MasteryState } from "./mastery";
import { THRESHOLDS } from "./mastery";
import { DIMENSION_LABEL, dimensionOf, dimensionSentence, weakestDimension, type ConceptDimensions, type Dimension } from "./dimensions";
import { articleGameNouns } from "../content/load";
import { ARTICLE_CONCEPT, articleExerciseId, isArticleExerciseId } from "../content/lifecycle";

export type ConceptEvidenceStat = {
  attempts: number; correct: number;
  recentAttempts: number; recentErrors: number; overconfidentErrors: number;
  reviews: number; lapses: number; recentLapses: number;
  lastAt: string | null;
};

export type Recommendation = {
  id: string;
  kind: "review" | "reinforce" | "finish" | "next" | "interleave" | "wait" | "balance" | "calibrate";
  title: string;
  reason: string;
  href?: string;
  cta?: string;
  discipline?: "physics" | "german";
};

export type RecommendInput = {
  queue: { dueTotal: number; cap: number; doneToday: number };
  lessons: Lesson[];
  statuses: Record<string, string>;
  states: Record<string, MasteryState>;
  details: Record<string, Mastery>;
  stats: Map<string, ConceptEvidenceStat>;
  conceptName: (id: string) => string;
  assessment: Record<string, { answered: number; total: number }>;
  gate: (l: Lesson) => { locked: boolean; blocking: string[] };
  minutes7: { physics: number; german: number };
  hasInterleaving: boolean;
  /** Memorização, compreensão e aplicação por conceito (src/learning/dimensions.ts). */
  dimensions?: Record<string, ConceptDimensions>;
  /** Exercícios (id do item base) com pelo menos uma tentativa: para não falar em "refazer" o que nunca foi feito. */
  answered?: ReadonlySet<string>;
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const isMastered = (s?: MasteryState) => s === "mastered" || s === "retained";
const LAB = { physics: "Física", german: "Alemão" } as const;

/** Onde o conceito é ensinado: lição + seção. */
export function whereTaught(lessons: Lesson[], conceptId: string) {
  for (const l of lessons) {
    const s = l.sections.find((x) => x.newConceptId === conceptId);
    if (s) return { lesson: l, section: s };
  }
  return null;
}

/**
 * Onde estão os itens de uma dimensão de um conceito (pela dimensão do item: `evidence` ou o nível), nas lições
 * recebidas (publicadas): primeiro a prática, depois a verificação rápida de uma seção, depois (só memorização do
 * gênero dos substantivos) o jogo der/die/das, por último a avaliação. null = nenhum item; a recomendação fica sem
 * link em vez de mandar para uma parte da lição sem itens daquela dimensão.
 * `assessmentAnswered`: algum item desta dimensão na avaliação já foi respondido (só então faz sentido "refazer").
 */
export function dimensionTarget(lessons: Lesson[], conceptId: string, dim: Dimension, answered: ReadonlySet<string> = new Set()) {
  const fits = (e: Exercise) => e.conceptIds.includes(conceptId) && dimensionOf(e) === dim;
  const assessmentAnswered = lessons.some((l) => l.assessment.some((e) => fits(e) && answered.has(e.id)));
  const practice = lessons.find((l) => l.practice.some(fits));
  if (practice) return { where: "practice" as const, href: `/licao/${practice.id}#pratica`, cta: "Praticar na lição", assessmentAnswered };
  for (const l of lessons) {
    const s = l.sections.find((x) => x.quickCheck.some(fits));
    if (s) return { where: "quick_check" as const, href: `/licao/${l.id}#${s.id}`, cta: `Rever "${s.title}"`, assessmentAnswered };
  }
  const game = dim === "memorization" && conceptId === ARTICLE_CONCEPT ? lessons.find((l) => l.discipline === "german" && articleGameNouns(l).length > 0) : undefined;
  if (game) return { where: "game" as const, href: `/licao/${game.id}#jogo-artigos`, cta: "Jogar der, die, das", assessmentAnswered };
  const assessment = lessons.find((l) => l.assessment.some(fits));
  if (assessment) return { where: "assessment" as const, href: `/licao/${assessment.id}#avaliacao`, cta: "Ir para a avaliação", assessmentAnswered };
  return { where: null, href: undefined, cta: undefined, assessmentAnswered };
}

const REDO = " (cada item da avaliação pode ser refeito um dia depois da última resposta)";

/**
 * Para onde mandar quando a memorização de um conceito está fraca pelos ITENS, a partir dos itens errados (última
 * tentativa contável): se a maioria dos erros é de jogadas do der/die/das (`artigo-*`), para o jogo da lição
 * publicada que tem mais desses substantivos; se não, para o primeiro item errado da lição (prática, verificação
 * rápida ou avaliação). Empate: a lição (o item fica junto da explicação). Sem erro localizável:
 * dimensionTarget(…, "memorization").
 */
export function memorizationTarget(lessons: Lesson[], conceptId: string, missed: readonly string[], answered: ReadonlySet<string> = new Set()) {
  const game = missed.filter(isArticleExerciseId);
  const items = missed.filter((id) => !isArticleExerciseId(id));
  if (game.length > items.length) {
    const hits = (l: Lesson) => articleGameNouns(l).filter((n) => game.includes(articleExerciseId(n))).length;
    const best = lessons.filter((l) => l.discipline === "german" && hits(l) > 0).sort((a, b) => hits(b) - hits(a))[0];
    if (best) return { where: "game" as const, href: `/licao/${best.id}#jogo-artigos`, cta: "Jogar der, die, das", assessmentAnswered: false };
  }
  for (const id of items) {
    for (const l of lessons) {
      if (l.practice.some((e) => e.id === id)) return { where: "practice" as const, href: `/licao/${l.id}#pratica`, cta: "Praticar na lição", assessmentAnswered: false };
      const s = l.sections.find((x) => x.quickCheck.some((e) => e.id === id));
      if (s) return { where: "quick_check" as const, href: `/licao/${l.id}#${s.id}`, cta: `Rever "${s.title}"`, assessmentAnswered: false };
      if (l.assessment.some((e) => e.id === id)) return { where: "assessment" as const, href: `/licao/${l.id}#avaliacao`, cta: "Ir para a avaliação", assessmentAnswered: true };
    }
  }
  return dimensionTarget(lessons, conceptId, "memorization", answered);
}

/** O que fazer com uma dimensão fraca, sem falar em refazer a avaliação quando ela não foi feita. */
function dimensionAdvice(dim: Exclude<Dimension, "memorization">, t: ReturnType<typeof dimensionTarget>): string {
  if (dim === "application") {
    if (t.where === "practice" || t.where === "quick_check") return ` Pratique os itens em contexto novo da lição${t.assessmentAnswered ? ` antes de refazer a avaliação${REDO}` : ""}.`;
    if (t.where === "assessment" && t.assessmentAnswered) return ` Refaça o item de aplicação da avaliação${REDO}.`;
    return "";
  }
  if (t.where === "practice") return " Releia a explicação e refaça a prática.";
  if (t.where === "quick_check") return " Releia a explicação e refaça a verificação rápida.";
  if (t.where === "assessment" && t.assessmentAnswered) return ` Releia a explicação antes de refazer a avaliação${REDO}.`;
  return " Releia a explicação.";
}

export function recommend(i: RecommendInput): Recommendation[] {
  const out: Recommendation[] = [];
  const room = Math.max(0, i.queue.cap - i.queue.doneToday);

  // 1. Revisões vencidas primeiro, até a meta diária.
  if (i.queue.dueTotal > 0 && room > 0) {
    const today = Math.min(room, i.queue.dueTotal);
    const left = i.queue.dueTotal - today;
    out.push({
      id: "revisoes", kind: "review", href: "/revisoes", cta: "Revisar agora",
      title: `Fazer ${today} ${today === 1 ? "revisão" : "revisões"}`,
      reason: `${i.queue.dueTotal} ${i.queue.dueTotal === 1 ? "cartão venceu" : "cartões venceram"}. Revisar no dia certo é o que mantém a retenção perto da meta.` +
        (left > 0 ? ` ${left} ficam para amanhã para não passar do limite diário de ${i.queue.cap}.` : ""),
    });
  } else if (i.queue.dueTotal > 0) {
    out.push({ id: "revisoes-limite", kind: "wait", title: "Limite diário de revisões atingido", reason: `Você já fez ${i.queue.doneToday} hoje (limite ${i.queue.cap}). Os ${i.queue.dueTotal} restantes ficam para amanhã.` });
  }

  // 2. Conceitos com sinais de dificuldade nos últimos 14 dias.
  const weak = [...i.stats.entries()]
    .filter(([c, s]) => !isMastered(i.states[c]) || s.recentLapses > 0)
    .map(([c, s]) => {
      const errRate = s.recentAttempts ? s.recentErrors / s.recentAttempts : 0;
      const signal = s.recentLapses * 0.5 + (s.recentAttempts >= 3 ? errRate : 0) + s.overconfidentErrors * 0.2;
      return { c, s, errRate, signal };
    })
    .filter((w) => w.s.recentLapses > 0 || (w.s.recentAttempts >= 3 && w.errRate >= 0.4))
    .sort((a, b) => b.signal - a.signal)
    .slice(0, 2);
  for (const w of weak) {
    const where = whereTaught(i.lessons, w.c);
    const parts: string[] = [];
    if (w.s.recentAttempts >= 3 && w.s.recentErrors) parts.push(`${w.s.recentErrors} erros em ${w.s.recentAttempts} tentativas nos últimos 14 dias`);
    if (w.s.recentLapses) parts.push(`${w.s.recentLapses} ${w.s.recentLapses === 1 ? "revisão esquecida" : "revisões esquecidas"} ("De novo")`);
    const conf = w.s.overconfidentErrors ? ` ${w.s.overconfidentErrors} ${w.s.overconfidentErrors === 1 ? "erro veio" : "erros vieram"} com confiança alta: releia a explicação antes de praticar de novo.` : "";
    const dims = i.dimensions?.[w.c];
    const weakDim = dims && weakestDimension(dims);
    out.push({
      id: `reforcar-${w.c}`, kind: "reinforce", discipline: where?.lesson.discipline,
      title: `Reforçar: ${i.conceptName(w.c)}`,
      reason: `${parts.join(" e ")}.${conf}${dims && weakDim ? ` ${DIMENSION_LABEL[weakDim]} é o ponto fraco: ${dimensionSentence(dims, weakDim).replace(/^./, (c) => c.toLowerCase())}` : ""}`,
      href: where ? `/licao/${where.lesson.id}#${where.section.id}` : undefined,
      cta: where ? `Rever "${where.section.title}"` : undefined,
    });
  }

  // 2b. Dimensão fraca (memorização × compreensão × aplicação) em conceito ainda não dominado, com os números.
  // Só dimensão COM evidência (n > 0) e taxa abaixo do limiar (weakestDimension): falta de resposta não vira
  // "reforço" na frente da próxima lição. Fica no grupo "reforço" da ADR-0014 §3 (depois das revisões).
  if (i.dimensions) {
    const covered = new Set(weak.map((w) => w.c));
    const gaps = Object.entries(i.dimensions)
      .filter(([c]) => !covered.has(c) && !isMastered(i.states[c]))
      .map(([c, dims]) => ({ c, dims, d: weakestDimension(dims) }))
      .filter((x): x is { c: string; dims: ConceptDimensions; d: NonNullable<typeof x.d> } => x.d !== null)
      .sort((a, b) => (a.dims[a.d].rate ?? 0) - (b.dims[b.d].rate ?? 0) || a.c.localeCompare(b.c))
      .slice(0, 2);
    for (const g of gaps) {
      const where = whereTaught(i.lessons, g.c);
      const mem = g.dims.memorization;
      const rateOf = (p?: { n: number; correct: number }) => (p && p.n ? p.correct / p.n : null);
      // memorização fraca pelos ITENS (artigo, plural, forma; jogo der/die/das): mandar para onde estão esses itens
      const itemsWeak = g.d === "memorization" && !!mem.items?.n && (!mem.cards?.n || (rateOf(mem.items) ?? 1) <= (rateOf(mem.cards) ?? 1));
      if (itemsWeak) {
        const t = memorizationTarget(i.lessons, g.c, mem.items?.missed ?? [], i.answered);
        const advice =
          t.where === "game" ? " Jogue de novo o der, die, das, tentando lembrar o artigo antes de escolher."
          : t.where === "practice" || t.where === "quick_check" ? " Refaça os itens de recuperação na lição, tentando lembrar antes de conferir."
          : t.where === "assessment" && t.assessmentAnswered ? ` Refaça os itens de memorização da avaliação${REDO}.`
          : " Revise os cartões no dia em que vencem.";
        out.push({
          id: `dimensao-${g.c}`, kind: "reinforce", discipline: where?.lesson.discipline,
          title: `Reforçar ${DIMENSION_LABEL[g.d].toLowerCase()}: ${i.conceptName(g.c)}`,
          reason: dimensionSentence(g.dims, g.d) + advice,
          href: t.where && (t.where !== "assessment" || t.assessmentAnswered) ? t.href : "/revisoes",
          cta: t.where && (t.where !== "assessment" || t.assessmentAnswered) ? t.cta : "Revisar cartões",
        });
        continue;
      }
      if (g.d === "memorization") {
        out.push({
          id: `dimensao-${g.c}`, kind: "reinforce", discipline: where?.lesson.discipline,
          title: `Reforçar ${DIMENSION_LABEL[g.d].toLowerCase()}: ${i.conceptName(g.c)}`,
          reason: `${dimensionSentence(g.dims, g.d)} Revise os cartões no dia em que vencem.`,
          href: "/revisoes", cta: "Revisar cartões",
        });
        continue;
      }
      const t = dimensionTarget(i.lessons, g.c, g.d, i.answered);
      out.push({
        id: `dimensao-${g.c}`, kind: "reinforce", discipline: where?.lesson.discipline,
        title: `Reforçar ${DIMENSION_LABEL[g.d].toLowerCase()}: ${i.conceptName(g.c)}`,
        reason: dimensionSentence(g.dims, g.d) + dimensionAdvice(g.d, t),
        href: t.href, cta: t.cta,
      });
    }
  }

  // 3. Avaliação começada e não terminada.
  for (const l of i.lessons) {
    const a = i.assessment[l.id];
    if (a && a.answered > 0 && a.answered < a.total && i.statuses[l.id] !== "completed" && !i.gate(l).locked) {
      out.push({
        id: `terminar-${l.id}`, kind: "finish", discipline: l.discipline, href: `/licao/${l.id}#avaliacao`, cta: "Ir para a avaliação",
        title: `Terminar a avaliação de "${l.title}"`,
        reason: `${a.answered} de ${a.total} itens respondidos. Sem a avaliação completa, a lição não gera cartões de revisão.`,
      });
    }
  }

  // 4. Próxima lição liberada (ou o que falta para liberar).
  // Atraso maior que um dia inteiro de revisões: lição nova só aumenta a dívida (LEARNING_DESIGN §6).
  const pending = i.lessons.filter((l) => i.statuses[l.id] !== "completed");
  const backlog = i.queue.dueTotal - room > i.queue.cap;
  if (backlog) {
    out.push({
      id: "pausar-novas", kind: "wait",
      title: "Pausar lições novas até a fila baixar",
      reason: `${i.queue.dueTotal} cartões vencidos, mais do que ${i.queue.cap} por dia dá conta. Começar lição nova agora só cria mais cartões; volte a elas quando a fila couber em um dia.`,
    });
  }
  for (const disc of backlog ? [] : (["physics", "german"] as const)) {
    const next = pending.find((l) => l.discipline === disc);
    if (!next) continue;
    const g = i.gate(next);
    if (!g.locked) {
      const started = !!i.statuses[next.id];
      const pre = next.prerequisiteConceptIds.filter((c) => isMastered(i.states[c])).map(i.conceptName);
      out.push({
        id: `proxima-${next.id}`, kind: "next", discipline: disc, href: `/licao/${next.id}`, cta: started ? "Continuar a lição" : "Abrir a lição",
        title: `${started ? "Continuar" : "Começar"}: ${next.title}`,
        reason: pre.length ? `Pré-requisitos dominados: ${pre.join(", ")}.` : `Próxima lição de ${LAB[disc]} na trilha (${next.estimatedMinutes} min).`,
      });
    } else {
      const c = g.blocking[0];
      const d = i.details[c]?.detail;
      const missing: string[] = [];
      if (!d || d.assessed === 0) missing.push("fazer a avaliação da lição");
      else if (d.assessmentScore < THRESHOLDS.assessment) missing.push(`subir a avaliação de ${pct(d.assessmentScore)} para ${pct(THRESHOLDS.assessment)} (refazer itens a partir do dia seguinte)`);
      if (d && d.transferItems > 0 && d.transferCorrect === 0) missing.push(`acertar pelo menos 1 dos ${d.transferItems} ${d.transferItems === 1 ? "item" : "itens"} de aplicação (transferência) da avaliação`);
      if (!d || d.spacedReviews < THRESHOLDS.spacedReviews) missing.push(`${THRESHOLDS.spacedReviews - (d?.spacedReviews ?? 0)} ${THRESHOLDS.spacedReviews - (d?.spacedReviews ?? 0) === 1 ? "revisão espaçada" : "revisões espaçadas"} em dias diferentes`);
      const where = whereTaught(i.lessons, c);
      out.push({
        id: `liberar-${next.id}`, kind: d && d.assessmentScore >= THRESHOLDS.assessment && d.assessed > 0 && !(d.transferItems > 0 && d.transferCorrect === 0) ? "wait" : "next", discipline: disc,
        href: where ? `/licao/${where.lesson.id}` : undefined, cta: where ? "Abrir a lição do pré-requisito" : undefined,
        title: `Para abrir "${next.title}", domine ${i.conceptName(c)}`,
        reason: `Falta: ${missing.join(" e ")}.`,
      });
    }
  }

  // 5. Prática intercalada (P4) quando há conceitos já praticados.
  if (i.hasInterleaving) {
    out.push({
      id: "intercalada", kind: "interleave", href: "/hoje#intercalada", cta: "Praticar misturado",
      title: "Prática intercalada curta",
      reason: "Itens de conceitos diferentes misturados, priorizando os mais fracos: obriga a escolher o método, não só repetir o último.",
    });
  }

  // 6. Equilíbrio entre os laboratórios.
  const { physics, german } = i.minutes7;
  for (const [d, other] of [["physics", "german"], ["german", "physics"]] as const) {
    if (i.minutes7[d] === 0 && i.minutes7[other] >= 30 && pending.some((l) => l.discipline === d)) {
      out.push({
        id: `equilibrio-${d}`, kind: "balance", discipline: d, href: d === "physics" ? "/fisica" : "/alemao", cta: `Abrir ${LAB[d]}`,
        title: `Voltar a ${LAB[d]}`,
        reason: `Nos últimos 7 dias: ${Math.round(i.minutes7[other])} min de ${LAB[other]} e nenhum de ${LAB[d]}. Pausas longas aumentam o esquecimento.`,
      });
    }
  }
  void physics; void german;

  // 7. Calibração: muitos erros com confiança alta.
  const over = [...i.stats.values()].reduce((s, x) => s + x.overconfidentErrors, 0);
  if (over >= 3) {
    out.push({
      id: "calibracao", kind: "calibrate", href: "/historico#calibracao", cta: "Ver calibração",
      title: "Atenção à confiança",
      reason: `${over} erros com confiança "Bastante" ou "Certeza" nos últimos 14 dias. Antes de responder, tente justificar a resposta em uma frase.`,
    });
  }

  const order: Recommendation["kind"][] = ["review", "reinforce", "finish", "next", "interleave", "balance", "calibrate", "wait"];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Escolhe itens para a prática intercalada: só prática e verificação rápida (nunca avaliação). */
export function pickInterleaved(
  lessons: Lesson[],
  states: Record<string, MasteryState>,
  stats: Map<string, ConceptEvidenceStat>,
  history: Map<string, { n: number; lastCorrect: boolean; lastAt: string }>,
  n = 6,
  now = new Date(),
): { lessonId: string; discipline: "physics" | "german"; exercise: Exercise }[] {
  const pool: { lessonId: string; discipline: "physics" | "german"; exercise: Exercise; score: number; concept: string }[] = [];
  for (const l of lessons) {
    const items = [...l.sections.flatMap((s) => s.quickCheck), ...l.practice];
    for (const e of items) {
      const c = e.conceptIds[0];
      const st = stats.get(c);
      if (!st || st.attempts === 0 || states[c] === "unseen") continue; // só conceitos já praticados
      const h = history.get(e.id);
      const acc = st.attempts ? st.correct / st.attempts : 0;
      const ageDays = h ? (now.getTime() - new Date(h.lastAt).getTime()) / 86_400_000 : 30;
      if (h && ageDays < 0.5) continue; // não repete o que acabou de fazer
      const score = (1 - acc) + st.recentLapses * 0.3 + (h && !h.lastCorrect ? 0.5 : 0) + Math.min(ageDays, 14) / 28 - (isMastered(states[c]) ? 0.2 : 0);
      pool.push({ lessonId: l.id, discipline: l.discipline, exercise: e, score, concept: c });
    }
  }
  pool.sort((a, b) => b.score - a.score || a.exercise.id.localeCompare(b.exercise.id));
  // no máximo 2 itens por conceito, depois intercala por disciplina e conceito
  const perConcept = new Map<string, number>();
  const chosen = pool.filter((p) => {
    const k = perConcept.get(p.concept) ?? 0;
    if (k >= 2) return false;
    perConcept.set(p.concept, k + 1);
    return true;
  }).slice(0, n);
  const out: typeof chosen = [];
  const rest = [...chosen];
  while (rest.length) {
    const last = out[out.length - 1];
    const idx = rest.findIndex((x) => !last || (x.discipline !== last.discipline && x.concept !== last.concept));
    const j = idx >= 0 ? idx : Math.max(0, rest.findIndex((x) => x.concept !== last?.concept));
    out.push(rest.splice(j, 1)[0]);
  }
  return out.map(({ lessonId, discipline, exercise }) => ({ lessonId, discipline, exercise }));
}
