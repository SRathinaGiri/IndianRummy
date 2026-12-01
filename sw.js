// Retires the old Indian Rummy PWA that used to live at this address.
// Browsers that installed it check this file for updates; this version clears the old game's
// cache and unregisters itself, so the site shows the download page. The old game itself
// lives on, with its own service worker, in legacy/.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('rummy-game-cache-')).map(k => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach(client => client.navigate(client.url));
  })());
});
