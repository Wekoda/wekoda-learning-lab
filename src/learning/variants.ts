/**
 * Versões alternativas dos exercícios para reavaliação (schema: `variants` em src/content/schemas.ts).
 *
 * Seleção (determinística, função pura):
 * - primeira tentativa do item (nenhuma tentativa gravada): a versão base;
 * - reavaliação (já existe tentativa do item): primeiro uma versão AINDA NÃO VISTA, escolhida com a semente id do item +
 *   data (o mesmo embaralhamento estável das alternativas, stableShuffle); quando todas já foram vistas, a vista há
 *   mais tempo (nunca a da tentativa mais recente). Sem o histórico (`seen`), vale só "diferente da última";
 * - item sem variantes: sempre a base.
 *
 * Correção: o navegador envia só o id da versão que viu; o servidor confere que é a base ou uma variante daquele item
 * (versionById), RECALCULA na transação a versão que a tela devia mostrar agora (acceptsVersion) e só então corrige
 * pela resposta dessa versão, que nunca vai ao navegador antes da resposta. O navegador não escolhe a versão:
 * mandar a base (já vista com gabarito) numa reavaliação é recusado como versão velha ("stale").
 *
 * Item travado (avaliação já respondida hoje): a tela mostra a versão da ÚLTIMA tentativa (shownVersion), nunca a
 * da próxima reavaliação, para o enunciado novo não aparecer um dia antes.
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
export function selectVersion(
  ex: Exercise, lastVariantId: string | null | undefined, seed: string, seen?: (string | null)[],
): { version: ExerciseVariant; variantId: string | null } {
  if (lastVariantId === undefined || !ex.variants?.length) return { version: baseVersion(ex), variantId: null };
  const key = (id: string | null) => id ?? ex.id;
  const lastId = key(lastVariantId);
  const all = versions(ex);
  // seen: versões já usadas, da mais recente para a mais antiga (sem repetição); a última tentativa vem primeiro.
  const order = [lastId, ...(seen ?? []).map(key).filter((id) => id !== lastId)];
  const unseen = all.filter((v) => !order.includes(v.id));
  let pick: ExerciseVariant | undefined;
  if (unseen.length) pick = stableShuffle(unseen, `${ex.id}:${seed}`)[0];
  else if (seen) {
    // todas vistas: a vista há mais tempo (só versões que ainda existem no conteúdo; nunca a da última tentativa)
    const oldest = [...order].reverse().find((id) => id !== lastId && all.some((v) => v.id === id));
    pick = all.find((v) => v.id === oldest);
  }
  pick ??= stableShuffle(all.filter((v) => v.id !== lastId), `${ex.id}:${seed}`)[0] ?? baseVersion(ex);
  return { version: pick, variantId: pick.id === ex.id ? null : pick.id };
}

/** Versão pelo id que o navegador enviou: null/ausente = base; id de outra coisa = null (recusar). */
export function versionById(ex: Exercise, variantId: string | null | undefined): ExerciseVariant | null {
  if (variantId === null || variantId === undefined) return baseVersion(ex);
  return ex.variants?.find((v) => v.id === variantId) ?? null;
}

/** Dia local que serve de semente da seleção (AAAA-MM-DD). Página e servidor usam o mesmo. */
export const versionDay = (now: Date) => now.toLocaleDateString("sv-SE");

/**
 * Versão a MOSTRAR. Item travado (avaliação já respondida e ainda sem poder refazer): a da última tentativa, que o
 * aluno já viu; a nova só aparece quando o item libera. Item liberado: selectVersion.
 */
export function shownVersion(
  ex: Exercise, lastVariantId: string | null | undefined, day: string, locked: boolean, seen?: (string | null)[],
): { version: ExerciseVariant; variantId: string | null } {
  if (locked && lastVariantId !== undefined) {
    const v = versionById(ex, lastVariantId);
    // variante que saiu do conteúdo: mostra a base (o item está travado; nada é enviado)
    if (v) return { version: v, variantId: lastVariantId };
    return { version: baseVersion(ex), variantId: null };
  }
  return selectVersion(ex, lastVariantId, day, seen);
}

/**
 * O servidor aceita corrigir `variantId`? Só a versão que a tela devia mostrar agora (selectVersion com a última
 * tentativa e o dia de hoje). Fora da avaliação, também a versão da última tentativa: é o "Tentar de novo" no mesmo
 * cartão (prática e verificação aceitam quantas tentativas o aluno quiser). Na avaliação, nunca: reavaliar com a
 * versão da última tentativa é responder o que já se viu corrigido.
 * Virada da meia-noite: a semente muda; o envio de uma página aberta ontem pode ser recusado e a tela recarrega o item.
 */
export function acceptsVersion(
  ex: Exercise, variantId: string | null, lastVariantId: string | null | undefined, day: string, opts: { assessment: boolean },
  seen?: (string | null)[],
): boolean {
  if (variantId === selectVersion(ex, lastVariantId, day, seen).variantId) return true;
  return !opts.assessment && lastVariantId !== undefined && variantId === lastVariantId;
}
