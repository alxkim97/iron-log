// Workout photos: shrink on the device, queue the upload (works offline),
// show from the local copy until the private signed URL is available.
import { state, queuePhoto, pendingPhoto } from './store.js'
import { photoUrls } from './data.js'
import { openModal, esc, icon, toast } from './ui.js'
import { longDate } from './dates.js'

const urls = new Map() // path → { url, until }

export function pickPhotos() {
  return new Promise(resolve => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = 'image/*'
    inp.multiple = true
    inp.onchange = () => resolve([...inp.files])
    inp.click()
  })
}

async function shrink(file, max = 1400, q = 0.8) {
  const src = URL.createObjectURL(file)
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', q)
  } finally { URL.revokeObjectURL(src) }
}

// Returns [{ path, at }] for the session; uploads continue in the background.
export async function addPhotos(sessionId) {
  const files = await pickPhotos()
  const out = []
  for (const f of files) {
    try {
      const dataUrl = await shrink(f)
      const path = `${state.session.user.id}/${sessionId}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`
      queuePhoto(path, dataUrl)
      out.push({ path, at: Date.now() })
    } catch { toast(`Couldn't read ${f.name}`) }
  }
  return out
}

const known = path => pendingPhoto(path) || (urls.get(path)?.until > Date.now() ? urls.get(path).url : '')

export const photoImg = (path, cls = 'ph-img', extra = '') =>
  `<img class="${cls}" data-photo="${esc(path)}" src="${esc(known(path))}" alt="" loading="lazy" ${extra}>`

// After any render: fill in images whose URL we don't have yet.
let timer
export function hydratePhotos() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const need = [...new Set([...document.querySelectorAll('img[data-photo]')].filter(i => !i.getAttribute('src')).map(i => i.dataset.photo))]
    if (!need.length) return
    try {
      const got = await photoUrls(need)
      for (const [p, url] of Object.entries(got)) urls.set(p, { url, until: Date.now() + 50 * 60 * 1000 })
      for (const img of document.querySelectorAll('img[data-photo]')) if (!img.getAttribute('src') && urls.has(img.dataset.photo)) img.src = urls.get(img.dataset.photo).url
    } catch {}
  }, 30)
}
new MutationObserver(hydratePhotos).observe(document.documentElement, { childList: true, subtree: true })

export function viewPhotos(photos, start = 0, { date, onOpenSession } = {}) {
  let i = start
  const m = openModal('', { cls: 'photo-view' })
  const draw = () => {
    const p = photos[i]
    m.el.innerHTML = `
      <div class="pv-top">
        <span>${date ? esc(longDate(date)) : ''}${photos.length > 1 ? ` · ${i + 1}/${photos.length}` : ''}</span>
        <div class="row-gap">
          ${onOpenSession ? `<button type="button" class="btn small ghost" data-pv="open">Open session</button>` : ''}
          <button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button>
        </div>
      </div>
      <div class="pv-stage">
        ${photos.length > 1 ? `<button type="button" class="pv-nav prev" data-pv="prev" aria-label="Previous">${icon('left', 28)}</button>` : ''}
        ${photoImg(p.path, 'pv-img')}
        ${photos.length > 1 ? `<button type="button" class="pv-nav next" data-pv="next" aria-label="Next">${icon('right', 28)}</button>` : ''}
      </div>`
  }
  const go = d => { if (photos.length > 1) { i = (i + d + photos.length) % photos.length; draw() } }
  m.el.addEventListener('click', e => {
    const a = e.target.closest('[data-pv]')?.dataset.pv
    if (a === 'prev') go(-1)
    if (a === 'next') go(1)
    if (a === 'open') { m.close(true); onOpenSession() }
  })
  zoomable(m.el, { onSwipe: go, onClose: () => m.close() })
  draw()
}

