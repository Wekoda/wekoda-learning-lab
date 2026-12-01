/**
 * Gera o conteúdo de TESTE usado pelo Playwright (WEKODA_CONTENT_DIR=.e2e-data/content).
 *
 * Por quê: só lições `published` gravam progresso, e hoje todo o conteúdo real está em draft/in_review.
 * Os testes de ponta a ponta precisam de lições publicadas para exercitar tentativas, cartões e revisões.
 * Em vez de um interruptor no app ("trate rascunho como publicado"), o teste aponta o app para uma CÓPIA
 * de content/ com estados trocados. O app não tem nenhum código que publique lição por conta própria.
 *
 * Segurança: só escreve dentro de .e2e-data/ (fora do Git, apagado a cada execução do Playwright).
 * As fontes da cópia ficam `validated` para satisfazer a regra "publicada exige fonte validada";
 * isso NÃO é uma conferência de direitos: vale só para esta cópia de teste.
 *
 * Estados na cópia (o resto do conteúdo é idêntico ao real):
 * - queda-livre: mantém o estado real (não publicada) → testa o bloqueio e o modo prévia;
 * - numeros-e-plural: archived → testa o filtro do catálogo;
 * - demais lições: published.
 *
 * Uso: npx tsx e2e/prepare-content.ts [destino]   (padrão: .e2e-data/content)
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

export const KEEP_UNPUBLISHED = "queda-livre";
export const ARCHIVED = "numeros-e-plural";
const FIXTURE_RIGHTS_DATE = "2000-01-01"; // data artificial, só para a cópia de teste passar no schema

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

export function prepareContent(dest: string, src = resolve("content")) {
  const allowed = resolve(".e2e-data") + sep;
  const target = resolve(dest);
  if (!(target + sep).startsWith(allowed)) throw new Error(`destino precisa ficar dentro de .e2e-data/: ${target}`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(src, target, { recursive: true });
  const used = new Set<string>();
  for (const file of walk(target).filter((f) => f.endsWith(".json"))) {
    const rel = relative(target, file);
    if (rel.startsWith("sources") || rel.endsWith("track.json")) continue;
    const lesson = JSON.parse(readFileSync(file, "utf8")) as { id: string; status: string; sourceRefs: { sourceId: string }[] };
    if (lesson.id === KEEP_UNPUBLISHED) continue;
    lesson.status = lesson.id === ARCHIVED ? "archived" : "published";
    if (lesson.status === "published") for (const r of lesson.sourceRefs) used.add(r.sourceId);
    writeFileSync(file, JSON.stringify(lesson, null, 2));
  }
  for (const file of walk(join(target, "sources"))) {
    const s = JSON.parse(readFileSync(file, "utf8")) as { id: string; validation: string; rightsCheckedAt: string | null };
    if (!used.has(s.id) || s.validation === "validated") continue;
    s.validation = "validated";
    s.rightsCheckedAt ??= FIXTURE_RIGHTS_DATE;
    writeFileSync(file, JSON.stringify(s, null, 2));
  }
  writeFileSync(join(target, "LEIA-ME.txt"), "Cópia de TESTE gerada por e2e/prepare-content.ts. Estados e direitos alterados só para os testes. Não usar como conteúdo.\n");
  return target;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const out = prepareContent(process.argv[2] ?? ".e2e-data/content");
  console.log(`conteúdo de teste em ${out}`);
}
