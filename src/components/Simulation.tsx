"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Lançamento oblíquo: prever → lançar → comparar (mesmo comportamento do protótipo aprovado).
 * A integração numérica (Δt = 1 ms) roda ao lado da fórmula para mostrar o erro numérico.
 * Fase 8.3: decomposição vetorial (v₀ₓ e v₀ᵧ na mira) e, depois do lançamento, um controle de instante que mostra o
 * vetor velocidade e suas componentes em qualquer ponto da trajetória (vₓ constante, vᵧ = v₀ᵧ − g t).
 */
const g = 9.8, W = 640, H = 360, pad = 36, maxX = (30 * 30) / g, maxY = ((30 * 30) / (2 * g)) * 0.62;
const k = Math.min((W - 2 * pad) / maxX, (H - 2 * pad) / maxY), ARROW = 7;
const X = (x: number) => pad + x * k, Y = (y: number) => H - pad - y * k;
const fmt = (n: number, u: string, d = 2) => (Math.abs(n) < 0.5 * 10 ** -d ? 0 : n).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) + " " + u; // sem "-0,0"

function simulate(v0: number, th: number) {
  let x = 0, y = 0, vy = v0 * Math.sin(th), t = 0, step = 0;
  const vx = v0 * Math.cos(th), dt = 0.001, pts: [number, number, number][] = [[0, 0, 0]];
  for (;;) {
    const ny = y + vy * dt - 0.5 * g * dt * dt; vy -= g * dt; const nx = x + vx * dt; t += dt;
    if (ny < 0) { const f = y / (y - ny); x = x + (nx - x) * f; pts.push([x, 0, t]); break; }
    x = nx; y = ny; if (++step % 20 === 0) pts.push([x, y, t]);
  }
  return { R: x, pts };
}

