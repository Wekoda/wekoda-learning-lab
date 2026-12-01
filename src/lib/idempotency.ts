/**
 * Chaves de idempotência das Server Actions (proteção contra respostas e registros duplicados, ADR-0015).
 *
 * O navegador gera uma chave por envio (não por render); o servidor grava a chave junto com a gravação
 * (tabela action_receipt, mesma transação). Repetir a chave devolve o resultado guardado sem gravar de novo.
 * Este arquivo não usa nada do Node: é importado pelo navegador e pelo servidor.
 */

/** UUID (formato 8-4-4-4-12, hexadecimal). Só este formato é aceito pelo servidor. */
export const IDEMPOTENCY_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isIdempotencyKey = (k: unknown): k is string => typeof k === "string" && k.length === 36 && IDEMPOTENCY_KEY_RE.test(k);

/**
 * Nova chave (UUID v4). `crypto.randomUUID` só existe em contexto seguro (https, localhost, 127.0.0.1);
 * pelo IP da rede local em http (acesso pelo celular, Fase 8) cai no `getRandomValues`, que existe em qualquer contexto.
 */
export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // versão 4
  b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Uma chave por envio: o mesmo conteúdo reenviado (duplo clique, reenvio depois de falha de rede) reaproveita
 * a chave; conteúdo diferente ou envio concluído (`done`) gera chave nova.
 */
export function keyPerSubmission() {
  let last: { sig: string; key: string } | null = null;
  return {
    key(sig: string): string {
      if (!last || last.sig !== sig) last = { sig, key: newIdempotencyKey() };
      return last.key;
    },
    done() {
      last = null;
    },
  };
}
