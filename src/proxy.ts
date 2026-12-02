/**
 * Toda requisição passa por aqui (ver src/lib/access.ts e ADR-0022):
 * hosts locais liberados; o nome *.ts.net do PC só com usuário do Tailscale autorizado; o resto recebe 421.
 */
import { NextResponse, type NextRequest } from "next/server";
import { accessConfig, checkAccess, isForwarded } from "./lib/access";

const cfg = accessConfig();

export function proxy(req: NextRequest) {
  const hd = req.headers;
  // repassada por proxy (tailscale serve): exige o usuário autorizado mesmo com Host local
  const r = checkAccess(hd.get("host"), hd.get("tailscale-user-login"), cfg, isForwarded((n) => hd.get(n)));
  if (!r.ok) return new NextResponse(r.reason, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };
