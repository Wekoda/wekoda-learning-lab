import type { Metadata } from "next";
import { Fragment } from "react";
import { catalog, conceptById, db, lessonById } from "../../lib/data";
import { discOf } from "../../lib/coach";
import { conceptDimensions, conceptStats, designCriteria, getSettings, history, masteryStates, reflections } from "../../db/progress";
import { DIMENSION_LABEL, DIMENSION_THRESHOLDS, DIMENSIONS, dimensionCell, describeDimension } from "../../learning/dimensions";
import { STATE_LABEL, type MasteryState } from "../../learning/mastery";
import { RetentionChart } from "../../components/RetentionChart";
import { CalibrationBars, DayBars } from "../../components/DayBars";
export const metadata: Metadata = { title: "Histórico" };

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const RATING = ["", "Ainda confuso", "Entendi com ajuda", "Entendi bem"];
/** "em desenvolvimento · 1 de 1": quebra só entre as partes, nunca dentro de "sem evidência" ou "1 de 1". */
const cell = (text: string) => text.split(" · ").map((part, i) => <Fragment key={i}>{i > 0 && " · "}<span className="nowrap">{part}</span></Fragment>);

/** Histórico de desempenho: só tentativas, revisões e mudanças de estado. Visualizações não aparecem aqui. */
export default function Historico() {
  const now = new Date();
  const d = db();
  const states = masteryStates(d);
  const h = history(d, discOf, now);
  const settings = getSettings(d);
  const mastered = Object.entries(states).filter(([, s]) => s === "mastered" || s === "retained").map(([c]) => c);
  const crit = designCriteria(d, mastered, now);
  const stats = conceptStats(d, now);
  const refl = reflections(d);
  const dims = conceptDimensions(d);
  const concepts = catalog().tracks.flatMap((t) => t.concepts.map((c) => ({ ...c, discipline: t.discipline })));
  const touched = concepts.filter((c) => stats.has(c.id) || (states[c.id] && states[c.id] !== "unseen"));
  const weekRows = h.weeks.filter((w) => w.physics.n + w.german.n > 0);
  const anyCalib = h.calibration.some((c) => c.n > 0);

  return (
    <div className="page history-page">
      <div className="page-head">
        <div>
          <h1>Histórico</h1>
          <p>O que os seus resultados mostram: o que você respondeu e revisou. Abrir uma lição publicada aparece como “exposto”, que nunca conta como domínio.</p>
        </div>
      </div>

      <section className="panel" aria-labelledby="h-crit">
        <h2 id="h-crit" className="h-card">Está funcionando?</h2>
        <p className="muted" style={{ fontSize: "var(--step--1)" }}>Os três sinais de aprendizado real do desenho pedagógico, com os seus números.</p>
        <ul className="criteria">
          <li>
            <p className="crit-num num">{pct(crit.retention.rate)}</p>
            <p><strong>Retenção nas revisões (4 semanas)</strong><br />
              <span className="muted">{crit.retention.n ? `${crit.retention.n} revisões espaçadas; meta ${pct(crit.retention.target)}.` : "Sem revisões espaçadas ainda."}</span></p>
          </li>
          <li>
            <p className="crit-num num">{pct(crit.unseenAssessment.rate)}</p>
            <p><strong>Acerto de primeira na avaliação dos conceitos dominados</strong><br />
              <span className="muted">{crit.unseenAssessment.n ? `${crit.unseenAssessment.n} itens; meta ${pct(crit.unseenAssessment.target)}.` : "Aparece quando algum conceito for dominado."}</span></p>
          </li>
          <li>
            <p className="crit-num num">{crit.reflections.reflected} de {crit.reflections.completed}</p>
            <p><strong>Lições concluídas com autoavaliação</strong><br />
              <span className="muted">Escrever o que entendeu ajuda a perceber o que ainda falta.</span></p>
          </li>
        </ul>
      </section>

      <section className="panel" aria-labelledby="h-min">
        <h2 id="h-min" className="h-card">Minutos de prática, últimos 30 dias</h2>
        <div className="mini-grid">
          <DayBars days={h.days} field="physics" label="Física" color="var(--phys)" />
          <DayBars days={h.days} field="german" label="Alemão" color="var(--deu)" />
        </div>
        <details className="as-table">
          <summary>Ver em tabela</summary>
          {h.days.some((x) => x.physics + x.german > 0) ? (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Minutos por dia">
              <table className="data"><thead><tr><th scope="col">Dia</th><th scope="col">Física (min)</th><th scope="col">Alemão (min)</th></tr></thead>
                <tbody>{h.days.filter((x) => x.physics + x.german > 0).map((x) => <tr key={x.date}><th scope="row">{x.label}</th><td className="num">{Math.round(x.physics)}</td><td className="num">{Math.round(x.german)}</td></tr>)}</tbody></table>
            </div>
          ) : <p className="muted">Nenhum minuto de prática nos últimos 30 dias.</p>}
        </details>
      </section>

      <div className="insight">
        <section className="panel chart" aria-labelledby="h-ret">
          <div className="track-head"><h2 id="h-ret" className="h-card">Retenção nas revisões</h2><span className="muted">8 semanas · meta {pct(settings.desiredRetention)}</span></div>
          <RetentionChart data={h.retention} target={settings.desiredRetention} />
          <details className="as-table">
            <summary>Ver em tabela</summary>
            <table className="data"><thead><tr><th scope="col">Semana</th><th scope="col">Retenção</th><th scope="col">Revisões espaçadas</th></tr></thead>
              <tbody>{h.retention.map((x) => <tr key={x.week}><th scope="row">{x.week}</th><td className="num">{x.rate == null ? "sem revisões espaçadas" : pct(x.rate)}</td><td className="num">{x.n}</td></tr>)}</tbody></table>
          </details>
        </section>
        <section id="calibracao" className="panel chart" aria-labelledby="h-cal">
          <h2 id="h-cal" className="h-card">Calibração</h2>
          <p className="muted" style={{ fontSize: "var(--step--1)" }}>Acerto por confiança declarada antes de conferir. Bem calibrado: o acerto sobe da esquerda para a direita.</p>
          {anyCalib ? (
            <>
              <CalibrationBars data={h.calibration} />
              <details className="as-table">
                <summary>Ver em tabela</summary>
                <table className="data"><thead><tr><th scope="col">Confiança</th><th scope="col">Acertos</th><th scope="col">Respostas</th></tr></thead>
                  <tbody>{h.calibration.map((x) => <tr key={x.confidence}><th scope="row">{["Chutei", "Pouco", "Bastante", "Certeza"][x.confidence - 1]}</th><td className="num">{x.n ? pct(x.ok / x.n) : "—"}</td><td className="num">{x.n}</td></tr>)}</tbody></table>
              </details>
            </>
          ) : <p className="muted">Sem respostas com confiança ainda.</p>}
        </section>
      </div>

      <section className="panel" aria-labelledby="h-wk">
        <h2 id="h-wk" className="h-card">Acerto nos exercícios por semana</h2>
        {weekRows.length ? (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Acerto por semana, tabela">
            <table className="data">
              <thead><tr><th scope="col">Semana</th><th scope="col">Física</th><th scope="col">Alemão</th></tr></thead>
              <tbody>
                {h.weeks.map((w, i) => (w.physics.n + w.german.n > 0) && (
                  <tr key={w.week}>
                    <th scope="row">{i === 7 ? "Esta semana" : `Há ${7 - i} ${7 - i === 1 ? "semana" : "semanas"}`}</th>
                    <td className="num">{w.physics.n ? `${pct(w.physics.ok / w.physics.n)} (${w.physics.ok}/${w.physics.n})` : "—"}</td>
                    <td className="num">{w.german.n ? `${pct(w.german.ok / w.german.n)} (${w.german.ok}/${w.german.n})` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">Sem exercícios respondidos nas últimas 8 semanas.</p>}
      </section>

      <section className="panel" aria-labelledby="h-conc">
        <h2 id="h-conc" className="h-card">Conceitos</h2>
        <p id="dim-help" className="muted" style={{ fontSize: "var(--step--1)" }}>
          Cada item conta pelo que exige de você, não pelo formato. Memorização: cartões lembrados na última revisão e itens de recuperação
          (artigo e gênero de palavra solta, plural, formas irregulares; inclui o jogo der, die, das). Compreensão: itens que pedem identificar
          ou explicar uma regra, ou interpretar o contexto. Aplicação: itens de transferência (a regra numa situação nova).
          Em cada item vale a última resposta dada pelo menos um dia depois da anterior. Sólido: {Math.round(DIMENSION_THRESHOLDS.solidRate * 100)}% ou mais
          com evidência suficiente (limites provisórios, ainda sem calibração com os seus dados).
        </p>
        {touched.length > 0 && (
          // telas estreitas (< 600 px): cada conceito vira um bloco com as dimensões em linhas, sem rolagem lateral
          <ul className="concept-blocks narrow-only" aria-label="Conceitos" aria-describedby="dim-help">
            {touched.map((c) => {
              const s = stats.get(c.id);
              const dm = dims[c.id];
              return (
                <li key={c.id}>
                  <p className="cb-name"><strong>{c.name}</strong> <span className="muted">({c.discipline === "german" ? "Alemão" : "Física"})</span></p>
                  <dl className="kv">
                    <dt>Estado</dt><dd>{STATE_LABEL[(states[c.id] ?? "unseen") as MasteryState]}</dd>
                    {DIMENSIONS.map((k) => [
                      <dt key={`t-${k}`}>{DIMENSION_LABEL[k]}</dt>,
                      <dd key={`d-${k}`} className="num">{cell(dm ? dimensionCell(dm[k], k) : "sem evidência")}</dd>,
                    ])}
                    <dt>Acerto</dt><dd className="num">{s?.attempts ? `${pct(s.correct / s.attempts)} (${s.correct}/${s.attempts})` : "—"}</dd>
                    <dt>Revisões</dt><dd className="num">{s?.reviews ?? 0}</dd>
                    <dt>Esquecidas</dt><dd className="num">{s?.lapses ?? 0}</dd>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
        {touched.length ? (
          <div className="table-wrap wide-only" tabIndex={0} role="region" aria-label="Conceitos, tabela" aria-describedby="dim-help">
            <table className="data">
              <thead><tr><th scope="col">Conceito</th><th scope="col">Estado</th>{DIMENSIONS.map((k) => <th scope="col" key={k}>{DIMENSION_LABEL[k]}</th>)}<th scope="col">Acerto</th><th scope="col">Revisões</th><th scope="col">Esquecidas</th></tr></thead>
              <tbody>
                {touched.map((c) => {
                  const s = stats.get(c.id);
                  const dm = dims[c.id];
                  return (
                    <tr key={c.id}>
                      <th scope="row">{c.name} <span className="muted">({c.discipline === "german" ? "Alemão" : "Física"})</span></th>
                      <td>{STATE_LABEL[(states[c.id] ?? "unseen") as MasteryState]}</td>
                      {DIMENSIONS.map((k) => (
                        <td key={k} className="num" title={dm ? describeDimension(k, dm[k]) : undefined}>{cell(dm ? dimensionCell(dm[k], k) : "sem evidência")}</td>
                      ))}
                      <td className="num nowrap">{s?.attempts ? `${pct(s.correct / s.attempts)} (${s.correct}/${s.attempts})` : "—"}</td>
                      <td className="num">{s?.reviews ?? 0}</td>
                      <td className="num">{s?.lapses ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">Nenhum conceito praticado ainda.</p>}
      </section>

      <div className="insight">
        <section className="panel" aria-labelledby="h-ev">
          <h2 id="h-ev" className="h-card">Mudanças de estado</h2>
          {h.events.some((e) => e.to !== "exposed") ? (
            <ul className="events">
              {h.events.filter((e) => e.to !== "exposed").map((e, i) => (
                <li key={i}><span>{conceptById(e.conceptId)?.name ?? e.conceptId}: {e.from ? STATE_LABEL[e.from as MasteryState] : "novo"} para <strong>{STATE_LABEL[e.to as MasteryState]}</strong></span><span className="muted num">{fmt(e.at)}</span></li>
              ))}
            </ul>
          ) : <p className="muted">As mudanças (em prática, dominado, retido) aparecem aqui conforme você avança.</p>}
        </section>
        <section className="panel" aria-labelledby="h-ref">
          <h2 id="h-ref" className="h-card">Autoavaliações</h2>
          {refl.length ? (
            <ul className="events">
              {refl.map((r, i) => (
                <li key={i} className="refl"><span><strong>{lessonById(r.lesson_id)?.title ?? r.lesson_id}</strong> · {RATING[r.self_rating]}<br />{r.text}</span><span className="muted num">{fmt(r.created_at)}</span></li>
              ))}
            </ul>
          ) : <p className="muted">Ao concluir uma lição, escreva em poucas linhas o que entendeu. Fica registrado aqui.</p>}
        </section>
      </div>
    </div>
  );
}
