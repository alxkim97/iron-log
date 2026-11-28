// Imported by the generated service worker (vite.config.js → workbox.importScripts).
// Shows the "Rest over" push from api/rest-push.js, even while the app is closed.
self.addEventListener('push', event => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch {}
  event.waitUntil(self.registration.showNotification(d.title || 'Rest over', {
    body: d.body || 'Time for your next set',
    tag: d.tag || 'iron-rest',
    renotify: true,
    silent: false,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    vibrate: [400, 150, 400, 150, 600],
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list[0]
    return open ? open.focus() : self.clients.openWindow('./')
  }))
})
