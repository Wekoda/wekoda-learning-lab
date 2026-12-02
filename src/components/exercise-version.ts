/**
 * Regras puras do ExerciseCard para a troca de versão vinda do servidor e para a resposta "stale" (versão velha).
 * Ficam fora do componente para serem testadas sem navegador (tests/exercise-version.test.ts).
 *
 * - Troca de versão: sem feedback na tela e sem envio em andamento, o card passa a mostrar a versão que o servidor
 *   manda. Se havia resposta em andamento (alternativa, valor, lacuna ou confiança), ela é limpa COM aviso.
 *   Item que saiu da rodada intercalada (`gone`) não troca: não há versão mais nova para mostrar.
 * - Stale: o servidor recusou a versão enviada (nada gravado) e a página é recarregada (router.refresh). Depois do
 *   refresh: versão nova → "carregamos a versão atual"; a MESMA versão → "recarregue a página" (não afirma que
 *   carregou); item fora da rodada → "saiu da rodada atual", pede para recarregar, com o envio desabilitado (reenviar a versão velha só
 *   seria recusado de novo).
 */

/** Resposta em andamento no card. */
export type Draft = { choice?: string; value: string; blanks: Record<string, string>; conf: number | null };

const STALE = "Este item mudou de versão (virou o dia ou ele foi respondido em outra aba). Nada foi gravado.";
export const NOTICE = {
  updated: "O exercício foi atualizado; sua resposta anterior foi limpa.",
  staleLoading: `${STALE} Buscando a versão atual…`,
  staleLoaded: `${STALE} Carregamos a versão atual e sua resposta anterior foi limpa: responda de novo.`,
  staleSame: `${STALE} Recarregue a página para ver a versão atual.`,
  gone: "Este item saiu da rodada atual (foi respondido há pouco, a seleção mudou ou virou o dia). Nada foi gravado. Recarregue a página para uma nova rodada.",
} as const;

/** Há algo preenchido que a troca de versão apagaria? */
export function hasDraft(d: Draft): boolean {
  return !!d.choice || d.value.trim() !== "" || Object.values(d.blanks).some((v) => v.trim() !== "") || d.conf !== null;
}

/**
 * O card deve trocar para a versão que o servidor mandou? `shown`/`latest`: assinaturas (JSON) da versão na tela e da
 * recebida; mudam também quando só a ordem das alternativas muda. `staleSig`: assinatura da versão recusada como
 * velha (null = sem recusa pendente).
 * Só a troca que SAI da versão recusada fica sem o aviso genérico (o aviso do stale já diz que a resposta foi limpa) e
 * mantém a recusa pendente; qualquer troca seguinte encerra a recusa (`clearStale`) e avisa se apagar uma resposta.
 */
export function versionUpdate(a: {
  shown: string; latest: string; showingResult: boolean; pending: boolean; gone: boolean; draft: Draft; staleSig: string | null;
}): { switch: false } | { switch: true; notice: string | null; clearStale: boolean } {
  if (a.showingResult || a.pending || a.gone || a.shown === a.latest) return { switch: false };
  const leavingStale = a.staleSig !== null && a.shown === a.staleSig;
  return {
    switch: true,
    notice: !leavingStale && hasDraft(a.draft) ? NOTICE.updated : null,
    clearStale: !leavingStale && a.staleSig !== null,
  };
}

/**
 * Aviso do card. `staleSig`: assinatura da versão recusada (null = sem recusa pendente); `refreshing`: o refresh
 * pedido depois da recusa ainda não chegou; `latest`: assinatura da versão que o servidor manda agora.
 * `blocked`: o envio fica desabilitado (enquanto o refresh não chega e quando o item saiu da rodada).
 */
export function cardNotice(a: {
  staleSig: string | null; refreshing: boolean; gone: boolean; latest: string; notice: string | null;
}): { text: string | null; blocked: boolean } {
  if (a.staleSig === null) return { text: a.notice, blocked: false };
  if (a.refreshing) return { text: NOTICE.staleLoading, blocked: true }; // reenviar agora mandaria a versão velha
  if (a.gone) return { text: NOTICE.gone, blocked: true };
  if (a.latest === a.staleSig) return { text: NOTICE.staleSame, blocked: false };
  return { text: NOTICE.staleLoaded, blocked: false };
}
