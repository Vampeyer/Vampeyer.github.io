// Streampal Service Worker — versioned caching + DBlockbuster peer-to-peer streaming

const CACHE_VERSION = 'v1.0.0';
const STATIC_CACHE = 'streampal-static-' + CACHE_VERSION;
const IMAGE_CACHE = 'streampal-images-' + CACHE_VERSION;
const API_CACHE = 'streampal-api-' + CACHE_VERSION;
const ALL_CACHES = [STATIC_CACHE, IMAGE_CACHE, API_CACHE];
const IMAGE_CACHE_LIMIT = 200;

// DBlockbuster: play peer-to-peer files with range requests. The page registers a stream
// (size + a MessagePort); the <video> then asks /__dbb/<id>.mp4 for byte ranges, which are
// forwarded to the page and answered from the provider over WebRTC.
const dbbStreams = new Map();
const DBB_WINDOW = 8 * 1024 * 1024;

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'dbb-stream-start' && event.ports[0]) {
    dbbStreams.set(data.streamId, { size: data.size, port: event.ports[0] });
  } else if (data.type === 'dbb-stream-end') {
    dbbStreams.delete(data.streamId);
  }
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const match = new URL(event.request.url).pathname.match(/\/__dbb\/([\w-]+)\.mp4$/);
  if (!match) return;
  event.stopImmediatePropagation();
  const stream = dbbStreams.get(match[1]);
  if (!stream) {
    event.respondWith(new Response('Stream not found', { status: 404 }));
    return;
  }
  const range = /bytes=(\d*)-(\d*)/.exec(event.request.headers.get('range') || '');
  let start = range && range[1] ? parseInt(range[1], 10) : 0;
  let end = range && range[2] ? parseInt(range[2], 10) : stream.size - 1;
  if (range && !range[1] && range[2]) { start = Math.max(0, stream.size - parseInt(range[2], 10)); end = stream.size - 1; }
  end = Math.min(end, start + DBB_WINDOW - 1, stream.size - 1);
  if (start >= stream.size || end < start) {
    event.respondWith(new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + stream.size } }));
    return;
  }
  const channel = new MessageChannel();
  const body = new ReadableStream({
    start(controller) {
      channel.port1.onmessage = (e) => {
        if (e.data.chunk) controller.enqueue(new Uint8Array(e.data.chunk));
        else if (e.data.done) controller.close();
        else if (e.data.error) controller.error(new Error(e.data.error));
      };
    },
    cancel() { channel.port1.postMessage({ cancel: true }); }
  });
  stream.port.postMessage({ start, end }, [channel.port2]);
  event.respondWith(new Response(body, {
    status: 206,
    headers: {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + stream.size
    }
  }));
});

const offlineFallbackPage = "index.html";
const PRECACHE_ASSETS = [
  offlineFallbackPage,
  "style.css",
  "script.js",
  "extras.js",
  "p2p-network.js",
  "dblockbuster-hub.js",
  "manifest.json",
  "assets/logos/StreamPalLogo.png",
  "assets/logos/TabLogo.png"
];

// Domains whose responses must never be cached (embed/video providers)
const SKIP_CACHE_HOSTS = [
  'vidsrc.sh', 'vidsrc.me', 'vidsrc.to', 'vidsrc.xyz', 'vidsrc.net',
  'viduki.com', 'viduki.net',
  '2embed.org', '2embed.cc',
  'multiembed.mov',
  'cinejoy.pk',
  'embedsu.com',
  'player.videasy.net',
];

function shouldSkipCache(url) {
  try {
    var host = new URL(url).hostname;
    return SKIP_CACHE_HOSTS.some(function(h) { return host === h || host.endsWith('.' + h); });
  } catch (e) { return false; }
}

function isApiRequest(url) {
  try {
    var u = new URL(url);
    return u.hostname === 'api.themoviedb.org' ||
           u.pathname.startsWith('/api/') ||
           u.pathname.startsWith('/api/v1/');
  } catch (e) { return false; }
}

function isImageRequest(url) {
  try {
    var u = new URL(url);
    return u.hostname === 'image.tmdb.org' ||
           /\.(png|jpg|jpeg|gif|webp|svg|ico)(\?|$)/i.test(u.pathname);
  } catch (e) { return false; }
}

async function trimCache(cacheName, maxItems) {
  var cache = await caches.open(cacheName);
  var keys = await cache.keys();
  if (keys.length > maxItems) {
    for (var i = 0; i < keys.length - maxItems; i++) {
      await cache.delete(keys[i]);
    }
  }
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => ALL_CACHES.indexOf(k) === -1).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  var url = event.request.url;

  // Skip non-GET, DBB streams, chrome-extension, and provider embeds
  if (event.request.method !== 'GET') return;
  if (url.indexOf('/__dbb/') !== -1) return;
  if (url.startsWith('chrome-extension://')) return;
  if (shouldSkipCache(url)) return;

  // Navigation: network-first with offline fallback
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        var preloadResp = await event.preloadResponse;
        if (preloadResp) return preloadResp;
        var networkResp = await fetch(event.request);
        var cache = await caches.open(STATIC_CACHE);
        cache.put(event.request, networkResp.clone());
        return networkResp;
      } catch (error) {
        var cache = await caches.open(STATIC_CACHE);
        var cachedResp = await cache.match(offlineFallbackPage);
        return cachedResp || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }

  // API requests (TMDB, gateway): network-first, cache 5 min
  if (isApiRequest(url)) {
    event.respondWith((async () => {
      try {
        var networkResp = await fetch(event.request);
        if (networkResp.ok) {
          var cache = await caches.open(API_CACHE);
          cache.put(event.request, networkResp.clone());
        }
        return networkResp;
      } catch (error) {
        var cachedResp = await caches.match(event.request);
        return cachedResp || new Response('{"error":"offline"}', { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
    })());
    return;
  }

  // Images: stale-while-revalidate with size limit
  if (isImageRequest(url)) {
    event.respondWith((async () => {
      var cachedResp = await caches.match(event.request);
      var fetchPromise = fetch(event.request).then(async (networkResp) => {
        if (networkResp.ok) {
          var cache = await caches.open(IMAGE_CACHE);
          cache.put(event.request, networkResp.clone());
          trimCache(IMAGE_CACHE, IMAGE_CACHE_LIMIT);
        }
        return networkResp;
      }).catch(() => cachedResp);

      return cachedResp || fetchPromise;
    })());
    return;
  }

  // Static assets: cache-first
  event.respondWith((async () => {
    var cachedResp = await caches.match(event.request);
    if (cachedResp) return cachedResp;
    try {
      var networkResp = await fetch(event.request);
      if (networkResp.ok) {
        var cache = await caches.open(STATIC_CACHE);
        cache.put(event.request, networkResp.clone());
      }
      return networkResp;
    } catch (error) {
      return new Response('Offline', { status: 503 });
    }
  })());
});
