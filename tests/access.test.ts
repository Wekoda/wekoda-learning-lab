/** Fase 8.2: portão de acesso (src/lib/access.ts, ADR-0022). */
import { describe, expect, it } from "vitest";
import { accessConfig, checkAccess, isForwarded } from "../src/lib/access";

const cfg = accessConfig({ WEKODA_REMOTE_HOSTS: "pc-paulo.tail1234.ts.net", WEKODA_TAILSCALE_USERS: "paulo@example.com" });

describe("checkAccess", () => {
  it("hosts locais continuam liberados sem identidade", () => {
    for (const h of ["127.0.0.1:3000", "localhost:3000", "[::1]:3000"]) expect(checkAccess(h, null, cfg)).toEqual({ ok: true, remote: false });
  });
  it("host do Tailscale exige o login autorizado (sem diferenciar maiúsculas)", () => {
    expect(checkAccess("pc-paulo.tail1234.ts.net", "Paulo@Example.com", cfg)).toEqual({ ok: true, remote: true, user: "paulo@example.com" });
    expect(checkAccess("pc-paulo.tail1234.ts.net:443", "paulo@example.com", cfg).ok).toBe(true);
  });
  it("sem cabeçalho (dispositivo com tag, ou acesso sem o serve) ou com outro usuário: 403", () => {
    expect(checkAccess("pc-paulo.tail1234.ts.net", null, cfg)).toMatchObject({ ok: false, status: 403 });
    expect(checkAccess("pc-paulo.tail1234.ts.net", "", cfg)).toMatchObject({ ok: false, status: 403 });
    expect(checkAccess("pc-paulo.tail1234.ts.net", "intruso@example.com", cfg)).toMatchObject({ ok: false, status: 403 });
  });
  it("host remoto sem lista de usuários: tudo negado", () => {
    const open = accessConfig({ WEKODA_REMOTE_HOSTS: "pc-paulo.tail1234.ts.net" });
    expect(checkAccess("pc-paulo.tail1234.ts.net", "paulo@example.com", open)).toMatchObject({ ok: false, status: 403 });
  });
  it("qualquer outro host: 421 (DNS rebinding), mesmo com cabeçalho de identidade forjado", () => {
    expect(checkAccess("ataque.example", "paulo@example.com", cfg)).toMatchObject({ ok: false, status: 421 });
    expect(checkAccess("192.168.0.10:3000", null, cfg)).toMatchObject({ ok: false, status: 421 });
    expect(checkAccess(null, null, cfg)).toMatchObject({ ok: false, status: 421 });
  });
  it("requisição repassada pelo túnel com Host local não escapa da checagem de usuário", () => {
    expect(checkAccess("localhost", null, cfg, true)).toMatchObject({ ok: false, status: 403 });
    expect(checkAccess("127.0.0.1:3000", "intruso@example.com", cfg, true)).toMatchObject({ ok: false, status: 403 });
    expect(checkAccess("localhost", "paulo@example.com", cfg, true)).toMatchObject({ ok: true, remote: true });
    expect(checkAccess("localhost", "paulo@example.com", accessConfig({}), true)).toMatchObject({ ok: false, status: 403 }); // sem lista: nada repassado entra
  });
  it("sem configuração remota, o comportamento da Fase 7 fica igual", () => {
    const def = accessConfig({});
    expect(checkAccess("127.0.0.1", null, def).ok).toBe(true);
    expect(checkAccess("pc-paulo.tail1234.ts.net", "paulo@example.com", def)).toMatchObject({ status: 421 });
  });
});

describe("isForwarded", () => {
  const h = (o: Record<string, string>) => (n: string) => o[n] ?? null;
  it("navegação direta no PC (o Next preenche XFF local e proto http) não conta como repassada", () => {
    expect(isForwarded(h({}))).toBe(false);
    expect(isForwarded(h({ "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "http" }))).toBe(false);
    expect(isForwarded(h({ "x-forwarded-for": "::1" }))).toBe(false);
    expect(isForwarded(h({ "x-forwarded-for": "::ffff:127.0.0.1" }))).toBe(false);
  });
  it("tailscale serve: endereço da tailnet, https ou identidade", () => {
    expect(isForwarded(h({ "x-forwarded-for": "100.64.0.9" }))).toBe(true);
    expect(isForwarded(h({ "x-forwarded-for": "127.0.0.1, 100.101.102.103" }))).toBe(true);
    expect(isForwarded(h({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(isForwarded(h({ "tailscale-user-login": "" }))).toBe(true);
  });
});
