/**
 * Service worker for DBlockbusterHub.play(). A <video> element asks for byte
 * ranges of dblockbuster-stream/<id>; each part is fetched from the page that
 * holds the WebRTC connection. Serve it from the same folder as the page, or
 * importScripts() it into a service worker the site already has.
 */
(function () {
  // Answers are kept short so the browser asks again, and a paused video never
  // holds one request open long enough for the worker to be shut down.
  const MAX_RESPONSE = 4 * 1024 * 1024;

  const ask = (client, id, start) => new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => reject(new Error('The page did not answer')), 35000);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data);
    };
    client.postMessage({ type: 'dblockbuster-range', id, start }, [channel.port2]);
  });

  async function serve(event, id, type) {
    const client = await self.clients.get(event.clientId);
    if (!client) return new Response(null, { status: 404 });
    const range = /bytes=(\d+)-(\d*)/.exec(event.request.headers.get('range') || '');
    const start = range ? Number(range[1]) : 0;
    let first;
    try {
      first = await ask(client, id, start);
    } catch (_) {
      return new Response(null, { status: 502 });
    }
    const size = first.size;
    if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const wanted = range && range[2] ? Number(range[2]) + 1 : size;
    const end = Math.min(size, wanted, start + MAX_RESPONSE); // exclusive

    let position = start;
    let ready = first.data;
    const body = new ReadableStream({
      async pull(controller) {
        try {
          const data = ready || (await ask(client, id, position)).data;
          ready = null;
          const piece = new Uint8Array(data, 0, Math.min(data.byteLength, end - position));
          if (!piece.byteLength) throw new Error('The file ended early');
          position += piece.byteLength;
          controller.enqueue(piece);
          if (position >= end) controller.close();
        } catch (err) {
          controller.error(err);
        }
      }
    });
    return new Response(body, {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start),
        'Content-Range': `bytes ${start}-${end - 1}/${size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }

  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
  self.addEventListener('message', event => {
    if (event.data && event.data.type === 'dblockbuster-claim') event.waitUntil(self.clients.claim());
  });
  self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    const match = url.origin === self.location.origin && /\/dblockbuster-stream\/([0-9a-f]+)$/.exec(url.pathname);
    if (!match) return;
    const type = url.searchParams.get('type') || '';
    event.respondWith(serve(event, match[1], /^video\/[\w.+-]+$/.test(type) ? type : 'video/mp4'));
  });
})();
