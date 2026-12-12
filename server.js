// Tinpan Soda Co. — fictional demo brand. Zero-dependency Node server: static files + JSON API.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = process.env.PORT || 4321;
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'db.json');
process.env.SMS_DEV ??= '1'; // local only: print text-message codes to this console instead of sending them
const { handle, priceOrder, blankDb } = require('./api.js');

// shortcut: JSON file store, single process only; move to SQLite/Postgres before real traffic.
let db = blankDb(fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : {});
const fileStore = {
  load: async () => db,
  save: async (next) => { db = next; fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }); fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); },
};

function send(res, status, body, cookie) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) }); // no Secure flag: localhost is plain http
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e5) { reject(new Error('Request too large.')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('Invalid JSON.')); } });
  });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain' };

function serveStatic(req, res) {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, { error: 'Bad URL.' }); }
  let file = path.normalize(path.join(PUBLIC, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, { error: 'Forbidden' });
  if (!path.extname(file)) file += '.html';
  fs.readFile(file, (err, data) => {
    if (err) return fs.readFile(path.join(PUBLIC, '404.html'), (_, d) => { res.writeHead(404, { 'Content-Type': TYPES['.html'] }); res.end(d); });
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache', // browsers re-check files, so edits show on a normal reload
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
      'X-Robots-Tag': 'noindex', // demo site: keep it out of search engines
    });
    res.end(data);
  });
}

async function api(req, res, route) {
  const body = req.method === 'POST' ? await readJson(req) : {};
  const { status, body: out, cookie } = await handle(req.method, route, body, fileStore, req.socket.remoteAddress, req.headers.cookie); // socket address, never X-Forwarded-For (anyone can fake it)
  send(res, status, out, cookie);
}

const server = http.createServer((req, res) => {
  const route = new URL(req.url, 'http://x').pathname;
  if (!route.startsWith('/api/')) return serveStatic(req, res);
  api(req, res, route).catch((e) => { console.warn('refused', req.method, route, e.message); send(res, e.status || 400, { error: e.message }); });
});

if (require.main === module) {
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log(`Port ${PORT} is busy: Tinpan is probably already running. Open http://localhost:${PORT}, or start a second copy with PORT=4322 npm start`);
    process.exit(1);
  });
  server.listen(PORT, () => console.log(`Tinpan Soda running at http://localhost:${PORT}`));
}
module.exports = { server, priceOrder };
