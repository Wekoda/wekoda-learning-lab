/**
 * Saúde do app (Fase 8.1): usado pela tarefa de início automático e pelo backup. Pelo iPhone só chega via
 * `tailscale serve`, passando pelo mesmo portão de src/proxy.ts (ADR-0022).
 * Não devolve dados pessoais: só se o progress.db abre e responde, e há quanto tempo o processo está no ar.
 */
import { getProgressDb } from "../../../db/progress";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    const db = getProgressDb();
    db.prepare("SELECT 1").get();
    return Response.json({ ok: true, db: "ok", uptimeS: Math.round(process.uptime()) }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false, db: "erro" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
