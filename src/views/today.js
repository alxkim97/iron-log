import { esc, icon } from '../ui.js'
import { state, sortedSessions, sessionVol, weekStreak, latestBw, sessionsBetween, holiday, todaysHoliday, activeGym, plannedPerWeek } from '../store.js'
import { today, weekStart, addDays, longDate, clock } from '../dates.js'
import { fmtVol, fmtKg, programColor } from '../model.js'
import { liveSummary } from '../workout.js'
import { weekStrip, weekChart } from '../components.js'
import { lineChart } from '../charts.js'
import { checkinCard } from './body.js'

function hero() {
  const t = today()
  const doneToday = sortedSessions().filter(s => s.date === t)
  const live = liveSummary()
  const away = holiday().on
  let h, sub, actions, color = 'var(--accent)'
  if (live) {
    h = 'Workout in progress'
    sub = `${esc(live.title)} · <span class="wk-clock">${clock((Date.now() - live.startedAt) / 1000)}</span> · ${live.sets} sets logged`
    actions = `<button class="btn hero-btn" data-act="resume">${icon('play', 18)} Resume</button>`
  } else if (doneToday.length) {
    const s = doneToday[0]
    color = programColor(s.program)
    h = 'Done for today 💪'
    sub = `${esc(s.program)} · ${s.duration ? `${s.duration} min · ` : ''}${esc(fmtVol(sessionVol(s)))}`
    actions = `<button class="btn hero-btn" data-act="session" data-id="${esc(s.id)}">View</button><button class="btn hero-ghost" data-act="time-sheet">Train again</button>`
  } else if (away) {
    const plan = todaysHoliday()
    h = `${icon('sun', 26)} Holiday mode`
    sub = `${holiday().minutes}-min maintenance · ${esc(plan.map(e => e.name).join(' · '))}`
    actions = `<button class="btn hero-btn" data-act="holiday-start">${icon('play', 18)} Start holiday workout</button><button class="btn hero-ghost" data-act="holiday-off">I'm back — turn off</button>`
  } else {
    // Today's plan decides the workout (v2.11): every day is a training day.
    color = programColor('Full')
    h = 'Ready to train'
    sub = 'Pick your time. The app builds the workout.'
    actions = `<button class="btn hero-btn" data-act="time-sheet">${icon('play', 18)} Start</button>`
  }
  const ws = weekStart(t)
  const week = sessionsBetween(ws, addDays(ws, 6))
  // Holiday: 2–3 short sessions a week is enough to hold on to muscle.
  const planned = away ? 3 : plannedPerWeek()
  const bw = latestBw()
  const streak = weekStreak()
  return `
    <section class="hero" style="--hc:${color}">
      <div class="hero-text">
        <p class="hero-date">${esc(longDate(t))}${activeGym() ? ` · ${esc(activeGym().name)}` : ''}</p>
        <h1>${h}</h1>
        <p class="hero-sub">${sub}</p>
        <div class="hero-actions">${actions}</div>
      </div>
      <div class="stats">
        <div class="stat"><b>${week.length}<small>/${planned}</small></b><span>week</span></div>
        <div class="stat"><b>${streak}</b><span title="Weeks in a row">streak</span></div>
        <div class="stat"><b>${unit(fmtVol(week.reduce((a, s) => a + sessionVol(s), 0)))}</b><span>volume</span></div>
        <div class="stat"><b>${bw ? `${esc(fmtKg(bw.weight))}<small> kg</small>` : '—'}</b><span>weight</span></div>
      </div>
    </section>`
}

const unit = txt => { const [n, u] = txt.split(' '); return `${esc(n)}<small> ${esc(u || '')}</small>` }

function bwCard() {
  const pts = [...state.bwLog].filter(b => b.date >= addDays(today(), -90)).sort((a, b) => a.date.localeCompare(b.date)).map(b => ({ x: b.date, y: b.weight, tip: `${fmtKg(b.weight)} kg` }))
  const bw = latestBw()
  const first = pts[0]
  const delta = bw && first && first.x !== bw.date ? Math.round((bw.weight - first.y) * 10) / 10 : null
  const goal = state.prefs.goalWeight
  const left = goal && bw ? Math.round((goal - bw.weight) * 10) / 10 : null
  const goalLine = state.ui.goalEdit
    ? `<form class="bw-add bw-goal-form" data-form="goalwt">
        <input name="g" inputmode="decimal" placeholder="Goal weight, kg" value="${goal ? esc(fmtKg(goal)) : ''}" autocomplete="off" aria-label="Goal weight in kg">
        <button class="btn soft" type="submit">Save</button>
      </form>`
    : `<button class="bw-goal" data-act="goal-edit">${goal
        ? `${icon('target', 14)} Goal <b>${esc(fmtKg(goal))} kg</b>${left == null ? '' : left === 0 ? ' · reached' : ` · ${left > 0 ? '+' : ''}${left} kg to go`}`
        : `${icon('target', 14)} Set a goal weight`}</button>`
  return `
    <section class="card">
      <header class="card-head"><h2>${icon('scale', 18)} Body weight</h2><button class="btn small ghost" data-act="nav" data-view="body">All ${icon('right', 14)}</button></header>
      ${bw ? `<p class="big-num">${esc(fmtKg(bw.weight))}<small> kg</small>${delta != null ? `<span class="delta ${(goal && bw && goal > bw.weight ? delta >= 0 : delta <= 0) ? 'down' : 'up'}">${delta > 0 ? '+' : ''}${delta} kg in 90 days</span>` : ''}</p>` : ''}
      ${goalLine}
      ${pts.length >= 2 ? lineChart([{ label: 'Body weight', color: 'var(--chart-1)', points: pts }, ...(goal ? [{ label: 'Goal', color: 'var(--text3)', dashed: true, points: [{ x: pts[0].x, y: goal, tip: `Goal ${fmtKg(goal)} kg` }, { x: pts[pts.length - 1].x, y: goal, tip: `Goal ${fmtKg(goal)} kg` }] }] : [])], { height: 110, unit: ' kg' }) : ''}
      <form class="bw-add" data-form="bw">
        <input name="w" inputmode="decimal" placeholder="Today's weight, kg" autocomplete="off" aria-label="Body weight in kg">
        <button class="btn soft" type="submit">Log</button>
      </form>
    </section>`
}

export function renderToday({ isPhone }) {
  const left = `
    <section class="card">
      <header class="card-head"><h2>${icon('calendar', 18)} This week</h2></header>
      ${weekStrip()}
    </section>
    <section class="card">
      <header class="card-head"><h2>${icon('zap', 18)} This week's sets</h2></header>
      ${holiday().on ? '<p class="muted small">Holiday mode — maintenance only needs about a third of these targets, so low bars are fine this week.</p>' : ''}
      ${weekChart()}
    </section>`
  const right = `
    ${checkinCard({ compact: true })}
    ${bwCard()}`
  return `
    ${hero()}
    <div class="today-grid">
      <div class="col">${left}</div>
      <div class="col">${right}</div>
    </div>`
}
