/*
 * Gráficos pequenos do Histórico. O desenho fica no SVG (esticado, coordenadas 0–100); os rótulos ficam em HTML,
 * para o texto manter o tamanho em qualquer largura (≥ 12 px também a 360 px). Cada gráfico tem "Ver em tabela".
 */
const ns = { vectorEffect: "non-scaling-stroke" } as const;

/**
 * Minutos por dia de uma disciplina (uma série por gráfico: física e alemão ficam em gráficos separados,
 * porque o azul e o roxo das marcas não se distinguem bem com daltonismo).
 */
export function DayBars({ days, field, label, color }: {
  days: { date: string; label: string; physics: number; german: number }[];
  field: "physics" | "german"; label: string; color: string;
}) {
  const max = Math.max(30, ...days.map((d) => d[field]));
  const step = 100 / days.length;
  const y = (v: number) => 100 * (1 - v / max);
  const total = days.reduce((s, d) => s + d[field], 0);
  const active = days.filter((d) => d[field] > 0).length;
  const ticks = [0, Math.floor(days.length / 2) - 1, days.length - 1].filter((i, k, a) => i >= 0 && a.indexOf(i) === k);
  return (
    <figure className="mini-chart">
      <figcaption><strong>{label}</strong> <span className="muted num">{total} min em {active} {active === 1 ? "dia" : "dias"}</span></figcaption>
      <div className="plot" role="img" aria-label={`${label}: ${total} minutos de prática nos últimos 30 dias, em ${active} dias.`} style={{ ["--plot-h" as string]: "80px" }}>
        <div className="plot-y" aria-hidden="true">
          {[max, 0].map((t) => <span key={t} style={{ top: `${y(t)}%` }}>{t}</span>)}
        </div>
        <div className="plot-area" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
            {[0, max].map((t) => <line key={t} x1={0} x2={100} y1={y(t)} y2={y(t)} stroke="var(--grid)" style={ns} />)}
            {days.map((d, i) => d[field] > 0 && (
              <rect key={d.date} x={i * step + step * 0.1} y={Math.min(y(d[field]), 98)} width={step * 0.8} height={Math.max(2, 100 - y(d[field]))} fill={color}>
                <title>{`${d.label}: ${d[field]} min`}</title>
              </rect>
            ))}
          </svg>
        </div>
        <div className="plot-x" aria-hidden="true">
          {ticks.map((i, k) => (
            <span key={i} className={k === 0 ? "first" : k === ticks.length - 1 ? "last" : undefined} style={{ left: k === 0 ? 0 : k === ticks.length - 1 ? "100%" : `${(i + 0.5) * step}%` }}>{days[i].label}</span>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** Calibração: taxa de acerto por nível de confiança declarado. Bem calibrado = acerto sobe com a confiança. */
export function CalibrationBars({ data }: { data: { confidence: number; n: number; ok: number }[] }) {
  const names = ["Chutei", "Pouco", "Bastante", "Certeza"];
  const step = 100 / data.length;
  const y = (v: number) => 100 * (1 - v);
  const desc = data.map((d, i) => `${names[i]}: ${d.n ? `${Math.round((100 * d.ok) / d.n)}% de acerto em ${d.n}` : "sem respostas"}`).join("; ");
  return (
    <div className="plot plot-cal" role="img" aria-label={`Acerto por confiança declarada. ${desc}.`} style={{ ["--plot-h" as string]: "140px" }}>
      <div className="plot-y" aria-hidden="true">
        {[1, 0.5, 0].map((t) => <span key={t} style={{ top: `${y(t)}%` }}>{t * 100}%</span>)}
      </div>
      <div className="plot-area" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
          {[0, 0.5, 1].map((t) => <line key={t} x1={0} x2={100} y1={y(t)} y2={y(t)} stroke="var(--grid)" style={ns} />)}
          {data.map((d, i) => {
            const r = d.n ? d.ok / d.n : 0;
            return d.n > 0 && (
              <rect key={d.confidence} x={i * step + step * 0.25} y={Math.min(y(r), 98)} width={step * 0.5} height={Math.max(2, 100 - y(r))} fill="var(--ink-2)">
                <title>{`${names[i]}: ${d.ok} de ${d.n} (${Math.round(r * 100)}%)`}</title>
              </rect>
            );
          })}
        </svg>
        {data.map((d, i) => d.n > 0 && (
          <span key={d.confidence} className="plot-val" style={{ left: `${(i + 0.5) * step}%`, top: `${y(d.ok / d.n)}%`, transform: "translate(-50%, calc(-100% - 4px))" }}>
            {Math.round((100 * d.ok) / d.n)}%
          </span>
        ))}
      </div>
      <div className="plot-cols" aria-hidden="true">
        {data.map((d, i) => <span key={d.confidence}>{names[i]} <span className="num">({d.n})</span></span>)}
      </div>
    </div>
  );
}
