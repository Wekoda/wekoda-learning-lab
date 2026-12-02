/**
 * Gera o conteúdo de TESTE usado pelo Playwright (WEKODA_CONTENT_DIR=.e2e-data/content).
 *
 * Por quê: só lições `published` gravam progresso. Os testes de ponta a ponta precisam de lições publicadas para
 * exercitar tentativas, cartões e revisões. Em vez de um interruptor no app ("trate rascunho como publicado"), o teste
 * aponta o app para uma CÓPIA de content/ com estados trocados. O app não tem nenhum código que publique lição por conta própria.
 *
 * Segurança: só escreve dentro de .e2e-data/ (fora do Git, apagado a cada execução do Playwright).
 * As fontes das lições publicadas na cópia ficam `validated` para satisfazer a regra "publicada exige fonte validada";
 * isso NÃO é uma conferência de direitos: vale só para esta cópia de teste.
 *
 * Estados na cópia: determinísticos, independentes do estado real (que muda à medida que lições são publicadas).
 * O resto do conteúdo é idêntico ao real.
 * - PUBLISHED (lista fixa, as lições que app.spec.ts exercita): published;
 * - queda-livre: mantém o estado real enquanto ele não for published/archived (testa o bloqueio e o modo prévia);
 *   se a lição real for publicada ou arquivada, vai para in_review, porque o teste precisa dela "não publicada";
 * - numeros-e-plural: archived → testa o filtro do catálogo;
 * - TODAS as demais lições: in_review, mesmo que no real estejam published (ou draft). Assim, contagens do catálogo,
 *   recomendações e o filtro "Em revisão" não mudam quando uma lição real é publicada, e nenhuma lição fora da lista
 *   tranca as da lista: lessonGate (ADR-0011) só bloqueia por conceito ensinado por lição PUBLICADA e ainda não
 *   dominado. Ex.: `mru` (pré-requisito da MRUV) e `vetores-2d` (da oblíqua) têm lição no real, mas na cópia essas
 *   lições ficam in_review e os conceitos aparecem só como aviso ("sem medida"), sem trancar.
 *
 * Lições publicadas na cópia recebem `evidence` pela regra do nível nos itens sem o campo (ver fillEvidence).
 *
 * Dado de teste acrescentado (não existe em content/): DUAS variantes no item de prática VARIANT_ITEM da lição
 * VARIANT_LESSON, para o e2e da resposta recusada como versão velha ("stale"). Hoje só itens de avaliação têm
 * variantes, e a avaliação trava o item no dia (a recusa por trava vem antes da de versão). Na prática o servidor
 * aceita a versão escolhida agora OU a da última tentativa ("Tentar de novo"); com uma variante só, essas duas
 * cobrem sempre as duas versões e a recusa nunca acontece sem mexer no relógio. Com base + 2 variantes, depois de
 * duas tentativas (base, depois uma variante) a base deixa de valer e uma aba aberta antes recebe "stale".
 *
 * Uso: npx tsx e2e/prepare-content.ts [destino]   (padrão: .e2e-data/content)
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

/** Lições publicadas na cópia (as que os testes usam). Toda outra lição fica in_review (exceto as duas abaixo). */
export const PUBLISHED = ["movimento-uniformemente-variado", "lancamento-obliquo", "sich-vorstellen", "perguntas-w"] as const;
export const KEEP_UNPUBLISHED = "queda-livre";
export const ARCHIVED = "numeros-e-plural";
export const VARIANT_LESSON = "movimento-uniformemente-variado";
export const VARIANT_ITEM = "mruv-pr-onibus-velocidade";
/** Variantes de teste (mesmo tipo, nível e conceitos do item base, como o schema exige). */
const E2E_VARIANTS = [
  {
    type: "numeric", id: `${VARIANT_ITEM}-e2e-v2`, conceptIds: ["mruv"], level: "guided",
    prompt: "Um carro anda a 4 m/s e acelera a 2 m/s² durante 6 s. Qual é a velocidade dele ao final? Use v = v₀ + a·t.",
    answer: 16, unit: "m/s", relativeTolerance: 0.02, solution: "v = v₀ + a·t = 4 + 2 · 6 = 16 m/s.",
  },
  {
    type: "numeric", id: `${VARIANT_ITEM}-e2e-v3`, conceptIds: ["mruv"], level: "guided",
    prompt: "Uma bicicleta anda a 3 m/s e acelera a 0,5 m/s² durante 10 s. Qual é a velocidade dela ao final? Use v = v₀ + a·t.",
    answer: 8, unit: "m/s", relativeTolerance: 0.02, solution: "v = v₀ + a·t = 3 + 0,5 · 10 = 8 m/s.",
  },
];
const FIXTURE_RIGHTS_DATE = "2000-01-01"; // data artificial, só para a cópia de teste passar no schema

/** Estado da lição na cópia de teste (ver o cabeçalho). */
type EvidenceItem = { level: string; evidence?: string };
type EvidenceLesson = { sections: { quickCheck: EvidenceItem[] }[]; practice: EvidenceItem[]; assessment: EvidenceItem[] };

/**
 * Lição publicada exige `evidence` explícito (ADR-0017 §3). Na CÓPIA de teste, itens sem o campo recebem a regra pelo
 * nível (transfer → application, senão comprehension), a mesma que o app usa para rascunhos. Não classifica conteúdo
 * real: vale só aqui, para os testes não dependerem de quais lições reais já foram classificadas e publicadas.
 */
export function fillEvidence(lesson: EvidenceLesson): void {
  for (const e of [...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice, ...lesson.assessment])
    e.evidence ??= e.level === "transfer" ? "application" : "comprehension";
}

export function testStatus(id: string, real: string): string {
  if ((PUBLISHED as readonly string[]).includes(id)) return "published";
  if (id === ARCHIVED) return "archived";
  if (id === KEEP_UNPUBLISHED) return real === "published" || real === "archived" ? "in_review" : real;
  return "in_review";
}

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

export function prepareContent(dest: string, src = resolve("content")) {
  const allowed = resolve(".e2e-data") + sep;
  const target = resolve(dest);
  if (!(target + sep).startsWith(allowed)) throw new Error(`destino precisa ficar dentro de .e2e-data/: ${target}`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(src, target, { recursive: true });
  const used = new Set<string>();
  const seen = new Set<string>();
  for (const file of walk(target).filter((f) => f.endsWith(".json"))) {
    const rel = relative(target, file);
    if (rel.startsWith("sources") || rel.endsWith("track.json")) continue;
    const lesson = JSON.parse(readFileSync(file, "utf8")) as {
      id: string; status: string; sourceRefs: { sourceId: string }[]; practice: { id: string; conceptIds: string[]; variants?: unknown[] }[];
    };
    seen.add(lesson.id);
    if (lesson.id === VARIANT_LESSON) {
      const item = lesson.practice.find((e) => e.id === VARIANT_ITEM);
      if (!item || item.variants?.length) throw new Error(`${VARIANT_ITEM}: item de prática ausente ou já com variantes; revise o dado de teste`);
      item.variants = E2E_VARIANTS;
    }
    lesson.status = testStatus(lesson.id, lesson.status);
    if (lesson.status === "published") {
      for (const r of lesson.sourceRefs) used.add(r.sourceId);
      fillEvidence(lesson as unknown as EvidenceLesson);
    }
    writeFileSync(file, JSON.stringify(lesson, null, 2));
  }
  const missing = [...PUBLISHED, KEEP_UNPUBLISHED, ARCHIVED].filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`lições de teste ausentes em content/: ${missing.join(", ")}; revise e2e/prepare-content.ts`);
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
