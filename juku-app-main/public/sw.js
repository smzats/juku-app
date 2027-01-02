self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let title = 'Y-Log';
  let body = '新しいお知らせがあります。';
  let url = '/guardian';
  let tag = 'ylog-push';
  try {
    const payload = event.data ? event.data.json() : {};
    if (payload && typeof payload === 'object') {
      if (typeof payload.title === 'string' && payload.title.trim()) title = payload.title.trim();
      if (typeof payload.body === 'string' && payload.body.trim()) body = payload.body.trim();
      if (typeof payload.url === 'string' && payload.url.trim()) url = payload.url.trim();
      if (typeof payload.tag === 'string' && payload.tag.trim()) tag = payload.tag.trim();
    }
  } catch {
    // Keep the generic fallback when the payload is not JSON.
  }
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    icon: '/logo.png',
    badge: '/logo.png',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/guardian';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      try {
        const clientUrl = new URL(client.url);
        if (clientUrl.origin === self.location.origin && clientUrl.pathname.startsWith('/guardian')) {
          await client.focus();
          return;
        }
      } catch {
        // Ignore malformed client URLs and keep looking.
      }
    }
    await self.clients.openWindow(target);
  })());
});
