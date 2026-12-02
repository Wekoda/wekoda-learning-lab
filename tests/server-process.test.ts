/**
 * Auxiliares do e2e de reinício (e2e/server-process.ts): porta ocupada, filho que morre durante o start e limpeza
 * de filho já morto falham rápido, em vez de travar o teste por minutos ou aceitar o servidor errado.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { alive, portFree, startServer, stopServer, type ServerProcess } from "../e2e/server-process";

const PORT = 3297; // fora das portas do e2e (3210–3212)
let other: Server | undefined;
let started: ServerProcess | undefined;
afterEach(async () => {
  await stopServer(started, PORT);
  started = undefined;
  await new Promise<void>((r) => (other ? other.close(() => r()) : r()));
  other = undefined;
});

// servidor HTTP mínimo num processo filho (o mesmo node)
const httpChild = (port: number) => ["-e", `require("http").createServer((q, r) => r.end("ok")).listen(${port}, "127.0.0.1")`];

describe("servidor filho do e2e de reinício", () => {
  it("sobe, responde e para; a porta fica livre de novo", async () => {
    started = await startServer({ port: PORT, command: process.execPath, args: httpChild(PORT), timeoutMs: 10_000 });
    expect(alive(started)).toBe(true);
    expect(await (await fetch(`http://127.0.0.1:${PORT}`)).text()).toBe("ok");
    await stopServer(started, PORT);
    expect(alive(started)).toBe(false);
    expect(await portFree(PORT)).toBe(true);
  });

  it("porta já ocupada por outro servidor: recusa em vez de aceitar quem estiver lá", async () => {
    other = createServer((_q, r) => r.end("intruso"));
    await new Promise<void>((r) => other!.listen(PORT, "127.0.0.1", () => r()));
    const t = Date.now();
    await expect(startServer({ port: PORT, command: process.execPath, args: httpChild(PORT), portWaitMs: 500 })).rejects.toThrow(/porta 3297 ocupada/);
    expect(Date.now() - t).toBeLessThan(5_000);
  });

  it("filho que sai durante o start: falha na hora, e parar o filho morto não trava", async () => {
    const t = Date.now();
    let err: Error | undefined;
    await startServer({ port: PORT, command: process.execPath, args: ["-e", "process.exit(3)"], timeoutMs: 60_000 }).catch((e: Error) => { err = e; });
    expect(err?.message).toMatch(/saiu durante o start \(código 3\)/);
    expect(Date.now() - t).toBeLessThan(5_000);
  });

  it("stopServer de filho já morto volta logo (não espera um 'exit' que nunca vem)", async () => {
    started = await startServer({ port: PORT, command: process.execPath, args: httpChild(PORT), timeoutMs: 10_000 });
    started.child.kill("SIGKILL");
    await started.exited;
    const t = Date.now();
    await stopServer(started, PORT);
    expect(Date.now() - t).toBeLessThan(2_000);
    await stopServer(undefined, PORT); // nada para parar
  });
});
