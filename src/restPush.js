// "Rest over" on a locked iPhone. The page can't wake itself up, so a rest
// that starts here writes its end time to iron_rest_timer and asks
// api/rest-push.js to send a Web Push when it ends. Skip / ±15 s update the
// row; the function re-reads it before sending. Phone (https) only — the PC
// app keeps running in the background and uses a normal notification.
import { supa, getSession } from './data.js'

const API = '/api/rest-push'

export const REST_PUSH_SQL = `-- Iron Log v2.6.2: rest-over push. One row per user: the rest that's running.
create table if not exists public.iron_rest_timer (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  rest_id text,
  ends_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.iron_rest_timer enable row level security;
drop policy if exists "own row" on public.iron_rest_timer;
create policy "own row" on public.iron_rest_timer for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());`

export const pushSupported = () =>
  location.protocol === 'https:' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const b64ToBytes = s => {
  const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(b, c => c.charCodeAt(0))
}

let sub = null
async function subscription() {
  if (sub) return sub
  const reg = await navigator.serviceWorker.ready
  sub = await reg.pushManager.getSubscription()
  if (sub) return sub
  const r = await fetch(API)
  const { key } = await r.json().catch(() => ({}))
  if (!key) throw new Error('Push keys are not set on Vercel yet')
  sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) })
  return sub
}

// Call right after notification permission is granted (inside the tap).
export const enablePush = () => subscription()

async function setRow(restId, endsAt) {
  const s = await getSession()
  if (!s) throw new Error('Signed out')
  const { error } = await supa.from('iron_rest_timer').upsert({
    user_id: s.user.id,
    rest_id: restId,
    ends_at: endsAt ? new Date(endsAt).toISOString() : null,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
}

export async function pushRest(restId, endsAt) {
  await setRow(restId, endsAt)
  const s = await getSession()
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.access_token}` },
    body: JSON.stringify({ sub: (await subscription()).toJSON(), restId }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Push request failed (${res.status})`)
}
export const moveRest = (restId, endsAt) => setRow(restId, endsAt).catch(() => {})
export const cancelRest = () => setRow(null, null).catch(() => {})

// Settings → "Send a test": a 10-second rest. Lock the phone and wait.
export const testPush = () => pushRest('test-' + Date.now().toString(36), Date.now() + 10_000)
