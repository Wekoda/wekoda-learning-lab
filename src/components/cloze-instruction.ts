/**
 * Instrução visível dos exercícios de lacuna. Muitos textos de lacuna são só a frase em alemão ("{{1}} Tisch ist
 * klein."), sem dizer o que fazer; o rótulo "Lacuna 1" é só para leitor de tela. Quando o texto já instrui
 * ("Complete a pergunta: ...", "Escreva por extenso: ...", "Transforme em pergunta...", "Ache o erro..."), não
 * duplica.
 */
export const INSTRUCTS = /\b(complete|preencha|escreva|reescreva|transforme|ache|corrija|conjugue|traduza)\b/i;

export function clozeInstruction(text: string, blanks: number): string | null {
  if (INSTRUCTS.test(text.replace(/\{\{\d+\}\}/g, " "))) return null;
  return blanks > 1 ? "Complete as lacunas." : "Complete a lacuna.";
}
