// Vercel function: send "Rest over" as a Web Push when a rest timer ends, so
// it reaches a locked iPhone (the web app itself is frozen once it's off screen).
//
// GET  → { key } the public VAPID key the app subscribes with.
// POST { sub, restId } with the user's Supabase access token → 202 at once;
//      the function then keeps running (waitUntil, max 300 s on Hobby) and
//      watches the user's iron_rest_timer row: skip clears it, ±15 s moves
//      ends_at, a new rest replaces rest_id. It pushes only if the row still
//      names this rest when ends_at arrives.
//
// Env (Vercel → Settings → Environment Variables): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.
import webpush from 'web-push'
import { waitUntil } from '@vercel/functions'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../src/config.js'

const LIMIT_MS = 285_000 // stay inside the 300 s function limit
const sleep = ms => new Promise(r => setTimeout(r, ms))

export default async function handler(req, res) {
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY
  if (req.method === 'GET') return res.status(pub ? 200 : 503).json({ key: pub || null })
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST' })
  if (!pub || !priv) return res.status(503).json({ error: 'Push keys are not set on Vercel yet' })

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  const { sub, restId } = req.body || {}
  if (!token || !sub?.endpoint || !restId) return res.status(400).json({ error: 'Missing token, subscription or rest id' })

  // Only signed-in Iron Log users can use this.
  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` }
  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers })
  if (!who.ok) return res.status(401).json({ error: 'Not signed in' })
  const user = await who.json()

  const rowUrl = `${SUPABASE_URL}/rest/v1/iron_rest_timer?user_id=eq.${encodeURIComponent(user.id)}&select=rest_id,ends_at`
  const readRow = async () => {
    const r = await fetch(rowUrl, { headers })
    if (!r.ok) throw new Error(`iron_rest_timer read failed (${r.status})`)
    return (await r.json())[0] || null
  }
  const first = await readRow().catch(e => ({ error: e.message }))
  if (first?.error) return res.status(500).json({ error: first.error })
  if (!first || first.rest_id !== restId || !first.ends_at) return res.status(409).json({ error: 'Rest not found' })

  res.status(202).json({ ok: true })
  waitUntil((async () => {
    const started = Date.now()
    for (;;) {
      if (Date.now() - started > LIMIT_MS) return
      const row = await readRow().catch(() => null)
      if (!row || row.rest_id !== restId || !row.ends_at) return // skipped or replaced
      const left = new Date(row.ends_at).getTime() - Date.now()
      if (left <= 250) break
      await sleep(Math.min(left - 150, 3000)) // re-check every 3 s for ±15 s / skip
    }
    webpush.setVapidDetails(`https://${req.headers.host}`, pub, priv)
    try {
      await webpush.sendNotification(sub, JSON.stringify({ title: 'Rest over', body: 'Time for your next set', tag: 'iron-rest' }), { TTL: 60, urgency: 'high' })
    } catch (e) {
      console.error('push failed', e.statusCode, e.body)
    }
  })())
}
