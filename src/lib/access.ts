/**
 * Portão de acesso (Fase 8.2, ADR-0022). Função pura, usada por src/proxy.ts.
 *
 * - Hosts locais (127.0.0.1, localhost, [::1]): liberados, como antes. O servidor só escuta em 127.0.0.1, então só
 *   processos deste PC (e o `tailscale serve`) chegam até aqui.
 * - Host remoto (o nome *.ts.net do PC, em WEKODA_REMOTE_HOSTS): só com o cabeçalho de identidade que o
 *   `tailscale serve` acrescenta (Tailscale-User-Login) e só para os logins em WEKODA_TAILSCALE_USERS.
 *   Dispositivo marcado com tag (sem usuário) ou login fora da lista: 403. Sem lista configurada: tudo remoto é negado.
 * - Qualquer outro Host: 421 (proteção contra DNS rebinding, como na Fase 7).
 */
export type AccessConfig = { localHosts: Set<string>; remoteHosts: Set<string>; users: Set<string> };
export type AccessResult = { ok: true; remote: boolean; user?: string } | { ok: false; status: 403 | 421; reason: string };

const list = (v: string | undefined, fallback = "") =>
  new Set((v ?? fallback).split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));

export function accessConfig(env: Record<string, string | undefined> = process.env): AccessConfig {
  return {
    // WEKODA_ALLOWED_HOSTS continua valendo para hosts locais extras (compatível com a Fase 7)
    localHosts: list(env.WEKODA_ALLOWED_HOSTS, "127.0.0.1,localhost,[::1]"),
    remoteHosts: list(env.WEKODA_REMOTE_HOSTS),
    users: list(env.WEKODA_TAILSCALE_USERS),
  };
}

export function hostname(host: string | null): string | null {
  if (!host) return null;
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1); // IPv6 [::1]:3000
  return h.split(":")[0].replace(/\.$/, "");
}

export function checkAccess(host: string | null, tsUserLogin: string | null, cfg: AccessConfig): AccessResult {
  const h = hostname(host);
  if (!h) return { ok: false, status: 421, reason: "Host não permitido." };
  if (cfg.remoteHosts.has(h)) {
    const user = tsUserLogin?.trim().toLowerCase();
    if (!user) return { ok: false, status: 403, reason: "Acesso remoto só pelo Tailscale, com um usuário autorizado." };
    if (!cfg.users.has(user)) return { ok: false, status: 403, reason: "Este usuário do Tailscale não está autorizado." };
    return { ok: true, remote: true, user };
  }
  if (cfg.localHosts.has(h)) return { ok: true, remote: false };
  return { ok: false, status: 421, reason: "Host não permitido." };
}
