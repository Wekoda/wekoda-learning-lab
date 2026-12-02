/**
 * Taxa de acerto nas revisões espaçadas (≥ 1 dia depois da anterior) por semana, com a meta. Semanas sem
 * revisão espaçada ficam sem ponto. Desenho no SVG (esticado, coordenadas 0–100); rótulos em HTML, para o
 * texto manter o tamanho em qualquer largura (≥ 12 px também a 360 px).
 */
export function RetentionChart({ data, target = 0.9 }: { data: { week: string; rate: number | null; n: number }[]; target?: number }) {
  const goal = Math.round(target * 100);
  const x = (i: number) => 4 + (i * 92) / Math.max(1, data.length - 1);
  const y = (v: number) => ((100 - Math.max(50, v)) * 100) / 50; // eixo de 50% (embaixo) a 100% (em cima)
  const pts = data.map((d, i) => (d.rate === null ? null : ([x(i), y(d.rate * 100)] as const)));
  const has = pts.filter(Boolean) as (readonly [number, number])[];
  const desc = has.length
    ? `Taxa de acerto nas revisões espaçadas por semana: ${data.map((d) => (d.rate === null ? "sem revisões espaçadas" : `${Math.round(d.rate * 100)}%`)).join(", ")}. Meta de ${goal}%.`
    : "Ainda não há revisões espaçadas registradas (contam as feitas a partir de 1 dia depois da anterior).";
  const last = [...data].reverse().find((d) => d.rate !== null);
  const lastPt = has[has.length - 1];
  const ns = { vectorEffect: "non-scaling-stroke" } as const;
  return (
    <div className="plot" role="img" aria-label={desc} style={{ ["--plot-h" as string]: "150px" }}>
      <div className="plot-y" aria-hidden="true">
        {[100, 70, 50].map((t) => <span key={t} style={{ top: `${y(t)}%` }}>{t}%</span>)}
      </div>
      <div className="plot-area" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
          {[50, 70, 100].map((t) => <line key={t} x1={0} x2={100} y1={y(t)} y2={y(t)} stroke="var(--grid)" style={ns} />)}
          <line x1={0} x2={100} y1={y(goal)} y2={y(goal)} stroke="var(--ink-2)" strokeDasharray="4 4" style={ns} />
          {has.length > 1 && <polyline points={has.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--phys)" strokeWidth="2.5" style={ns} />}
          {has.map(([cx, cy], i) => <line key={i} x1={cx} x2={cx} y1={cy} y2={cy} stroke="var(--phys)" strokeWidth="9" strokeLinecap="round" style={ns} />)}
        </svg>
        <span className="plot-note" style={{ right: 0, top: `calc(${y(goal)}% + 3px)` }}>meta {goal}%</span>
        {last && lastPt && (
          <span className="plot-val" style={{ left: `${lastPt[0]}%`, top: `${lastPt[1]}%`, transform: lastPt[1] < 25 ? "translate(calc(-100% - 8px), 4px)" : "translate(calc(-100% - 8px), calc(-100% - 4px))" }}>
            {Math.round((last.rate ?? 0) * 100)}%
          </span>
        )}
        {!has.length && <p className="plot-empty">Sem revisões espaçadas ainda (a partir de 1 dia depois da anterior).</p>}
      </div>
      <div className="plot-x" aria-hidden="true">
        {data.map((d, i) => <span key={i} style={{ left: `${x(i)}%` }}>{d.week}</span>)}
      </div>
    </div>
  );
}
