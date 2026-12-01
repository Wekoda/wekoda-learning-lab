/** Taxa de acerto nas revisões por semana, com a meta de 90%. Semanas sem revisão ficam sem ponto. */
export function RetentionChart({ data, target = 0.9 }: { data: { week: string; rate: number | null; n: number }[]; target?: number }) {
  const goal = Math.round(target * 100);
  const W = 560, H = 200, L = 40, R = 16, T = 14, B = 28;
  const x = (i: number) => L + (i * (W - L - R)) / (data.length - 1);
  const y = (v: number) => T + ((100 - v) * (H - T - B)) / 50;
  const pts = data.map((d, i) => (d.rate === null ? null : ([x(i), y(Math.max(50, d.rate * 100))] as const)));
  const has = pts.filter(Boolean) as (readonly [number, number])[];
  const desc = has.length
    ? `Taxa de acerto nas revisões por semana: ${data.map((d) => (d.rate === null ? "sem revisões" : `${Math.round(d.rate * 100)}%`)).join(", ")}. Meta de ${goal}%.`
    : "Ainda não há revisões registradas.";
  const last = [...data].reverse().find((d) => d.rate !== null);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={desc}>
      {[50, 70, 100].map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end">{t}%</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={y(goal)} y2={y(goal)} stroke="var(--ink-2)" strokeDasharray="4 4" />
      <text x={W - R} y={y(goal) + 14} textAnchor="end">meta {goal}%</text>
      {has.length > 1 && <polyline points={has.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--phys)" strokeWidth="2.5" />}
      {has.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r="4.5" fill="var(--phys)" />)}
      {data.map((d, i) => <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{d.week}</text>)}
      {!has.length && <text x={(W + L) / 2} y={H / 2} textAnchor="middle" style={{ fill: "var(--ink-2)", fontSize: 14 }}>Sem revisões ainda: a linha aparece depois das primeiras.</text>}
      {last && has.length > 0 && <text x={has[has.length - 1][0] - 8} y={has[has.length - 1][1] - 10} textAnchor="end" style={{ fill: "var(--ink)", fontWeight: 600 }}>{Math.round((last.rate ?? 0) * 100)}%</text>}
    </svg>
  );
}
