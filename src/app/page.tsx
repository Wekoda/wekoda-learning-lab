import Link from "next/link";
import { catalog, conceptById, db, LAB, learnableLessons } from "../lib/data";
import { dashboard, getSettings, masteredLast7Days } from "../db/progress";
import { Legend, TrackLine } from "../components/Track";
import { RetentionChart } from "../components/RetentionChart";
import { focusConcept, nextUnlock } from "../lib/plan";
import { coach } from "../lib/coach";
import { Recommendations } from "../components/Recommendations";

function greeting(d: Date) {
  const h = d.getHours();
  const who = process.env.WEKODA_USER_NAME ? `, ${process.env.WEKODA_USER_NAME}` : "";
  return (h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite") + who;
}

export default function Painel() {
  const now = new Date();
  const d = dashboard(db(), now);
  const { recs, states, statuses, queue } = coach(now);
  // o número de hoje respeita o limite diário (o que passar dele fica para amanhã)
  const todayN = queue.cards.length;
  const todayBy = (disc: "physics" | "german") => queue.cards.filter((c) => c.discipline === disc).length;
  const later = Math.max(0, queue.dueTotal - todayN);
  const settings = getSettings(db());
  // só conta o que continua dominado hoje (um lapso depois tira da meta)
  const masteredWeek = masteredLast7Days(db(), now).filter((c) => states[c] === "mastered" || states[c] === "retained").length;
  const { tracks } = catalog();
  const lessons = learnableLessons(); // só publicadas entram no fluxo de estudo
  const cont = (d.lastLesson && d.lastLesson.status !== "completed" && lessons.find((l) => l.id === d.lastLesson!.lessonId)) || lessons.find((l) => statuses[l.id] !== "completed");
  const contSection = cont && d.lastLesson?.lessonId === cont.id ? cont.sections.find((s) => s.id === d.lastLesson!.sectionId) : undefined;
  const pct = Math.min(1, d.minutesToday / d.goalMinutes);
  const C = 2 * Math.PI * 38;
  const studied = d.week.filter((w) => w.studied).length;
  const date = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{greeting(now)}</h1>
          <p>{date.charAt(0).toUpperCase() + date.slice(1)}. {todayN ? "Comece pelas revisões, depois continue a lição." : "Sem revisões pendentes: continue a lição."}</p>
        </div>
      </div>

      <div className="today">
        <div className="panel">
          <h2 className="h-card">Revisões de hoje</h2>
          <p className="big num">{todayN}</p>
          <p className="split"><span><b className="num">{todayBy("physics")}</b> de física</span><span><b className="num">{todayBy("german")}</b> de alemão</span></p>
          {later > 0 && <p className="muted">{later} {later === 1 ? "cartão vencido fica" : "cartões vencidos ficam"} para amanhã (limite de {queue.cap} por dia).</p>}
          {todayN ? <Link className="btn btn-quiet" href="/revisoes" style={{ marginTop: "auto" }}>Revisar agora</Link> : <p className="muted" style={{ marginTop: "auto" }}>Os cartões entram aqui quando você conclui uma lição.</p>}
        </div>
        {cont ? (
          <div className={`panel ${LAB[cont.discipline].cls}`}>
            <h2 className="h-card">{statuses[cont.id] ? "Continuar de onde parou" : "Comece por aqui"}</h2>
            <p className="muted">{LAB[cont.discipline].name} · {cont.estimatedMinutes} min</p>
            <p style={{ fontWeight: 650, fontSize: "var(--step-1)" }}>{cont.title}</p>
            {contSection && <p className="muted">Última seção: {contSection.title}.</p>}
            <Link className={`btn ${cont.discipline === "physics" ? "btn-phys" : "btn-deu"}`} href={`/licao/${cont.id}${contSection ? `#${contSection.id}` : ""}`} style={{ marginTop: "auto" }}>
              {statuses[cont.id] ? "Continuar a lição" : "Abrir a lição"}
            </Link>
          </div>
        ) : lessons.length === 0 ? (
          <div className="panel"><h2 className="h-card">Nenhuma lição publicada ainda</h2>
            <p className="muted">As lições em construção aparecem no catálogo de <Link href="/fisica">Física</Link> e de <Link href="/alemao">Alemão</Link>, mas só entram no estudo depois de publicadas.</p></div>
        ) : (
          <div className="panel"><h2 className="h-card">Todas as lições concluídas</h2><p className="muted">Mantenha as revisões em dia; novas lições entram na trilha quando forem publicadas.</p></div>
        )}
        <div className="panel">
          <h2 className="h-card">Meta do dia</h2>
          <div className="goal">
            <svg className="ring" viewBox="0 0 92 92" role="meter" aria-valuemin={0} aria-valuemax={d.goalMinutes} aria-valuenow={d.minutesToday} aria-label={`Minutos de prática hoje: ${d.minutesToday} de ${d.goalMinutes}`}>
              <circle className="bg" cx="46" cy="46" r="38" />
              <circle className="fg" cx="46" cy="46" r="38" strokeDasharray={C.toFixed(1)} strokeDashoffset={(C * (1 - pct)).toFixed(1)} />
            </svg>
            <p><span className="goal-num num">{d.minutesToday}</span> <span className="muted">de {d.goalMinutes} min de prática</span><br />
              <span className="muted" style={{ fontSize: "var(--step--1)" }}>{pct >= 1 ? "Meta de hoje cumprida." : "Conta só o tempo respondendo exercícios e revisões."}</span></p>
          </div>
          <ol className="week" aria-label={`Últimos 7 dias: estudou em ${studied}. Meta da semana: 5 dias.`}>
            {d.week.map((w, i) => (
              <li key={i} className={`${w.studied ? "on" : ""}${w.today ? " today" : ""}`}><i aria-hidden="true">{w.studied ? "✓" : ""}</i><span aria-hidden="true">{w.label}</span><span className="visually-hidden">{w.full}: {w.studied ? "estudou" : "não estudou"}</span></li>
            ))}
          </ol>
          <p className="split"><span><b className="num">{studied}</b> de 7 dias{studied >= 5 ? " · meta da semana cumprida" : " · meta: 5"}</span></p>
          <p className="split"><span><b className="num">{masteredWeek}</b> de {settings.conceptsPerWeek} {settings.conceptsPerWeek === 1 ? "conceito dominado" : "conceitos dominados"} nos últimos 7 dias</span></p>
        </div>
      </div>

      <section className="panel" aria-labelledby="h-recs">
        <div className="track-head"><h2 id="h-recs" className="h-card">Recomendado agora</h2><Link href="/hoje">Ver o plano de hoje</Link></div>
        <Recommendations recs={recs} limit={3} headingId="h-recs" />
      </section>

      <div className="labs">
        {tracks.map((t) => {
          const lab = t.discipline === "physics" ? "lab-phys" : "lab-deu";
          const done = t.concepts.filter((c) => ["mastered", "retained"].includes(states[c.id] ?? "")).length;
          const focus = focusConcept(t, lessons, states);
          const unlock = nextUnlock(t, focus);
          return (
            <article key={t.id} className={`panel lab-card ${lab} track`} aria-labelledby={`h-trk-${t.id}`}>
              <div className="track-head">
                <h2 id={`h-trk-${t.id}`} className="h-card"><Link href={`/${LAB[t.discipline].slug}`}>{t.title}</Link></h2>
                <span className="muted num">{done} de {t.concepts.length} conceitos dominados</span>
              </div>
              <TrackLine track={t} states={states} current={focus} />
              {unlock && (
                <p className="next-unlock">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                  Domine {unlock.focus} para abrir {unlock.next}.
                </p>
              )}
            </article>
          );
        })}
        <Legend />
      </div>

      <div className="insight">
        <section className="panel chart" aria-labelledby="h-ret">
          <div className="track-head"><h2 id="h-ret" className="h-card">Retenção nas revisões</h2><span className="muted">últimas 8 semanas · meta {Math.round(settings.desiredRetention * 100)}%</span></div>
          <RetentionChart data={d.retention} target={settings.desiredRetention} />
        </section>
        <section className="panel" aria-labelledby="h-weak">
          <h2 id="h-weak" className="h-card">Precisa de reforço</h2>
          <p className="muted" style={{ fontSize: "var(--step--1)", marginTop: 4 }}>Conceitos com mais erros ou esquecimentos nas últimas 2 semanas</p>
          {d.weak.length ? (
            <ul className="weak">
              {d.weak.map((w) => {
                const c = conceptById(w.conceptId);
                const lab = c?.discipline === "german" ? "lab-deu" : "lab-phys";
                return (
                  <li key={w.conceptId} className={lab}>
                    <span>{c?.name ?? w.conceptId}<br /><span className="muted" style={{ fontSize: "var(--step--1)" }}>
                      {[w.errors ? `${w.errors} erro${w.errors > 1 ? "s" : ""} em ${w.attempts} tentativa${w.attempts > 1 ? "s" : ""}` : "", w.lapses ? `${w.lapses} esquecimento${w.lapses > 1 ? "s" : ""} na revisão` : ""].filter(Boolean).join(" · ")}
                    </span></span>
                    <span className="tag">{c?.discipline === "german" ? "Alemão" : "Física"}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted" style={{ marginTop: 12 }}>Nada por aqui ainda. Os erros dos exercícios e das revisões aparecem nesta lista.</p>
          )}
        </section>
      </div>
    </div>
  );
}
