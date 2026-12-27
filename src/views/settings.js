import { pushSupported } from '../restPush.js'
import { esc, icon, seg } from '../ui.js'
import { state, plannedPerWeek, planTargets, gyms } from '../store.js'
import { timeAgo } from '../dates.js'
import { PLAN_MUSCLES, PLAN_TARGETS } from '../planner.js'
import { gymsCard } from './gyms.js'
import { claudeAccessCard } from '../claudeAccess.js'

export const PREFS_SQL = `create table if not exists iron_prefs (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table iron_prefs enable row level security;
drop policy if exists "own row" on iron_prefs;
create policy "own row" on iron_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());`

export const PHOTOS_SQL = `insert into storage.buckets (id, name, public) values ('iron-photos', 'iron-photos', false)
on conflict (id) do nothing;
drop policy if exists "iron photos own" on storage.objects;
create policy "iron photos own" on storage.objects for all to authenticated
  using (bucket_id = 'iron-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'iron-photos' and (storage.foldername(name))[1] = auth.uid()::text);`

export function syncLine() {
  const s = state.sync
  if (s.syncing) return 'Syncing…'
  if (s.pending) return `${s.pending} change${s.pending === 1 ? '' : 's'} waiting to sync${s.error ? ` — ${s.error}` : ''}`
  if (s.error) return `Sync problem: ${s.error}`
  return s.at ? `Synced ${timeAgo(s.at)}` : 'Not synced yet'
}

export function renderSettings({ isPhone }) {
  const d = state.device
  return `
    <div class="settings">
      ${isPhone ? `
        <section class="card">
          <button class="row-link" data-act="nav" data-view="body">${icon('scale', 20)}<span>Body weight &amp; check-ins</span>${icon('right', 18)}</button>
          <button class="row-link" data-act="nav" data-view="exercises">${icon('book', 20)}<span>Exercise library</span>${icon('right', 18)}</button>
        </section>` : ''}

      ${state.prefsCloud ? '' : `
        <section class="card tone-warn">
          <header class="card-head"><h2>${icon('alert', 18)} One-time setup</h2></header>
          <p>Your routine and rest-timer setting are saved on this device only. Run this once in the Supabase SQL editor (lifelog project) so they sync between phone and PC:</p>
          <pre class="sql">${esc(PREFS_SQL)}</pre>
          <div class="row-gap"><button class="btn soft" data-act="copy-sql">Copy SQL</button><button class="btn primary" data-act="reload">I ran it</button></div>
        </section>`}

      ${state.sync.photoError === 'setup' ? `
        <section class="card tone-warn">
          <header class="card-head"><h2>${icon('camera', 18)} Photo storage setup</h2></header>
          <p>Your photos are saved on this device and waiting to upload. Run this once in the Supabase SQL editor (lifelog project):</p>
          <pre class="sql">${esc(PHOTOS_SQL)}</pre>
          <div class="row-gap"><button class="btn soft" data-act="copy-photo-sql">Copy SQL</button><button class="btn primary" data-act="sync">I ran it</button></div>
        </section>` : ''}

      <section class="card">
        <header class="card-head"><h2>${icon('dumbbell', 18)} Training</h2></header>
        <label class="setting-label">Workouts per week</label>
        ${seg('planned', String(plannedPerWeek()), ['2', '3', '4', '5', '6'].map(n => [n, n]))}
        <details class="sql-box"><summary class="muted small">Weekly sets per muscle</summary>
          <div class="target-grid">${PLAN_MUSCLES.map(m => `<label for="pt-${m}"><span>${m}</span><input id="pt-${m}" type="number" min="0" max="30" step="1" inputmode="numeric" data-act="plan-target" data-m="${m}" value="${planTargets()[m] ?? PLAN_TARGETS[m]}"></label>`).join('')}</div>
          <p class="muted small">Helping muscles count half (triceps on bench).</p>
          <button class="btn ghost small" data-act="plan-targets-reset">Reset to defaults</button>
        </details>
      </section>

      <section class="card">
        <header class="card-head"><h2>${icon('timer', 18)} Rest timer</h2></header>
        <label class="setting-label">Main lifts</label>
        ${seg('rest', String(state.prefs.restSecs ?? 90), [['90', '1:30'], ['120', '2:00'], ['150', '2:30'], ['180', '3:00'], ['0', 'Off']])}
        <label class="setting-label">Everything else</label>
        ${seg('rest-short', String(state.prefs.restShort ?? 90), [['60', '1:00'], ['75', '1:15'], ['90', '1:30'], ['120', '2:00'], ['0', 'Off']])}
        <label class="toggle"><input type="checkbox" data-act="notify" ${d.notify ? 'checked' : ''}><span>Alert when rest is over${pushSupported() ? ', even with the app closed' : ''}</span></label>
        ${pushSupported() && d.push ? '<div class="row-gap"><button class="btn soft small" data-act="rest-test">Send a test (10 s)</button></div>' : ''}
        <label class="toggle"><input type="checkbox" data-act="sound" ${d.sound ? 'checked' : ''}><span>Beep in the app</span></label>
        <label class="toggle"><input type="checkbox" data-act="wake" ${d.wake ? 'checked' : ''}><span>Keep screen on while training</span></label>
      </section>

      ${state.ui.showGyms || gyms().length ? gymsCard() : ''}

      ${claudeAccessCard()}

      <section class="card">
        <header class="card-head"><h2>${icon('sync', 18)} Account</h2></header>
        <label class="setting-label">Theme</label>
        ${seg('theme', d.theme, [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}
        <p class="setting-line">${esc(state.session?.user?.email || '')}</p>
        <p class="muted small">${esc(syncLine())} · ${state.sessions.length} sessions</p>
        <div class="row-gap">
          <button class="btn soft" data-act="sync">${icon('sync', 16)} Sync now</button>
          ${window.electronAPI ? `<button class="btn soft" data-act="update">Check for updates</button>` : ''}
          <button class="btn ghost" data-act="signout">${icon('logout', 16)} Sign out</button>
        </div>
        <p class="muted small version">Iron Log v${__APP_VERSION__}${isPhone ? ' · <button class="link-btn small" data-act="nav" data-view="routine">Routine days</button>' : ''}${state.ui.showGyms || gyms().length ? '' : ' · <button class="link-btn small" data-act="show-gyms">Gyms</button>'}</p>
      </section>
    </div>`
}