// Pinch to zoom (1–5×), drag when zoomed, double-tap to zoom in/out. At 1×:
// swipe left/right = next/previous, swipe down = close. The app blocks the
// browser's own pinch zoom (main.js), so the photo viewer does its own.
function zoomable(root, { onSwipe, onClose }) {
  let z = 1, x = 0, y = 0, start = null, lastTap = 0, seen = null
  // A new photo (prev/next redraws the stage) starts at 1×.
  const img = () => { const el = root.querySelector('.pv-img'); if (el !== seen) { seen = el; z = 1; x = 0; y = 0 } return el }
  const apply = (anim = false) => {
    const el = img(); if (!el) return
    el.style.transition = anim ? 'transform .2s ease' : 'none'
    el.style.transform = `translate(${x}px, ${y}px) scale(${z})`
  }
  // Keep the zoomed photo covering the stage instead of drifting off it.
  const clamp = () => {
    const el = img(); if (!el) return
    if (z <= 1.01) { z = 1; x = 0; y = 0; return }
    const w = el.offsetWidth, h = el.offsetHeight
    x = Math.min(0, Math.max(w - w * z, x))
    y = Math.min(0, Math.max(h - h * z, y))
  }
  const local = (t, el) => { const r = el.getBoundingClientRect(); return { px: t.clientX - (r.left - x), py: t.clientY - (r.top - y) } }
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  const zoomAt = (nz, px, py) => { nz = Math.min(5, Math.max(1, nz)); x = px - (px - x) * (nz / z); y = py - (py - y) * (nz / z); z = nz }
  root.addEventListener('touchstart', e => {
    const el = img(); if (!el || !e.target.closest('.pv-stage') || e.target.closest('.pv-nav')) return
    const t = e.touches
    if (t.length === 2) {
      const mid = { clientX: (t[0].clientX + t[1].clientX) / 2, clientY: (t[0].clientY + t[1].clientY) / 2 }
      start = { kind: 'pinch', d: dist(t[0], t[1]), z, x, y, ...local(mid, el) }
    } else if (t.length === 1) {
      start = { kind: 'pan', cx: t[0].clientX, cy: t[0].clientY, x, y, moved: false }
    }
  }, { passive: true })
  root.addEventListener('touchmove', e => {
    if (!start) return
    const t = e.touches
    if (start.kind === 'pinch' && t.length === 2) {
      z = start.z; x = start.x; y = start.y
      zoomAt(start.z * dist(t[0], t[1]) / start.d, start.px, start.py)
      apply()
    } else if (start.kind === 'pan' && t.length === 1) {
      const dx = t[0].clientX - start.cx, dy = t[0].clientY - start.cy
      if (Math.abs(dx) + Math.abs(dy) > 8) start.moved = true
      if (z > 1) { x = start.x + dx; y = start.y + dy; apply() }
      else if (dy > 0 && Math.abs(dy) > Math.abs(dx)) { const el = img(); if (el) { el.style.transition = 'none'; el.style.transform = `translateY(${dy}px)`; el.style.opacity = String(Math.max(.3, 1 - dy / 400)) } }
    }
  }, { passive: true })
  root.addEventListener('touchend', e => {
    if (!start) return
    const s = start, el = img()
    if (e.touches.length) { if (s.kind === 'pinch') start = { kind: 'pan', cx: e.touches[0].clientX, cy: e.touches[0].clientY, x, y, moved: true }; return }
    start = null
    if (el) el.style.opacity = ''
    if (s.kind === 'pan') {
      const ch = e.changedTouches[0], dx = ch.clientX - s.cx, dy = ch.clientY - s.cy
      if (!s.moved) {
        // Double-tap: 2.5× at the finger, or back to 1×.
        const now = Date.now()
        if (now - lastTap < 300 && el) { if (z > 1) { z = 1; x = 0; y = 0 } else zoomAt(2.5, ...Object.values(local(ch, el))) ; clamp(); apply(true); lastTap = 0; return }
        lastTap = now
        return
      }
      if (z <= 1) {
        if (dy > 110 && Math.abs(dy) > Math.abs(dx)) return onClose()
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return onSwipe(dx < 0 ? 1 : -1)
      }
    }
    clamp(); apply(true)
  })
}
