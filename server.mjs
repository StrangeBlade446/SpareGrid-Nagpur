import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { database } from './database.mjs';
import { exchange, workspaceOwner } from './src/service.ts';
import { stockroom } from './src/stockService.ts';
import { authApi, sessionAccount } from './src/accounts.ts';
import { alertsApi } from './src/alerts.ts';

const ocrAssets = new Map([
  ['worker.min.js', 'tesseract.js/dist/worker.min.js'],
  ['eng.traineddata.gz', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'].map((file) => [
    file,
    'tesseract.js-core/' + file,
  ]),
]);
const db = database(process.env.DB_PATH || 'data/sparegrid.sqlite');
const root = resolve('dist');
const port = Number(process.env.PORT || 3000);
const dev = process.argv.includes('--dev');
const vite = dev
  ? await (
      await import('vite')
    ).createServer({
      server: { middlewareMode: true, hmr: false },
    })
  : null;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.css': 'text/css',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

// Sliding-window rate limiter per client IP + route bucket.
const buckets = new Map();
function allowRate(key, maxRequests, windowMs = 60000) {
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= maxRequests) {
    buckets.set(key, list);
    return Math.max(1, Math.ceil((windowMs - (now - list[0])) / 1000));
  }
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
    }
  }
  return 0;
}

const spaRouteRx =
  /^\/(?:|find|requests(?:\/[0-9a-zA-Z_-]+)?|parts\/[0-9a-zA-Z_-]+|stockroom|activity(?:\/(?:listings|requests|replies))?|saved|alerts|account)\/?$/;
const mediaRouteRx = /^\/api\/media\/([0-9a-f-]{36})$/i;
const csp =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

async function readBody(req, maxBytes) {
  let size = 0;
  const buffers = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return null;
    buffers.push(chunk);
  }
  return Buffer.concat(buffers);
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self)');
  res.setHeader('Content-Security-Policy', csp);
  try {
    const url = new URL(req.url, 'http://localhost');
    const ip =
      String(req.headers['x-forwarded-for'] || '')
        .split(',')[0]
        .trim() ||
      req.socket.remoteAddress ||
      'unknown';

    if (url.pathname.startsWith('/ocr/')) {
      const asset = ocrAssets.get(url.pathname.slice(5));
      if (!asset) return res.writeHead(404).end();
      const bytes = await readFile(resolve('node_modules', asset));
      return res
        .writeHead(200, {
          'Content-Type': asset.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
          'Cache-Control': 'public, max-age=86400',
        })
        .end(bytes);
    }

    const mediaMatch = url.pathname.match(mediaRouteRx);
    if (mediaMatch) {
      const postId = mediaMatch[1];
      if (req.method === 'GET') {
        const rows = await db.read(['SELECT mime, data_b64 FROM post_media WHERE post_id=?', postId]);
        if (!rows.length) return res.writeHead(404).end();
        const bytes = Buffer.from(rows[0].data_b64, 'base64');
        return res
          .writeHead(200, { 'Content-Type': rows[0].mime, 'Cache-Control': 'public, max-age=3600' })
          .end(bytes);
      }
      if (req.method === 'POST') {
        const retry = allowRate('media:' + ip, 20);
        if (retry)
          return res
            .writeHead(429, { 'Retry-After': String(retry), 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: 'Too many uploads. Wait a moment.' }));
        const buf = await readBody(req, 1200000);
        if (!buf) return res.writeHead(413).end();
        const request = new Request(url, { method: 'POST', headers: req.headers, body: buf });
        const session = await sessionAccount(request, db);
        const owner = await workspaceOwner(request, session?.account.id);
        if (!owner)
          return res
            .writeHead(401, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: 'Missing workspace key.' }));
        const payload = JSON.parse(buf.toString('utf8') || '{}');
        const mime = payload.mime;
        const data = String(payload.data || '');
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime) || !/^[A-Za-z0-9+/]+=*$/.test(data) || data.length > 900000) {
          return res
            .writeHead(400, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: 'Use a JPG, PNG or WebP photo under 650 KB.' }));
        }
        const ownPost = await db.read(['SELECT id FROM posts WHERE id=? AND owner=?', postId, owner]);
        if (!ownPost.length)
          return res
            .writeHead(403, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: 'Cannot attach photo to this listing.' }));
        await db.write([
          [
            `INSERT INTO post_media (post_id,owner,mime,data_b64,created) VALUES (?,?,?,?,?)
             ON CONFLICT(post_id) DO UPDATE SET mime=excluded.mime, data_b64=excluded.data_b64, created=excluded.created`,
            postId,
            owner,
            mime,
            data,
            Date.now(),
          ],
        ]);
        return res
          .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
          .end(JSON.stringify({ ok: true }));
      }
      return res.writeHead(405).end();
    }

    const isAuth = url.pathname === '/api/auth';
    const isAlerts = url.pathname === '/api/alerts';
    const privateStock = url.pathname === '/api/stockroom';
    const isExchange = url.pathname === '/api/exchange';
    if (isAuth || isAlerts || privateStock || isExchange) {
      const bucketKey = `${isAuth ? 'auth' : req.method === 'POST' ? 'w' : 'r'}:${ip}`;
      const limit = isAuth ? 20 : req.method === 'POST' ? 30 : 120;
      const retry = allowRate(bucketKey, limit);
      if (retry) {
        return res
          .writeHead(429, { 'Retry-After': String(retry), 'Content-Type': 'application/json' })
          .end(JSON.stringify({ error: 'Too many requests. Please slow down and try again.' }));
      }
      const maxBytes = privateStock ? 3100000 : isAuth ? 20000 : 150000;
      const body = req.method === 'POST' ? await readBody(req, maxBytes) : undefined;
      if (req.method === 'POST' && !body) return res.writeHead(413).end();
      const request = new Request(url, { method: req.method, headers: req.headers, body });
      let response;
      if (isAuth) {
        response = await authApi(request, db);
      } else {
        const session = await sessionAccount(request, db);
        const signedInId = session?.account.id;
        response = isAlerts
          ? await alertsApi(request, db, signedInId)
          : privateStock
            ? await stockroom(request, db, process.env.SPAREGRID_VISION_MODEL, signedInId)
            : await exchange(
                request,
                db,
                signedInId,
                session ? { gstin: session.account.gstin, verified: session.account.verified } : undefined,
              );
      }
      const outHeaders = Object.fromEntries(response.headers);
      res.writeHead(response.status, outHeaders);
      return res.end(response.status === 304 ? undefined : await response.text());
    }

    if (vite) {
      if (!extname(url.pathname) && !url.pathname.startsWith('/@') && !url.pathname.startsWith('/src/') && !url.pathname.startsWith('/node_modules/')) {
        if (!spaRouteRx.test(url.pathname)) {
          res.statusCode = 404;
        }
      }
      return vite.middlewares(req, res);
    }

    if (!extname(url.pathname)) {
      const indexBytes = await readFile(resolve(root, 'index.html'));
      const status = spaRouteRx.test(url.pathname) ? 200 : 404;
      return res
        .writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
        .end(indexBytes);
    }

    const file = resolve(
      root,
      '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)),
    );
    const type = types[extname(file)];
    if (!type || !file.startsWith(root + sep)) return res.writeHead(404).end();
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(bytes);
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof URIError) return res.writeHead(404).end();
    console.error('Request failed', e.code || e.name);
    res.writeHead(500).end('Request failed');
  }
});
server.listen(port, process.env.HOST || (dev ? '127.0.0.1' : '0.0.0.0'), () =>
  console.log('SpareGrid listening on port ' + port),
);
