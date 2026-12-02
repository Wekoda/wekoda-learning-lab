import { describe, expect, it } from "vitest";
import { cardNotice, hasDraft, NOTICE, versionUpdate, type Draft } from "../src/components/exercise-version";
import { toPublicVersion } from "../src/learning/grade";
import type { ExerciseVariant } from "../src/content/schemas";

const empty: Draft = { choice: undefined, value: "", blanks: {}, conf: null };
const sig = (o: unknown) => JSON.stringify(o);
const A = sig({ type: "numeric", id: "x", prompt: "A", unit: "m" });
const B = sig({ type: "numeric", id: "x", variantId: "x-v2", prompt: "B", unit: "m" });
const C = sig({ type: "numeric", id: "x", variantId: "x-v3", prompt: "C", unit: "m" });
const upd = (over: Partial<Parameters<typeof versionUpdate>[0]> = {}) =>
  versionUpdate({ shown: A, latest: B, showingResult: false, pending: false, gone: false, draft: empty, staleSig: null, ...over });

describe("hasDraft", () => {
  it("vazio não é resposta em andamento", () => {
    expect(hasDraft(empty)).toBe(false);
    expect(hasDraft({ ...empty, value: "   ", blanks: { 1: " " } })).toBe(false);
  });
  it("alternativa, valor, lacuna ou confiança contam", () => {
    expect(hasDraft({ ...empty, choice: "a" })).toBe(true);
    expect(hasDraft({ ...empty, value: "3" })).toBe(true);
    expect(hasDraft({ ...empty, blanks: { 1: "", 2: "bin" } })).toBe(true);
    expect(hasDraft({ ...empty, conf: 2 })).toBe(true);
  });
});

describe("versionUpdate: troca de versão vinda do servidor", () => {
  it("mesma versão: não troca", () => {
    expect(upd({ latest: A })).toEqual({ switch: false });
  });
  it("com feedback na tela, envio em andamento ou item fora da rodada: não troca", () => {
    expect(upd({ showingResult: true })).toEqual({ switch: false });
    expect(upd({ pending: true })).toEqual({ switch: false });
    expect(upd({ gone: true })).toEqual({ switch: false });
  });
  it("sem nada preenchido: troca sem aviso", () => {
    expect(upd()).toEqual({ switch: true, notice: null, clearStale: false });
  });
  it("com resposta parcial: troca e avisa que a resposta foi limpa", () => {
    expect(upd({ draft: { ...empty, value: "12" } })).toEqual({ switch: true, notice: NOTICE.updated, clearStale: false });
    expect(upd({ draft: { ...empty, conf: 4 } })).toEqual({ switch: true, notice: NOTICE.updated, clearStale: false });
    expect(NOTICE.updated).toBe("O exercício foi atualizado; sua resposta anterior foi limpa.");
  });
  it("só a ordem das alternativas mudou (outro dia na avaliação): também é troca, com aviso", () => {
    const v: ExerciseVariant = {
      type: "multiple_choice", id: "mc", conceptIds: ["c"], level: "guided", prompt: "?",
      options: ["a", "b", "c", "d", "e"].map((id) => ({ id, text: id.toUpperCase(), correct: id === "a", feedback: "f" })),
    };
    const [d1, d2] = ["2026-12-01", "2026-12-02"].map((day) => toPublicVersion("mc", v, null, day));
    expect(d1.type === "multiple_choice" && d2.type === "multiple_choice" && d1.options.map((o) => o.id).join() !== d2.options.map((o) => o.id).join()).toBe(true);
    expect(upd({ shown: sig(d1), latest: sig(d2), draft: { ...empty, choice: "b" } })).toEqual({ switch: true, notice: NOTICE.updated, clearStale: false });
  });
  it("depois de uma recusa por versão velha: a troca que sai da versão recusada vem sem o aviso genérico e mantém a recusa", () => {
    expect(upd({ staleSig: A, draft: { ...empty, value: "12" } })).toEqual({ switch: true, notice: null, clearStale: false });
  });
  it("troca seguinte, já fora da versão recusada: encerra a recusa e avisa se apagar uma resposta nova", () => {
    // stale em A → refresh trouxe B (aluno começa a responder B) → outra troca B → C: a resposta em B não some calada
    expect(upd({ shown: B, latest: C, staleSig: A, draft: { ...empty, value: "7" } })).toEqual({ switch: true, notice: NOTICE.updated, clearStale: true });
    expect(upd({ shown: B, latest: C, staleSig: A })).toEqual({ switch: true, notice: null, clearStale: true });
  });
});

describe("cardNotice: aviso depois de uma recusa por versão velha", () => {
  const base = { staleSig: A, refreshing: false, gone: false, latest: B, notice: null };
  it("sem recusa: mostra o aviso guardado e não bloqueia", () => {
    expect(cardNotice({ ...base, staleSig: null })).toEqual({ text: null, blocked: false });
    expect(cardNotice({ ...base, staleSig: null, notice: NOTICE.updated })).toEqual({ text: NOTICE.updated, blocked: false });
  });
  it("refresh a caminho: avisa e não deixa reenviar a versão velha", () => {
    expect(cardNotice({ ...base, refreshing: true })).toEqual({ text: NOTICE.staleLoading, blocked: true });
  });
  it("refresh trouxe outra versão: diz que carregou", () => {
    expect(cardNotice(base)).toEqual({ text: NOTICE.staleLoaded, blocked: false });
  });
  it("refresh trouxe a MESMA versão: pede para recarregar a página, sem afirmar que carregou", () => {
    const r = cardNotice({ ...base, latest: A });
    expect(r).toEqual({ text: NOTICE.staleSame, blocked: false });
    expect(r.text).toContain("Recarregue a página para ver a versão atual");
    expect(r.text).not.toContain("Carregamos");
  });
  it("item saiu da rodada intercalada: avisa e desabilita o envio (sem laço de reenvio da versão velha)", () => {
    expect(cardNotice({ ...base, gone: true })).toEqual({ text: NOTICE.gone, blocked: true });
    expect(cardNotice({ ...base, gone: true, latest: A })).toEqual({ text: NOTICE.gone, blocked: true });
    expect(NOTICE.gone).toContain("Este item saiu da rodada atual");
    expect(NOTICE.gone).toContain("Recarregue a página");
  });
  it("fora da rodada mas sem recusa (ex.: respondido nesta aba e 'Tentar de novo'): envio liberado", () => {
    expect(cardNotice({ ...base, staleSig: null, gone: true })).toEqual({ text: null, blocked: false });
  });
});
