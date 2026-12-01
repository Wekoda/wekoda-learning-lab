/**
 * Servidor filho para o e2e de reinício (e2e/app.spec.ts): sobe, confere que é ELE quem responde e para com
 * limpeza garantida. Sem dependência de Playwright, para ser testado no Vitest (tests/server-process.test.ts).
 *
 * - Antes de subir, a porta precisa estar livre (senão o teste aceitaria qualquer servidor que já estivesse nela).
 * - "exit" é ouvido desde o spawn; se o filho sai durante o start, o start falha na hora (não espera o tempo todo).
 * - Parar um filho já morto não espera "exit" (que nunca viria); filho que não sai com SIGTERM leva SIGKILL.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";

/** `failed`: o spawn falhou (ex.: comando inexistente); conta como filho morto. */
export type ServerProcess = { child: ChildProcess; exited: Promise<void>; failed?: Error };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Livre = dá para escutar nela em 127.0.0.1. */
export function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

export async function waitPortFree(port: number, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await portFree(port)) return true;
  return portFree(port);
}

export const alive = (s: ServerProcess) => !s.failed && s.child.exitCode === null && s.child.signalCode === null;

export async function stopServer(s: ServerProcess | undefined, port: number, opts: { graceMs?: number } = {}): Promise<void> {
  if (!s) return;
  if (alive(s)) {
    s.child.kill("SIGTERM");
    const done = await Promise.race([s.exited.then(() => true), sleep(opts.graceMs ?? 10_000).then(() => false)]);
    if (!done && alive(s)) {
      s.child.kill("SIGKILL");
      await Promise.race([s.exited, sleep(5_000)]);
    }
  }
  await waitPortFree(port, 10_000);
}

export async function startServer(opts: {
  port: number; command: string; args: string[]; env?: NodeJS.ProcessEnv; timeoutMs?: number; portWaitMs?: number;
}): Promise<ServerProcess> {
  const { port } = opts;
  if (!(await waitPortFree(port, opts.portWaitMs ?? 10_000))) {
    throw new Error(`porta ${port} ocupada por outro processo: o teste não confia num servidor que ele não iniciou`);
  }
  const child = spawn(opts.command, opts.args, { env: opts.env ?? process.env, stdio: "ignore" });
  const s: ServerProcess = { child, exited: new Promise<void>((r) => child.once("exit", () => r())) };
  child.once("error", (e) => { s.failed = e; });
  const url = `http://127.0.0.1:${port}`;
  for (const end = Date.now() + (opts.timeoutMs ?? 60_000); Date.now() < end; await sleep(250)) {
    if (!alive(s)) throw new Error(`servidor saiu durante o start (${s.failed?.message ?? `código ${child.exitCode ?? child.signalCode}`})`);
    try {
      if ((await fetch(url)).ok && alive(s)) return s;
    } catch { /* ainda subindo */ }
  }
  await stopServer(s, port);
  throw new Error(`servidor não respondeu em ${url} dentro do tempo limite`);
}
