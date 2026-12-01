// PocketPlay service worker: caches the app for offline use and serves stored games
// from IndexedDB at  <scope>play/<gameId>/<path>  (case-insensitive paths, byte ranges).
importScripts('db.js');

const VERSION = 'pocketplay-v2';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'zip.js', 'inject.js',
  'gba.html', 'gba.js', 'gba/mgba.js', 'gba/mgba.wasm',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

// mGBA uses threads (SharedArrayBuffer), which need cross-origin isolation. GitHub Pages can't
// send these headers, so the worker adds them, only for the GBA player and its files.
const ISOLATE = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin' };
function isolate(res) {
  if (!res || res.status === 0) return res;
  const headers = new Headers(res.headers);
  for (const k in ISOLATE) headers.set(k, ISOLATE[k]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', css: 'text/css', txt: 'text/plain; charset=utf-8', xml: 'application/xml', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon',
  ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', opus: 'audio/ogg',
  mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/mp4',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm',
};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const scope = self.registration.scope;
  const url = e.request.url.split('#')[0].split('?')[0];
  if (!url.startsWith(scope)) return;
  const rel = url.slice(scope.length);
  if (rel.startsWith('play/')) { e.respondWith(serveGame(rel.slice(5), e.request)); return; }
  if (e.request.method !== 'GET') return;
  const got = caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request));
  e.respondWith(rel === 'gba.html' || rel === 'gba.js' || rel.startsWith('gba/') ? got.then(isolate) : got);
});

async function serveGame(path, request) {
  let rel;
  try { rel = decodeURIComponent(path); } catch { rel = path; }
  const slash = rel.indexOf('/');
  if (slash < 0) return new Response('Bad game path', { status: 400 });
  const id = rel.slice(0, slash);
  let file = rel.slice(slash + 1);
  if (file === '' || file.endsWith('/')) file += 'index.html';

  const blob = await PPDB.getFile(id + '/' + file.toLowerCase());
  if (!blob) return new Response('Not found in this game: ' + file, { status: 404 });

  const ext = (/\.([a-z0-9]+)$/i.exec(file) || [, ''])[1].toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';

  if (ext === 'html' || ext === 'htm') {
    // Load inject.js first: keeps this game's saves separate from other games.
    const tag = `<script src="${self.registration.scope}inject.js"></script>`;
    let html = await blob.text();
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + tag) : tag + html;
    return new Response(html, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  }

  const size = blob.size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (range && (range[1] !== '' || range[2] !== '')) {
    let start, end;
    if (range[1] === '') { start = Math.max(0, size - Number(range[2])); end = size - 1; }
    else { start = Number(range[1]); end = range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1); }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    return new Response(blob.slice(start, end + 1), {
      status: 206,
      headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' },
    });
  }
  return new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
}
