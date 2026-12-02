import { describe, expect, it } from "vitest";
import { clozeInstruction, INSTRUCTS } from "../src/components/cloze-instruction";
import { allExercises, loadCatalog } from "../src/content/load";

describe("clozeInstruction: instrução visível das lacunas", () => {
  it("frase sem instrução ganha uma (singular e plural)", () => {
    expect(clozeInstruction("{{1}} Tisch ist klein.", 1)).toBe("Complete a lacuna.");
    expect(clozeInstruction("Er {{1}} Lukas. (heißen)", 1)).toBe("Complete a lacuna.");
    expect(clozeInstruction("Wir {{1}} in São Paulo. Du {{2}} Deutsch.", 2)).toBe("Complete as lacunas.");
  });
  it("não duplica quando o texto já instrui", () => {
    expect(clozeInstruction("Você quer saber onde a Lena mora. Complete a pergunta: {{1}} {{2}} Lena? (wohnen)", 2)).toBeNull();
    expect(clozeInstruction("Escreva por extenso: 77 = {{1}} · 39 = {{2}}", 2)).toBeNull();
    expect(clozeInstruction("Transforme em pergunta de sim/não: „Du trinkst Kaffee.“ → {{1}} du Kaffee?", 1)).toBeNull();
    expect(clozeInstruction("Ache o erro: numa etiqueta está „sechszig Euro“ (60 €). Escreva a forma correta: {{1}} Euro", 1)).toBeNull();
  });
  it("todo item de lacuna do conteúdo real fica com instrução visível, sem duplicar", () => {
    const { catalog } = loadCatalog();
    const cloze = catalog.lessons.flatMap((l) => allExercises(l)).flatMap((e) => [e, ...(e.variants ?? [])]).flatMap((e) => (e.type === "cloze" ? [e] : []));
    expect(cloze.length).toBeGreaterThan(10);
    for (const e of cloze) {
      const instructsInText = INSTRUCTS.test(e.text.replace(/\{\{\d+\}\}/g, " "));
      expect(clozeInstruction(e.text, Object.keys(e.answers).length) === null, `${e.id}: ${e.text}`).toBe(instructsInText);
    }
  });
});
