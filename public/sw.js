/* F5 System: só notificações push. Não guarda páginas em cache (o app sempre abre a versão publicada). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let n = {};
  try { n = event.data ? event.data.json() : {}; } catch (e) { n = {}; }
  // O iPhone exige que todo push mostre uma notificação
  // vibração própria por tipo (Android; o iPhone usa o som e a vibração do sistema)
  const type = (n.data && n.data.type) || '';
  const vibrate = type === 'message' ? [250, 120, 250] : type === 'new_opportunity' ? [150, 80, 150, 80, 400] : ['task', 'appointment', 'visit_tasting'].includes(type) ? [600, 200, 600] : [200];
  event.waitUntil(self.registration.showNotification(n.title || 'F5 System', {
    vibrate: vibrate,
    silent: false,
    body: n.body || '',
    tag: n.tag || undefined,
    renotify: Boolean(n.tag),
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: n.data || {},
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(w => new URL(w.url).origin === self.location.origin);
    if (open) {
      await open.focus().catch(() => undefined);
      open.postMessage({ type: 'f5-push-open', data });
      return;
    }
    await self.clients.openWindow(data.type ? '/?push=' + encodeURIComponent(JSON.stringify(data)) : '/');
  })());
});
