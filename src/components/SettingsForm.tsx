"use client";
import { useRef, useState, type FormEvent } from "react";
import { updateSettings } from "../app/actions";
import { keyPerSubmission } from "../lib/idempotency";
import type { Settings } from "../db/progress";

const FIELD_ERR: Record<string, string> = {
  desiredRetention: "Retenção desejada: escolha entre 80% e 97%.",
  reviewCap: "Limite de revisões: entre 10 e 300 por dia.",
  minutesPerDay: "Meta diária: entre 5 e 240 minutos.",
  conceptsPerWeek: "Conceitos por semana: entre 1 e 10.",
};

export function SettingsForm({ initial }: { initial: Settings }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const keys = useRef(keyPerSubmission()).current;
  const inFlight = useRef(false);
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const r = await updateSettings(s, keys.key(JSON.stringify(s)));
      keys.done();
      setMsg(r.ok ? { ok: true, text: "Ajustes salvos." } : { ok: false, text: r.errors.map((k) => FIELD_ERR[k] ?? k).join(" ") });
    } catch {
      setMsg({ ok: false, text: "Não deu para salvar. Confira se o app ainda está rodando e tente de novo." });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const ret = Math.round(s.desiredRetention * 100);
  return (
    <form className="panel settings" onSubmit={onSubmit} noValidate>
      <div className="field">
        <label htmlFor="ret">Retenção desejada nas revisões: <strong className="num">{ret}%</strong></label>
        <input id="ret" type="range" min={80} max={97} step={1} value={ret} aria-describedby="ret-help" aria-valuetext={`${ret}%`}
          onChange={(e) => setS({ ...s, desiredRetention: Number(e.target.value) / 100 })} />
        <p id="ret-help" className="muted">Mais alta = intervalos mais curtos e mais revisões por dia. O padrão de 90% costuma ser o melhor equilíbrio. Vale para as próximas notas; os vencimentos já marcados não mudam.</p>
      </div>
      <div className="field">
        <label htmlFor="cap">Limite de revisões por dia</label>
        <input id="cap" type="number" inputMode="numeric" min={10} max={300} value={s.reviewCap} onChange={num("reviewCap")} aria-describedby="cap-help" />
        <p id="cap-help" className="muted">O que passar do limite fica para o dia seguinte, sem virar uma pilha.</p>
      </div>
      <div className="field">
        <label htmlFor="min">Meta de prática por dia (minutos)</label>
        <input id="min" type="number" inputMode="numeric" min={5} max={240} value={s.minutesPerDay} onChange={num("minutesPerDay")} />
      </div>
      <div className="field">
        <label htmlFor="cpw">Meta de conceitos dominados por semana</label>
        <input id="cpw" type="number" inputMode="numeric" min={1} max={10} value={s.conceptsPerWeek} onChange={num("conceptsPerWeek")} />
      </div>
      <p><button className="btn btn-ink" type="submit" disabled={pending}>Salvar ajustes</button></p>
      <div aria-live="polite">{msg && <div className={`feedback ${msg.ok ? "ok" : "bad"}`}><strong>{msg.text}</strong></div>}</div>
    </form>
  );
}
