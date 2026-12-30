// Keeps the app working offline. Change VERSION whenever a file below changes.
const VERSION = 'oh-right-5';
const FILES = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/keyboard.js', 'js/store.js', 'js/valid.js', 'js/sync.js', 'js/notify.js', 'js/parse.js', 'js/dates.js', 'js/todos.js', 'js/vcard.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('oh-right-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return; // GitHub calls are never cached
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});

// Notifications from the daily job. iPhones cancel notifications for apps that receive one and show nothing.
self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json().notification || {}; } catch { /* shown as a plain reminder */ }
  e.waitUntil(self.registration.showNotification(n.title || 'Oh Right!', { body: n.body || 'Open the app to see your day.', icon: 'icons/icon-192.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
    if (!open.length) return self.clients.openWindow('./');
    await open[0].navigate('./#/').catch(() => {});
    return open[0].focus();
  }));
});
