// Tap a muscle on Today's body map: this week against its goal, the exercises
// behind it, and a short warm-up + stretch.
import { openModal, esc, icon } from './ui.js'
import { muscles, muscleSets, weekTargets, sessionsBetween, exerciseIndex, lastTrained } from './store.js'
import { today, weekStart, agoDays } from './dates.js'
import { round1 } from './model.js'
import { exIcon } from './bodymap.js'
import { openGuide } from './guideview.js'
import { warmupFor, stretchFor } from './warmups.js'

const MORE = 5

export const movesBlock = (title, list) => list.length
  ? `<div class="mv"><p class="field-label">${title}</p><ul>${list.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''

export function openMuscle(m) {
  const t = today(), ws = weekStart(t)
  const total = round1(muscleSets(ws, t)[m] || 0), goal = weekTargets()[m] || 0
  const left = round1(Math.max(0, goal - total))
  const last = lastTrained()[m]

  // This week's sets, exercise by exercise (secondary counts half).
  const did = new Map()
  for (const s of sessionsBetween(ws, t)) for (const e of s.exercises) {
    const mu = muscles(e.name)
    const w = mu.primary === m ? 1 : mu.secondary.includes(m) ? 0.5 : 0
    const n = e.sets.filter(x => x.type !== 'warmup').length * w
    if (n) did.set(e.name, (did.get(e.name) || 0) + n)
  }
  const doneRows = [...did].sort((a, b) => b[1] - a[1])
  const more = [...exerciseIndex().values()]
    .filter(h => muscles(h.name).primary === m && !did.has(h.name))
    .sort((a, b) => b.entries.at(-1).date.localeCompare(a.entries.at(-1).date)).slice(0, MORE)
  const row = (name, right) => `<button type="button" class="ms-row" data-ms="${esc(name)}">${exIcon(muscles(name))}<span>${esc(name)}</span><em>${esc(right)}</em></button>`

  const sheet = openModal(`
    <header class="modal-head"><div><p class="eyebrow">${last ? `Last trained ${esc(agoDays(last).toLowerCase())}` : 'Not trained yet'}</p><h2>${esc(m)}</h2></div><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body ms">
      <div class="ms-top${goal && !left ? ' met' : ''}"><b>${total}</b><span>of ${goal} sets this week</span><em>${left ? `${left} to go` : 'Goal reached'}</em></div>
      ${doneRows.length ? `<div><p class="field-label">Done this week</p>${doneRows.map(([n, v]) => row(n, `${round1(v)} ${v === 1 ? 'set' : 'sets'}`)).join('')}</div>` : ''}
      ${more.length ? `<div><p class="field-label">${doneRows.length ? 'More for' : 'Exercises for'} ${esc(m.toLowerCase())}</p>${more.map(h => row(h.name, agoDays(h.entries.at(-1).date))).join('')}</div>` : ''}
      ${movesBlock('Warm-up', warmupFor(m))}
      ${movesBlock('Stretch', stretchFor(m))}
    </div>`, { cls: 'small' })
  sheet.el.addEventListener('click', e => {
    const b = e.target.closest('[data-ms]')
    if (b) openGuide(b.dataset.ms)
  })
}
