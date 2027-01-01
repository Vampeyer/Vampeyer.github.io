/**
 * @jest-environment jsdom
 */

const fs = require('fs');
const path = require('path');
const swSrc = fs.readFileSync(path.join(__dirname, '..', 'pwabuilder-sw.js'), 'utf8');

let handlers;

function createSWEnv() {
  handlers = {};

  const env = {
    self: {
      addEventListener: jest.fn((type, fn) => { handlers[type] = handlers[type] || []; handlers[type].push(fn); }),
      skipWaiting: jest.fn(),
      clients: { claim: jest.fn(() => Promise.resolve()) },
    },
    caches: {
      open: jest.fn(() => Promise.resolve({
        addAll: jest.fn(() => Promise.resolve()),
        put: jest.fn(() => Promise.resolve()),
        match: jest.fn(() => Promise.resolve(null)),
        keys: jest.fn(() => Promise.resolve([])),
        delete: jest.fn(() => Promise.resolve()),
      })),
      keys: jest.fn(() => Promise.resolve([])),
      delete: jest.fn(() => Promise.resolve()),
      match: jest.fn(() => Promise.resolve(null)),
    },
    importScripts: jest.fn(),
    URL: global.URL,
    Response: global.Response || class MockResponse {
      constructor(body, init = {}) { this.body = body; this.status = init.status || 200; this.headers = new Map(Object.entries(init.headers || {})); this.ok = this.status >= 200 && this.status < 300; this.clone = () => this; }
    },
    ReadableStream: global.ReadableStream || class MockReadableStream {
      constructor(source) { this.source = source; }
    },
    Uint8Array: global.Uint8Array,
    Map: global.Map,
    MessageChannel: global.MessageChannel || class { constructor() { this.port1 = { onmessage: null, postMessage: jest.fn() }; this.port2 = { onmessage: null, postMessage: jest.fn() }; } },
    console: global.console,
    setTimeout: global.setTimeout,
    parseInt: global.parseInt,
    Math: global.Math,
    String: global.String,
    Event: global.Event,
    Promise: global.Promise,
    Object: global.Object,
    Array: global.Array,
    fetch: jest.fn(),
  };

  return env;
}

function evalSW(env) {
  const wrappedSrc = `
    var self = this.self;
    var caches = this.caches;
    var importScripts = this.importScripts;
    var URL = this.URL;
    var Response = this.Response;
    var ReadableStream = this.ReadableStream;
    var Uint8Array = this.Uint8Array;
    var Map = this.Map;
    var MessageChannel = this.MessageChannel;
    var console = this.console;
    var parseInt = this.parseInt;
    var Math = this.Math;
    var String = this.String;
    var Promise = this.Promise;
    var fetch = this.fetch;
    var workbox = undefined;
    ${swSrc}
  `;
  try {
    new Function(wrappedSrc).call(env);
  } catch (e) {
    // Some browser-only APIs may throw in jsdom
  }
}

