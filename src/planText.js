// A workout plan as plain text, for the phone's share menu or the clipboard.
import { fmtKg } from './model.js'

// rows: { name, sets, reps, kg, ss } (reps as text, kg 0/null = left out).
export function planText({ title, date, minutes, note = '', rows }) {
  const line = r => {
    const what = [r.sets ? `${r.sets} × ${r.reps || '?'}` : r.reps, r.kg ? `${fmtKg(r.kg)} kg` : ''].filter(Boolean).join(', ')
    return `${r.ss ? `${r.ss} ` : ''}${r.name}${what ? `: ${what}` : ''}`
  }
  return [
    `${title} · ${date}${minutes ? ` · about ${minutes} min` : ''}`,
    ...(note ? [note] : []),
    '',
    ...rows.map(line),
    ...(rows.some(r => r.ss) ? ['', 'Same letter = superset: one set of each, then rest.'] : []),
  ].join('\n')
}
