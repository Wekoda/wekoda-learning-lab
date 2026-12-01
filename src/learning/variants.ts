/**
 * Versões alternativas dos exercícios para reavaliação (schema: `variants` em src/content/schemas.ts).
 *
 * Seleção (determinística, função pura):
 * - primeira tentativa do item (nenhuma tentativa gravada): a versão base;
 * - reavaliação (já existe tentativa do item): uma versão diferente da usada na tentativa mais recente, escolhida
 *   com a semente id do item + data (o mesmo embaralhamento estável das alternativas, stableShuffle);
 * - item sem variantes: sempre a base.
 *
 * Correção: o navegador envia só o id da versão que viu; o servidor confere que é a base ou uma variante daquele item
 * (versionById) e corrige pela resposta dessa versão, que nunca vai ao navegador antes da resposta.
 */
import type { Exercise, ExerciseVariant } from "../content/schemas";
import { stableShuffle } from "./grade";

/** A versão base sem a lista de variantes (é o que se corrige e o que se mostra). */
export function baseVersion(ex: Exercise): ExerciseVariant {
  const { variants: _v, ...base } = ex;
  return base as ExerciseVariant;
}

/** Base primeiro, depois as variantes na ordem do conteúdo. */
export function versions(ex: Exercise): ExerciseVariant[] {
  return [baseVersion(ex), ...(ex.variants ?? [])];
}

/**
 * Versão a mostrar. `lastVariantId`: `undefined` = nenhuma tentativa do item; `null` = a última foi a base;
 * string = a última foi essa variante. Devolve `variantId` null para a base.
 */
export function selectVersion(ex: Exercise, lastVariantId: string | null | undefined, seed: string): { version: ExerciseVariant; variantId: string | null } {
  if (lastVariantId === undefined || !ex.variants?.length) return { version: baseVersion(ex), variantId: null };
  const lastId = lastVariantId ?? ex.id;
  const candidates = versions(ex).filter((v) => v.id !== lastId);
  const pick = stableShuffle(candidates, `${ex.id}:${seed}`)[0] ?? baseVersion(ex);
  return { version: pick, variantId: pick.id === ex.id ? null : pick.id };
}

/** Versão pelo id que o navegador enviou: null/ausente = base; id de outra coisa = null (recusar). */
export function versionById(ex: Exercise, variantId: string | null | undefined): ExerciseVariant | null {
  if (variantId === null || variantId === undefined) return baseVersion(ex);
  return ex.variants?.find((v) => v.id === variantId) ?? null;
}
