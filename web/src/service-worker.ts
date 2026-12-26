// Built to /service-worker.js. Keeps the app shell for offline use and shows wicket alerts.
const worker = self as unknown as ServiceWorkerGlobalScope;

const cacheName = 'krikbuzz-shell-v1';
const shell = ['/', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png'];

// Asset names contain a content hash, so read the current ones from the page itworker.
async function saveShell(page: Response) {
  const assets = [...(await page.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(([, path]) => path);
  const cache = await caches.open(cacheName);
  const missing = [];
  for (const path of assets) if (!await cache.match(path)) missing.push(path);
  // Save the page only once its assets are stored, so the cached copy always works.
  await cache.addAll(missing);
  await cache.put('/', page);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/assets/') && !assets.includes(pathname)) await cache.delete(request);
  }
}

async function openPage(event: FetchEvent) {
  try {
    const page = await fetch(event.request, { signal: AbortSignal.timeout(5000) });
    // During a deploy or outage the proxy can answer with an error page.
    if (page.status >= 500) throw new Error('Server unavailable');
    if (page.ok && new URL(event.request.url).pathname === '/') event.waitUntil(saveShell(page.clone()).catch(() => undefined));
    return page;
  } catch {
    return await caches.match('/') ?? Response.error();
  }
}

worker.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await saveShell(await fetch('/', { cache: 'no-store' }));
    await (await caches.open(cacheName)).addAll(shell.slice(1));
    await worker.skipWaiting();
  })());
});

worker.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== cacheName) await caches.delete(name);
    await worker.clients.claim();
  })());
});

// Live data under /api is never cached here. The page saves its own score snapshot.
worker.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== worker.location.origin) return;
  if (request.mode === 'navigate' && !url.pathname.startsWith('/api/')) event.respondWith(openPage(event));
  else if (url.pathname.startsWith('/assets/') || shell.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
  }
});

worker.addEventListener('push', (event) => {
  let alert: { title?: string; body?: string } = {};
  try {
    alert = event.data?.json() ?? {};
  } catch {
    // Browsers require a notification for every push, so show the general one.
  }
  const options: NotificationOptions & { renotify: boolean } = {
    body: alert.body ?? 'Open the match for the latest score.',
    icon: '/icon-192.png',
    // One notification per match: a new wicket replaces the last and alerts again.
    tag: 'wicket-demo',
    renotify: true,
  };
  event.waitUntil(worker.registration.showNotification(alert.title ?? 'Wicket!', options));
});

worker.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await worker.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) await open.focus();
    else await worker.clients.openWindow('/');
  })());
});