export function Simulation() {
  const cv = useRef<HTMLCanvasElement>(null);
  const [ang, setAng] = useState(45);
  const [vel, setVel] = useState(20);
  const [pred, setPred] = useState<number | null>(null);
  const [phase, setPhase] = useState<"aim" | "flying" | "done">("aim");
  const [prog, setProg] = useState(0);
  const [score, setScore] = useState({ tries: 0, good: 0 });
  const [fb, setFb] = useState<{ ok: boolean; title: string; text: string } | null>(null);
  const [tPick, setTPick] = useState(0); // fração do tempo de voo escolhida no controle de instante
  const drag = useRef(false), raf = useRef(0);

  const th = (ang * Math.PI) / 180;
  const R = (vel * vel * Math.sin(2 * th)) / g, Hm = (vel * Math.sin(th)) ** 2 / (2 * g), T = (2 * vel * Math.sin(th)) / g;
  const sim = simulate(vel, th);
  const head = (): [number, number] => [X(0) + Math.cos(th) * vel * ARROW, Y(0) - Math.sin(th) * vel * ARROW];
  const v0x = vel * Math.cos(th), v0y = vel * Math.sin(th);
  const tNow = T * tPick, xNow = v0x * tNow, yNow = Math.max(0, v0y * tNow - (g * tNow * tNow) / 2), vyNow = v0y - g * tNow;

  /** Seta de (x0,y0) a (x1,y1) em pixels, com rótulo. */
  const arrow = (c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, label: string, dashed = false) => {
    if (Math.hypot(x1 - x0, y1 - y0) < 2) return;
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 2; c.setLineDash(dashed ? [5, 4] : []);
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]);
    const a = Math.atan2(y1 - y0, x1 - x0);
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - 9 * Math.cos(a - 0.45), y1 - 9 * Math.sin(a - 0.45)); c.lineTo(x1 - 9 * Math.cos(a + 0.45), y1 - 9 * Math.sin(a + 0.45)); c.fill();
    c.fillText(label, x1 + 4, y1 + (y1 > y0 ? 14 : -4));
  };

  const draw = () => {
    const c = cv.current?.getContext("2d");
    if (!c) return;
    const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    c.clearRect(0, 0, W, H);
    c.strokeStyle = css("--ink-2"); c.lineWidth = 1.5; c.beginPath(); c.moveTo(pad, Y(0)); c.lineTo(W - 12, Y(0)); c.stroke();
    c.fillStyle = css("--ink-2"); c.font = "13px " + css("--font-ui");
    for (let m = 0; m <= maxX; m += 10) { c.fillRect(X(m) - 0.5, Y(0), 1, 5); c.fillText(m + " m", X(m) - 10, Y(0) + 20); }
    if (pred != null) {
      const px = X(pred); c.strokeStyle = css("--warn"); c.fillStyle = css("--warn"); c.lineWidth = 2;
      c.beginPath(); c.moveTo(px, Y(0)); c.lineTo(px, Y(0) - 34); c.stroke();
      c.beginPath(); c.moveTo(px, Y(0) - 34); c.lineTo(px + 16, Y(0) - 28); c.lineTo(px, Y(0) - 22); c.fill();
      c.fillText("previsão", px + 4, Y(0) - 40);
    }
    if (phase !== "aim") {
      const tEnd = sim.pts[sim.pts.length - 1][2] * prog, shown = sim.pts.filter((p) => p[2] <= tEnd);
      c.strokeStyle = css("--phys"); c.lineWidth = 3; c.beginPath();
      shown.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.stroke();
      const [bx, by] = shown[shown.length - 1] ?? [0, 0];
      c.fillStyle = css("--phys"); c.beginPath(); c.arc(X(bx), Y(by), 7, 0, 7); c.fill();
      if (phase === "done") {
        c.setLineDash([5, 5]); c.strokeStyle = css("--ink-2"); c.lineWidth = 1;
        c.beginPath(); c.moveTo(X(R / 2), Y(0)); c.lineTo(X(R / 2), Y(Hm)); c.stroke(); c.setLineDash([]);
        c.fillStyle = css("--ink"); c.fillText("H = " + fmt(Hm, "m", 1), X(R / 2) + 6, Y(Hm) - 6);
        if (pred != null) { c.strokeStyle = css("--warn"); c.lineWidth = 2; c.beginPath(); c.moveTo(X(pred), Y(0) + 8); c.lineTo(X(sim.R), Y(0) + 8); c.stroke(); }
      }
    }
    if (phase !== "flying") {
      c.globalAlpha = phase === "done" ? 0.3 : 1; // depois do lançamento, a mira fica em segundo plano
      const [hx, hy] = head(); c.strokeStyle = css("--ink"); c.fillStyle = css("--ink"); c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(X(0), Y(0)); c.lineTo(hx, hy); c.stroke();
      const a = Math.atan2(hy - Y(0), hx - X(0));
      c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx - 12 * Math.cos(a - 0.4), hy - 12 * Math.sin(a - 0.4)); c.lineTo(hx - 12 * Math.cos(a + 0.4), hy - 12 * Math.sin(a + 0.4)); c.fill();
      c.beginPath(); c.arc(hx, hy, 11, 0, 7); c.lineWidth = 1.5; c.strokeStyle = css("--phys"); c.stroke();
      c.beginPath(); c.arc(X(0), Y(0), 6, 0, 7); c.fill();
      if (phase === "aim") {
        // decomposição: v₀ = v₀ₓ (horizontal) + v₀ᵧ (vertical)
        arrow(c, X(0), Y(0), X(0) + v0x * ARROW, Y(0), css("--ink-2"), "v₀ₓ", true);
        arrow(c, X(0), Y(0), X(0), Y(0) - v0y * ARROW, css("--ink-2"), "v₀ᵧ", true);
      }
      c.globalAlpha = 1;
    }
    if (phase === "done") {
      // instante escolhido: posição, vetor velocidade e componentes (escala menor para caber na tela)
      const s = ARROW * 0.6, px = X(xNow), py = Y(yNow);
      c.fillStyle = css("--ink"); c.beginPath(); c.arc(px, py, 5, 0, 7); c.fill();
      arrow(c, px, py, px + v0x * s, py, css("--ink-2"), "vₓ", true);
      arrow(c, px, py, px, py - vyNow * s, css("--ink-2"), "vᵧ", true);
      arrow(c, px, py, px + v0x * s, py - vyNow * s, css("--ink"), "v");
    }
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => { draw(); });
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)"), on = () => drawRef.current();
    mq.addEventListener("change", on); window.addEventListener("wk-theme", on);
    return () => { mq.removeEventListener("change", on); window.removeEventListener("wk-theme", on); cancelAnimationFrame(raf.current); };
  }, []);

  function aim(next: () => void) { cancelAnimationFrame(raf.current); next(); setPhase("aim"); setProg(0); setFb(null); setTPick(0); }

  const toCanvas = (e: React.PointerEvent) => { const r = cv.current!.getBoundingClientRect(); return [((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height]; };

  function finish() {
    setPhase("done"); setProg(1);
    const err = Math.abs((pred ?? 0) - R), rel = R ? err / R : 1, good = rel <= 0.1;
    setScore((s) => ({ tries: s.tries + 1, good: s.good + (good ? 1 : 0) }));
    setFb(good
      ? { ok: true, title: "✓ Boa previsão.", text: `Você errou por ${fmt(err, "m", 1)} (${Math.round(rel * 100)}%). Tente outro ângulo: qual outro dá o mesmo alcance?` }
      : { ok: false, title: `✗ Diferença de ${fmt(err, "m", 1)}.`, text: `${(pred ?? 0) < R ? "A bola foi mais longe do que você previu." : "A bola caiu antes do que você previu."} Use R = v₀² sen(2θ)/g para estimar antes do próximo lançamento.` });
  }

  function launch() {
    if (pred == null) { setFb({ ok: false, title: "Marque primeiro onde acha que a bola cai.", text: 'Toque no chão da simulação ou use o controle "Sua previsão".' }); return; }
    if (phase === "flying") return;
    setPhase("flying"); setProg(0); setFb(null);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
    const dur = Math.max(900, T * 450), t0 = performance.now();
    const tick = (now: number) => { const p = Math.min(1, (now - t0) / dur); setProg(p); if (p < 1) raf.current = requestAnimationFrame(tick); else finish(); };
    raf.current = requestAnimationFrame(tick);
  }

  const shown = phase === "done";
  return (
    <section className="panel sim lab-phys" id="simulacao" aria-labelledby="h-sim">
      <div className="sim-stage">
        <h2 id="h-sim" style={{ fontSize: "var(--step-1)" }}>Simulação: preveja, depois lance</h2>
        <p className="muted" style={{ fontSize: ".9375rem" }}>Arraste a ponta da seta para mudar ângulo e velocidade. Toque no chão onde você acha que a bola vai cair.</p>
        <canvas ref={cv} width={W} height={H} role="img"
          aria-label="Lançador com a seta da velocidade inicial, sua previsão marcada no chão e, depois do lançamento, a trajetória. Os mesmos valores estão nos controles."
          onPointerDown={(e) => {
            const [x, y] = toCanvas(e), [hx, hy] = head();
            if (Math.hypot(x - hx, y - hy) < 26 && phase !== "flying") { drag.current = true; cv.current!.setPointerCapture(e.pointerId); return; }
            if (phase === "flying") return;
            aim(() => setPred(Math.max(0, Math.min(92, Math.round(((x - pad) / k) * 2) / 2))));
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const [x, y] = toCanvas(e), dx = x - X(0), dy = Y(0) - y;
            aim(() => { setAng(Math.round(Math.max(5, Math.min(85, (Math.atan2(dy, dx) * 180) / Math.PI)))); setVel(Math.round(Math.max(5, Math.min(30, Math.hypot(dx, dy) / ARROW)))); });
          }}
          onPointerUp={() => (drag.current = false)}
        />
        <div className="sim-actions">
          <button className="btn btn-phys" type="button" onClick={launch}>Lançar</button>
          <span className="sim-score num">{score.tries ? `Previsões a menos de 10%: ${score.good} de ${score.tries}` : ""}</span>
        </div>
        <div aria-live="polite">{fb && <div className={`feedback ${fb.ok ? "ok" : "bad"}`}><strong>{fb.title}</strong><p>{fb.text}</p></div>}</div>
      </div>
      <div className="controls">
        <div><label htmlFor="ang">Ângulo <span className="num">{ang}°</span></label><input id="ang" type="range" min={5} max={85} step={1} value={ang} aria-valuetext={`${ang} graus`} onChange={(e) => aim(() => setAng(+e.target.value))} /></div>
        <div><label htmlFor="vel">Velocidade inicial <span className="num">{vel} m/s</span></label><input id="vel" type="range" min={5} max={30} step={1} value={vel} aria-valuetext={`${vel} metros por segundo`} onChange={(e) => aim(() => setVel(+e.target.value))} /></div>
        <div><label htmlFor="pred">Sua previsão <span className="num">{pred == null ? "não marcada" : fmt(pred, "m", 1)}</span></label><input id="pred" type="range" min={0} max={92} step={0.5} value={pred ?? 0} aria-valuetext={pred == null ? "não marcada" : `${String(pred).replace(".", ",")} metros`} onChange={(e) => aim(() => setPred(+e.target.value))} /></div>
        {shown && (
          <div><label htmlFor="tpick">Instante <span className="num">{fmt(tNow, "s")}</span></label><input id="tpick" type="range" min={0} max={1} step={0.01} value={tPick} aria-valuetext={`${fmt(tNow, "segundos")}`} onChange={(e) => setTPick(+e.target.value)} /></div>
        )}
        {/* só os resultados do lançamento são anunciados; os sliders já dizem seus valores em aria-valuetext */}
        <p className="sr-only" aria-live="polite">{shown ? `Alcance ${fmt(R, "m")}, altura máxima ${fmt(Hm, "m")}, tempo de voo ${fmt(T, "s")}.` : ""}</p>
        <dl className="readout num">
          <dt>v₀ₓ = v₀ cos θ</dt><dd>{fmt(v0x, "m/s")}</dd>
          <dt>v₀ᵧ = v₀ sen θ</dt><dd>{fmt(v0y, "m/s")}</dd>
          {shown && (<>
            <dt>No instante: x, y</dt><dd>{fmt(xNow, "m", 1)}, {fmt(yNow, "m", 1)}</dd>
            <dt>No instante: vₓ, vᵧ</dt><dd>{fmt(v0x, "m/s", 1)}, {fmt(vyNow, "m/s", 1)}</dd>
          </>)}
          <dt>Alcance (fórmula)</dt><dd>{shown ? fmt(R, "m") : "—"}</dd>
          <dt>Alcance (simulado)</dt><dd>{shown ? fmt(sim.R, "m") : "—"}</dd>
          <dt>Altura máxima</dt><dd>{shown ? fmt(Hm, "m") : "—"}</dd>
          <dt>Tempo de voo</dt><dd>{shown ? fmt(T, "s") : "—"}</dd>
        </dl>
        <p className="muted" style={{ fontSize: "var(--step--1)" }}>Alcance, altura e tempo aparecem depois do lançamento, para não entregar a resposta; depois, arraste o instante para ver que vₓ não muda e vᵧ diminui g a cada segundo (no topo, vᵧ = 0). A simulação integra o movimento passo a passo (Δt = 1 ms); a diferença para a fórmula mostra o erro numérico.</p>
      </div>
    </section>
  );
}
