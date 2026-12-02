/**
 * Correção de exercícios (lado do servidor). O cliente nunca recebe a resposta antes de responder.
 */
import type { ExerciseVariant } from "../content/schemas";

export type Answer = { choice?: string; value?: string; blanks?: Record<string, string> };
export type Graded = {
  correct: boolean;
  /** Explicação mostrada depois da resposta (P8: feedback explicativo). */
  feedback: string;
  /** Resposta esperada, mostrada depois do envio. */
  expected: string;
  /** Para lacunas: quais estão certas. */
  blanks?: Record<string, boolean>;
};

/** Converte "19,86", "19.86", "1.234,5" ou "1e3" em número. */
export function parseNumber(raw: string): number | null {
  // U+2212 (sinal de menos tipográfico) vira hífen: é comum em texto copiado e no autocorretor.
  const s = raw.trim().replace(/\s/g, "").replace(/\u2212/g, "-");
  if (!s) return null;
  let t = s;
  if (t.includes(",") && t.includes(".")) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const fmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const isUpper = (c: string | undefined) => !!c && c !== c.toLocaleLowerCase("de-DE");
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("de-DE");

/** Corrige pela versão mostrada (base ou variante); um Exercise inteiro também serve (vale a base). */
export function grade(ex: ExerciseVariant, a: Answer): Graded {
  switch (ex.type) {
    case "multiple_choice": {
      const right = ex.options.find((o) => o.correct)!;
      const picked = ex.options.find((o) => o.id === a.choice);
      if (!picked) return { correct: false, feedback: "Escolha uma alternativa.", expected: right.text };
      return { correct: picked.correct, feedback: picked.feedback, expected: right.text };
    }
    case "numeric": {
      const n = parseNumber(a.value ?? "");
      const expected = `${fmt(ex.answer)} ${ex.unit}`;
      if (n === null) return { correct: false, feedback: "Digite um número, por exemplo 19,86.", expected };
      const ok = Math.abs(n - ex.answer) <= Math.abs(ex.answer) * ex.relativeTolerance + 1e-12;
      return { correct: ok, feedback: ex.solution, expected };
    }
    case "cloze": {
      const blanks: Record<string, boolean> = {};
      const notes: string[] = [];
      for (const [k, accepted] of Object.entries(ex.answers)) {
        const typed = (a.blanks?.[k] ?? "").trim();
        const hits = accepted.filter((x) => norm(x) === norm(typed));
        // maiúscula obrigatória: se toda resposta aceita que bate começa com maiúscula (substantivo, Sie/Ihnen), minúscula é erro de ortografia
        const caseOk = hits.find((x) => !isUpper(x[0]) || isUpper(typed[0]));
        const hit = caseOk ?? hits[0];
        const caseMiss = hits.length > 0 && caseOk === undefined;
        blanks[k] = hit !== undefined && !caseMiss;
        if (caseMiss) notes.push(`Quase: em alemão „${hit}“ se escreve com inicial maiúscula.`);
        else if (hit === undefined) {
          const near = ex.nearMiss?.[k]?.find((n) => n.answers.some((x) => norm(x) === norm(typed)));
          if (near) notes.push(near.feedback);
        }
      }
      const ok = Object.values(blanks).every(Boolean);
      const expected = Object.entries(ex.answers).map(([k, v]) => `${k}: ${v[0]}`).join(" · ");
      return { correct: ok, feedback: [...notes, ex.explanation].join(" "), expected, blanks };
    }
  }
}

/** Versão do exercício que pode ir para o navegador: sem gabarito nem explicações. */
/** `id` é sempre o do item base; `variantId` diz qual variante foi mostrada (ausente = a base). */
export type PublicExercise =
  | { type: "multiple_choice"; id: string; variantId?: string; prompt: string; options: { id: string; text: string }[] }
  | { type: "numeric"; id: string; variantId?: string; prompt: string; unit: string }
  | { type: "cloze"; id: string; variantId?: string; text: string; blanks: string[] };

/** Embaralhamento estável por exercício (mesma ordem no servidor e no navegador, sem depender da posição no JSON). */
export function stableShuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `seed` extra (ex.: a data) muda a ordem das alternativas entre tentativas da avaliação. */
export function toPublic(ex: ExerciseVariant, seed = ""): PublicExercise {
  switch (ex.type) {
    case "multiple_choice":
      return { type: ex.type, id: ex.id, prompt: ex.prompt, options: stableShuffle(ex.options, seed ? `${ex.id}:${seed}` : ex.id).map(({ id, text }) => ({ id, text })) };
    case "numeric":
      return { type: ex.type, id: ex.id, prompt: ex.prompt, unit: ex.unit };
    case "cloze":
      return { type: ex.type, id: ex.id, text: ex.text, blanks: Object.keys(ex.answers) };
  }
}

/** Versão escolhida (base ou variante) para o navegador, com o id do item base e o id da variante. */
export function toPublicVersion(baseId: string, version: ExerciseVariant, variantId: string | null, seed = ""): PublicExercise {
  const p = toPublic(version, seed);
  return variantId ? { ...p, id: baseId, variantId } : p;
}
