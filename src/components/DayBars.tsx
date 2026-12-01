/**
 * Minutos por dia de uma disciplina (uma série por gráfico: física e alemão ficam em gráficos separados,
 * porque o azul e o roxo das marcas não se distinguem bem com daltonismo).
 */
export function DayBars({ days, field, label, color }: {
  days: { date: string; label: string; physics: number; german: number }[];
  field: "physics" | "german"; label: string; color: string;
}) {
  const W = 560, H = 120, L = 32, R = 8, T = 10, B = 22;
  const max = Math.max(30, ...days.map((d) => d[field]));
  const step = (W - L - R) / days.length;
  const bw = Math.max(3, step - 2);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const total = days.reduce((s, d) => s + d[field], 0);
  const active = days.filter((d) => d[field] > 0).length;
  return (
    <figure className="mini-chart">
      <figcaption><strong>{label}</strong> <span className="muted num">{total} min em {active} {active === 1 ? "dia" : "dias"}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${total} minutos de prática nos últimos 30 dias, em ${active} dias.`}>
        {[0, max].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end">{t}</text>
          </g>
        ))}
        {days.map((d, i) => d[field] > 0 && (
          <rect key={d.date} x={L + i * step + 1} y={y(d[field])} width={bw} height={Math.max(2, y(0) - y(d[field]))} rx="2" fill={color}>
            <title>{`${d.label}: ${d[field]} min`}</title>
          </rect>
        ))}
        {[0, 14, 29].map((i) => <text key={i} x={L + i * step + step / 2} y={H - 6} textAnchor="middle">{days[i].label}</text>)}
      </svg>
    </figure>
  );
}

/** Calibração: taxa de acerto por nível de confiança declarado. Bem calibrado = acerto sobe com a confiança. */
export function CalibrationBars({ data }: { data: { confidence: number; n: number; ok: number }[] }) {
  const names = ["Chutei", "Pouco", "Bastante", "Certeza"];
  const W = 380, H = 200, L = 40, R = 8, T = 24, B = 28;
  const step = (W - L - R) / 4;
  const y = (v: number) => T + (H - T - B) * (1 - v);
  const desc = data.map((d, i) => `${names[i]}: ${d.n ? `${Math.round((100 * d.ok) / d.n)}% de acerto em ${d.n}` : "sem respostas"}`).join("; ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Acerto por confiança declarada. ${desc}.`}>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
          <text x={L - 6} y={y(t) + 4} textAnchor="end">{t * 100}%</text>
        </g>
      ))}
      {data.map((d, i) => {
        const r = d.n ? d.ok / d.n : 0;
        const x = L + i * step + step * 0.25;
        return (
          <g key={d.confidence}>
            {d.n > 0 && (
              <rect x={x} y={y(r)} width={step * 0.5} height={Math.max(2, y(0) - y(r))} rx="3" fill="var(--ink-2)">
                <title>{`${names[i]}: ${d.ok} de ${d.n} (${Math.round(r * 100)}%)`}</title>
              </rect>
            )}
            {d.n > 0 && <text x={x + step * 0.25} y={y(r) - 6} textAnchor="middle" style={{ fill: "var(--ink)", fontWeight: 600 }}>{Math.round(r * 100)}%</text>}
            <text x={x + step * 0.25} y={H - 8} textAnchor="middle">{names[i]}{d.n ? ` (${d.n})` : ""}</text>
          </g>
        );
      })}
    </svg>
  );
}