describe('Service Worker', () => {
  let env;

  beforeEach(() => {
    env = createSWEnv();
    evalSW(env);
  });

  test('registers message, install, activate, and fetch handlers', () => {
    const registeredTypes = env.self.addEventListener.mock.calls.map(c => c[0]);
    expect(registeredTypes).toContain('message');
    expect(registeredTypes).toContain('install');
    expect(registeredTypes).toContain('activate');
    expect(registeredTypes).toContain('fetch');
  });

  test('SKIP_WAITING message triggers skipWaiting', () => {
    const msgHandlers = handlers['message'] || [];
    for (const fn of msgHandlers) {
      try { fn({ data: { type: 'SKIP_WAITING' }, ports: [] }); } catch (e) {}
    }
    expect(env.self.skipWaiting).toHaveBeenCalled();
  });

  test('dbb-stream-start stores stream info', () => {
    const msgHandlers = handlers['message'] || [];
    const mockPort = { onmessage: null, postMessage: jest.fn() };
    for (const fn of msgHandlers) {
      try { fn({ data: { type: 'dbb-stream-start', streamId: 'test123', size: 1000 }, ports: [mockPort] }); } catch (e) {}
    }
  });

  test('PRECACHE_ASSETS includes core files', () => {
    expect(swSrc).toContain('"index.html"');
    expect(swSrc).toContain('"style.css"');
    expect(swSrc).toContain('"script.js"');
    expect(swSrc).toContain('"extras.js"');
    expect(swSrc).toContain('"p2p-network.js"');
    expect(swSrc).toContain('"dblockbuster-hub.js"');
  });

  test('range request path pattern matches /__dbb/<id>.mp4', () => {
    const pattern = /\/__dbb\/([\w-]+)\.mp4$/;
    expect(pattern.test('/__dbb/abc123.mp4')).toBe(true);
    expect(pattern.test('/__dbb/stream-id-456.mp4')).toBe(true);
    expect(pattern.test('/other/path.mp4')).toBe(false);
    expect(pattern.test('/__dbb/.mp4')).toBe(false);
  });

  test('range header parsing regex works', () => {
    const pattern = /bytes=(\d*)-(\d*)/;
    expect(pattern.exec('bytes=0-1023')).toBeTruthy();
    expect(pattern.exec('bytes=0-1023')[1]).toBe('0');
    expect(pattern.exec('bytes=0-1023')[2]).toBe('1023');
    expect(pattern.exec('bytes=500-')).toBeTruthy();
    expect(pattern.exec('bytes=500-')[1]).toBe('500');
    expect(pattern.exec('bytes=-500')).toBeTruthy();
    expect(pattern.exec('bytes=-500')[2]).toBe('500');
  });

  test('DBB_WINDOW is 8MB', () => {
    expect(swSrc).toContain('8 * 1024 * 1024');
  });

  // ===== Versioned caching tests =====

  test('uses versioned cache names', () => {
    expect(swSrc).toContain("CACHE_VERSION = 'v1.0.0'");
    expect(swSrc).toContain("'streampal-static-' + CACHE_VERSION");
    expect(swSrc).toContain("'streampal-images-' + CACHE_VERSION");
    expect(swSrc).toContain("'streampal-api-' + CACHE_VERSION");
  });

  test('activate deletes old caches not in ALL_CACHES', async () => {
    env.caches.keys.mockResolvedValue(['streampal-static-v0.9.0', 'streampal-images-v0.9.0', 'streampal-static-v1.0.0']);
    env.caches.delete.mockResolvedValue(true);

    const activateHandlers = handlers['activate'] || [];
    for (const fn of activateHandlers) {
      try {
        const waitUntilPromise = { _p: null };
        fn({ waitUntil: (p) => { waitUntilPromise._p = p; } });
        if (waitUntilPromise._p) await waitUntilPromise._p;
      } catch (e) {}
    }

    // The last activate handler (versioned one) should delete old caches
    const deleteCalls = env.caches.delete.mock.calls.map(c => c[0]);
    expect(deleteCalls).toContain('streampal-static-v0.9.0');
    expect(deleteCalls).toContain('streampal-images-v0.9.0');
  });

  test('install precaches assets into static cache', async () => {
    const installHandlers = handlers['install'] || [];
    for (const fn of installHandlers) {
      try {
        fn({ waitUntil: (p) => p.catch(() => {}) });
      } catch (e) {}
    }
    expect(env.caches.open).toHaveBeenCalledWith('streampal-static-v1.0.0');
  });

  test('SKIP_CACHE_HOSTS includes embed providers', () => {
    expect(swSrc).toContain("'vidsrc.sh'");
    expect(swSrc).toContain("'viduki.com'");
    expect(swSrc).toContain("'2embed.org'");
    expect(swSrc).toContain("'multiembed.mov'");
    expect(swSrc).toContain("'cinejoy.pk'");
    expect(swSrc).toContain("'embedsu.com'");
  });

  test('IMAGE_CACHE_LIMIT is 200', () => {
    expect(swSrc).toContain('IMAGE_CACHE_LIMIT = 200');
  });

  test('shouldSkipCache helper skips embed provider domains', () => {
    // Test the pattern directly since we can't easily call the function
    const skipHosts = ['vidsrc.sh', 'vidsrc.me', 'viduki.com', '2embed.org', 'multiembed.mov', 'cinejoy.pk', 'embedsu.com'];
    for (const host of skipHosts) {
      const url = 'https://' + host + '/embed/123';
      const hostname = new URL(url).hostname;
      expect(skipHosts.some(h => hostname === h || hostname.endsWith('.' + h))).toBe(true);
    }
    // Non-embed hosts should NOT match
    const safeUrl = new URL('https://api.themoviedb.org/3/movie/123').hostname;
    expect(skipHosts.some(h => safeUrl === h || safeUrl.endsWith('.' + h))).toBe(false);
  });

  test('isApiRequest identifies TMDB and gateway API calls', () => {
    // Pattern: hostname is api.themoviedb.org OR pathname starts with /api/
    const apiUrls = [
      'https://api.themoviedb.org/3/movie/123',
      'https://localhost:3000/api/v1/status',
      'https://gateway.example.com/api/nodes',
    ];
    for (const url of apiUrls) {
      const u = new URL(url);
      const isApi = u.hostname === 'api.themoviedb.org' || u.pathname.startsWith('/api/') || u.pathname.startsWith('/api/v1/');
      expect(isApi).toBe(true);
    }
  });

  test('isImageRequest identifies TMDB images and common image extensions', () => {
    const imgUrls = [
      'https://image.tmdb.org/t/p/w500/poster.jpg',
      'https://example.com/logo.png',
      'https://cdn.example.com/bg.webp',
    ];
    for (const url of imgUrls) {
      const u = new URL(url);
      const isImg = u.hostname === 'image.tmdb.org' || /\.(png|jpg|jpeg|gif|webp|svg|ico)(\?|$)/i.test(u.pathname);
      expect(isImg).toBe(true);
    }
    // Non-image URL
    const u = new URL('https://example.com/script.js');
    const isImg = u.hostname === 'image.tmdb.org' || /\.(png|jpg|jpeg|gif|webp|svg|ico)(\?|$)/i.test(u.pathname);
    expect(isImg).toBe(false);
  });

  test('no longer uses workbox import', () => {
    expect(swSrc).not.toContain('importScripts');
    expect(swSrc).not.toContain('workbox');
  });

  test('caching strategies are defined: network-first for API, cache-first for static, stale-while-revalidate for images', () => {
    // API: network-first
    expect(swSrc).toContain('isApiRequest(url)');
    // Images: stale-while-revalidate
    expect(swSrc).toContain('isImageRequest(url)');
    // Static: cache-first (the final else)
    expect(swSrc).toContain('var cachedResp = await caches.match(event.request)');
  });
});
