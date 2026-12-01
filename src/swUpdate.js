// Reload into a fresh deploy (same approach as Coin/WorkLog): the new service
// worker takes control, then the page swaps to the new bundle — unless
// something's in progress (a dialog, a live workout), in which case it waits
// until the app is next hidden.
const RELOAD_KEY = 'il_sw_reloaded_at'

export function initUpdateReload({ isBusy }) {
  if (!('serviceWorker' in navigator)) return
  let hadController = !!navigator.serviceWorker.controller
  let pending = false
  const reload = () => {
    try {
      if (Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) || 0) < 60_000) return
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    } catch {}
    location.reload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return }
    if (isBusy()) { pending = true; return }
    reload()
  })
  // An iPhone home-screen app is resumed, not reloaded, so the hourly check
  // alone left it on an old version for days. Also check each time it comes
  // back on screen (at most every 5 min); the new version then loads at once.
  let lastCheck = 0
  const check = () => {
    if (Date.now() - lastCheck < 5 * 60 * 1000) return
    lastCheck = Date.now()
    navigator.serviceWorker.getRegistration().then(reg => reg?.update()).catch(() => {})
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') return check()
    if (pending && !isBusy()) reload()
  })
  window.addEventListener('focus', check)
  check()
  setInterval(() => { lastCheck = 0; check() }, 60 * 60 * 1000)
}
