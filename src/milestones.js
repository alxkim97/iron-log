// Body-weight milestones for the main Smith lifts: estimated max ÷ body
// weight, in steps. The steps are this app's own goals, NOT population
// standards (strengthlevel.com's terms forbid reusing theirs).
export const MILESTONES = {
  'smith bench press': [0.5, 0.75, 1, 1.25, 1.5],
  'smith incline bench': [0.5, 0.65, 0.8, 0.95, 1.1],
  'close-grip bench press': [0.5, 0.65, 0.8, 0.95, 1.1],
  'smith overhead press': [0.4, 0.55, 0.7, 0.85, 1],
  'smith squat': [0.75, 1, 1.25, 1.5, 1.75],
  'hip thrust (smith machine)': [1, 1.25, 1.5, 1.75, 2],
}
const REPS = 8, PLATE = 5 // the next step is also shown as a set of 8 on a Smith bar

// → { steps, ratio, reached, next: { x, kg, set, reps } | null } or null
export function milestoneFor(name, e1rm, bw) {
  const steps = MILESTONES[String(name || '').trim().toLowerCase()]
  if (!steps || !(e1rm > 0) || !(bw > 0)) return null
  const reached = steps.filter(x => e1rm >= x * bw - 1e-9).length
  const x = steps[reached]
  const kg = x && x * bw
  return {
    steps, ratio: e1rm / bw, reached,
    next: x ? { x, kg: Math.ceil(kg * 2 - 1e-9) / 2, set: Math.ceil(kg / (1 + REPS / 30) / PLATE - 1e-9) * PLATE, reps: REPS } : null,
  }
}
