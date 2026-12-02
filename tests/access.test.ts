/** Fase 8.2: portão de acesso (src/lib/access.ts, ADR-0022). */
import { describe, expect, it } from "vitest";
import { accessConfig, checkAccess } from "../src/lib/access";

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
  it("sem configuração remota, o comportamento da Fase 7 fica igual", () => {
    const def = accessConfig({});
    expect(checkAccess("127.0.0.1", null, def).ok).toBe(true);
    expect(checkAccess("pc-paulo.tail1234.ts.net", "paulo@example.com", def)).toMatchObject({ status: 421 });
  });
});
