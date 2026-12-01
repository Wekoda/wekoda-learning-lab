/**
 * Formas do presente (ich, du, er/sie/es, wir/sie, ihr) para o leitor reconhecer palavras flexionadas.
 * Cobre verbos regulares e os irregulares do A1 que só mudam a terminação. Verbos com troca de vogal
 * (fahren → du fährst) precisam de formas explícitas no conteúdo; ficam fora desta regra.
 */
import type { Vocab } from "../content/schemas";

export function presentForms(lemma: string): Record<"ich" | "du" | "er" | "wir" | "ihr", string> {
  const stem = lemma.endsWith("en") ? lemma.slice(0, -2) : lemma.endsWith("n") ? lemma.slice(0, -1) : lemma;
  const sibilant = /(s|ß|z|x)$/.test(stem);
  const dental = /(t|d)$/.test(stem) || /[^aeiouäöülrhmn][mn]$/.test(stem);
  return {
    ich: stem + "e",
    du: stem + (dental ? "est" : sibilant ? "t" : "st"),
    er: stem + (dental ? "et" : "t"),
    wir: lemma,
    ihr: stem + (dental ? "et" : "t"),
  };
}

const IRREGULAR: Record<string, string[]> = {
  sein: ["bin", "bist", "ist", "sind", "seid"],
  haben: ["habe", "hast", "hat", "haben", "habt"],
  möchten: ["möchte", "möchtest", "möchten", "möchtet"],
};

/** Mapa forma (minúscula) → verbete. */
export function buildLexicon(vocab: Vocab[]): Map<string, Vocab> {
  const m = new Map<string, Vocab>();
  for (const v of vocab) {
    m.set(v.lemma.toLocaleLowerCase("de-DE"), v);
    if (v.pos === "verb") {
      const forms = IRREGULAR[v.lemma] ?? Object.values(presentForms(v.lemma));
      for (const f of forms) if (!m.has(f)) m.set(f, v);
    }
  }
  return m;
}
