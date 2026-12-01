/**
 * Só atende pelos nomes de host permitidos (padrão: 127.0.0.1 e localhost).
 * Bloqueia DNS rebinding: um site externo que passe a resolver para 127.0.0.1 chega com outro Host.
 * Na Fase 8 (celular na rede local) o nome/IP da máquina entra em WEKODA_ALLOWED_HOSTS, junto com autenticação.
 */
import { NextResponse, type NextRequest } from "next/server";

const allowed = new Set(
  (process.env.WEKODA_ALLOWED_HOSTS ?? "127.0.0.1,localhost").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
);

function hostname(host: string | null): string | null {
  if (!host) return null;
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1); // IPv6 [::1]:3000
  return h.split(":")[0];
}

export function proxy(req: NextRequest) {
  const h = hostname(req.headers.get("host"));
  if (!h || !allowed.has(h)) {
    return new NextResponse("Host não permitido.", { status: 421, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };
