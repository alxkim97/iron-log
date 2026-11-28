import { simulateWeek, MUSCLES, TARGET, FLOOR } from './weekPlanner.mjs'
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const scenarios = {
  now: { planned: 4, days: [{ day: 0, minutes: 25 }, { day: 2, minutes: 30 }, { day: 4, minutes: 20 }, { day: 6, minutes: 25 }] },
  goal: { planned: 4, days: [{ day: 0, minutes: 50 }, { day: 2, minutes: 45 }, { day: 4, minutes: 60 }, { day: 6, minutes: 50 }] },
  messy: { planned: 4, days: [{ day: 1, minutes: 30 }, { day: 5, minutes: 45 }] },
}
const out = {}
for (const [k, s] of Object.entries(scenarios)) {
  const { log, done } = simulateWeek(s.days, s.planned)
  console.log(`\n=== ${k} (planned ${s.planned}) ===`)
  for (const l of log) {
    console.log(`${DAYS[l.day]} ${l.minutes}→${l.minutes} min est ${l.minutes}`)
    console.log(`  ${DAYS[l.day]} budget ${s.days.find(d => d.day === l.day).minutes} min, est ${l.minutes} min, ${l.exercises.reduce((a, e) => a + e.sets, 0)} sets`)
    for (const b of l.blocks) console.log('   ' + b.map(e => `${e.name} ${e.sets}×${e.reps}${e.anchor ? ' [A]' : ''}`).join('  +  '))
  }
  console.log('  week:', MUSCLES.map(m => `${m} ${Math.round(done[m] * 10) / 10}/${TARGET[m]}${done[m] < FLOOR[m] ? '!' : ''}`).join(' · '))
  out[k] = { planned: s.planned, sessions: log.map(l => ({ day: DAYS[l.day], budget: s.days.find(d => d.day === l.day).minutes, est: l.minutes, sets: l.exercises.reduce((a, e) => a + e.sets, 0), blocks: l.blocks.map(b => b.map(e => ({ name: e.name, sets: e.sets, reps: e.reps, anchor: e.anchor }))) })), done }
}


import('fs').then(fs => fs.writeFileSync(new URL('./out.json', import.meta.url), JSON.stringify(out)))
