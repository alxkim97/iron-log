// How hard a whole workout felt, asked once when you finish (and editable in
// History). Stored on the session as effort 1–5. The next Start offers to go
// easier after an all-out day.
export const EFFORT = [
  { n: 1, label: 'Easy', hint: 'Could have done a lot more' },
  { n: 2, label: 'Moderate', hint: 'Several reps left in every set' },
  { n: 3, label: 'Solid', hint: '2–3 reps left' },
  { n: 4, label: 'Hard', hint: '1 rep left, maybe' },
  { n: 5, label: 'All-out', hint: 'Nothing left' },
]
export const effortLabel = n => EFFORT[n - 1]?.label || ''

export function effortPicker(current, name = 'eff') {
  return `<div class="eff-row" role="group" aria-label="How hard was it">${EFFORT.map(e => `
    <button type="button" class="eff-btn${current === e.n ? ' on' : ''}" data-eff="${e.n}" data-eff-group="${name}" title="${e.hint}" style="--i:${e.n}">
      <b>${e.n}</b><span>${e.label}</span>
    </button>`).join('')}</div>`
}
