const CACHE_VERSION = 'construction-cost-pwa-v6';
const OFFLINE_URL = '/offline.html';
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

function isDevPreviewHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Never intercept connectivity probes or API calls (auth, reports, audio uploads, treasury, etc.)
  if (url.pathname.startsWith('/api/') || url.searchParams.has('ping')) return;

  // Navigation requests must always hit the server for auth/SSR redirects;
  // only fall back to offline.html if the network is unreachable.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match(OFFLINE_URL);
        return (
          cachedOffline ||
          new Response('اتصال اینترنت برقرار نیست.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        );
      })
    );
    return;
  }

  // Never cache Next.js dev chunks on localhost or AI Studio dev/preview hosts
  if (url.pathname.startsWith('/_next/')) {
    if (isDevPreviewHost(url.hostname) || !url.pathname.startsWith('/_next/static/')) {
      return;
    }

    // Network-first for production /_next/static/ bundles so deployments stay coherent
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Cache-first only for PWA icon assets and offline shell
  const isPwaAsset =
    PRECACHE_ASSETS.includes(url.pathname) || url.pathname === '/favicon.ico';

  if (!isPwaAsset) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'گزارش جدید ثبت شد',
    body: 'یک گزارش روزانه جدید برای بررسی شما ثبت شده است.',
    url: '/dashboard?section=admin_reports',
    tag: 'daily-report',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : payload.body,
          url: typeof parsed.url === 'string' && parsed.url.trim() ? parsed.url : payload.url,
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag : payload.tag,
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text && text.trim()) {
          payload.body = text.trim();
        }
      } catch {}
    }
  }

  let safeUrl = '/dashboard?section=admin_reports';
  try {
    const resolved = new URL(payload.url, self.location.origin);
    if (resolved.origin === self.location.origin) {
      safeUrl = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    }
  } catch {}

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      dir: 'rtl',
      lang: 'fa',
      tag: payload.tag,
      renotify: true,
      data: { url: safeUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/dashboard?section=admin_reports';

  let targetUrl = '/dashboard?section=admin_reports';
  let assistantPayload = null;
  try {
    const resolved = new URL(rawUrl, self.location.origin);
    if (resolved.origin === self.location.origin) {
      targetUrl = `${resolved.pathname}${resolved.search}${resolved.hash}`;
      if (resolved.searchParams.get('assistant') === '1') {
        const messageIdRaw = resolved.searchParams.get('messageId');
        const projectIdRaw = resolved.searchParams.get('projectId');
        const tabRaw = resolved.searchParams.get('tab');
        assistantPayload = {
          type: 'OPEN_ASSISTANT',
          messageId: messageIdRaw ? Number(messageIdRaw) || null : null,
          projectId:
            projectIdRaw === 'general'
              ? 'general'
              : projectIdRaw
                ? Number(projectIdRaw) || null
                : null,
          tab:
            tabRaw === 'chat' || tabRaw === 'workflow' || tabRaw === 'library'
              ? tabRaw
              : 'inbox',
        };
      }
    }
  } catch {}

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          try {
            const clientUrl = new URL(client.url);
            if (clientUrl.origin === self.location.origin) {
              if (assistantPayload) {
                client.postMessage(assistantPayload);
              } else {
                client.postMessage({
                  type: 'OPEN_SECTION',
                  section: 'admin_reports',
                });
              }
              if ('focus' in client) {
                return client.focus();
              }
            }
          } catch {}
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
