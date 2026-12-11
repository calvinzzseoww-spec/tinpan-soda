// Tinpan Soda Co. — fictional demo brand. Zero-dependency Node server: static files + JSON API.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 4321;
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'db.json');
// shortcut: stock lives in memory and resets on restart; persist sold counts in db.json before real use.
const flavours = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'flavours.json'), 'utf8'));

// shortcut: JSON file store, single process only; move to SQLite/Postgres before real traffic.
const db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : { orders: [], subscribers: [] };
db.accounts ||= [];
const save = () => (fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }), fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)));

const SHIPPING = 4.5, FREE_SHIP_FROM = 30, MAX_QTY = 48;
const PROMOS = { TINPAN10: { pct: 10, label: '10% off' } }; // demo code; the server alone decides the discount
const round = (n) => Math.round(n * 100) / 100;

function priceOrder(items, promo) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Your crate is empty.');
  if (new Set(items.map((i) => i && i.id)).size !== items.length) throw new Error('List each flavour once.');
  const lines = items.map(({ id, qty }) => {
    const f = flavours.find((x) => x.id === id);
    if (!f) throw new Error('Unknown flavour.');
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new Error(`Quantity must be 1–${MAX_QTY}.`);
    if (qty > f.stock) throw new Error(`Only ${f.stock} cans of ${f.name} left.`);
    return { id, name: f.name, qty, each: f.price, total: round(f.price * qty) };
  });
  const subtotal = round(lines.reduce((s, l) => s + l.total, 0));
  const code = typeof promo === 'string' ? promo.trim().toUpperCase() : '';
  if (code && !PROMOS[code]) throw new Error("That promo code isn't valid.");
  const discount = code ? round((subtotal * PROMOS[code].pct) / 100) : 0;
  const shipping = subtotal >= FREE_SHIP_FROM ? 0 : SHIPPING; // free delivery is judged before the discount
  return { lines, subtotal, promo: code || null, promoLabel: code ? PROMOS[code].label : null, discount, shipping, total: round(subtotal - discount + shipping) };
}

const emailOk = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const clean = (s, max) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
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
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'",
      'X-Robots-Tag': 'noindex', // demo site: keep it out of search engines
    });
    res.end(data);
  });
}

async function api(req, res, route) {
  if (req.method === 'GET' && route === '/api/flavours') return send(res, 200, flavours);

  if (req.method === 'POST' && route === '/api/quote') {
    const { items, promo } = await readJson(req);
    return send(res, 200, priceOrder(items, promo));
  }

  if (req.method === 'POST' && route === '/api/orders') {
    const body = await readJson(req);
    const name = clean(body.name, 80), address = clean(body.address, 300);
    if (!name || !address) throw new Error('Name and delivery address are required.');
    if (!emailOk(body.email)) throw new Error('That email address looks wrong.');
    const quote = priceOrder(body.items, body.promo);
    quote.lines.forEach((l) => { flavours.find((f) => f.id === l.id).stock -= l.qty; });
    const order = { id: 'TP-' + crypto.randomBytes(4).toString('hex').toUpperCase(), createdAt: new Date().toISOString(), name, email: body.email, address, ...quote, status: 'received' };
    db.orders.push(order); save();
    return send(res, 201, { id: order.id, total: order.total, status: order.status });
  }

  const m = route.match(/^\/api\/orders\/(TP-[0-9A-F]{8})$/);
  if (req.method === 'GET' && m) {
    const o = db.orders.find((x) => x.id === m[1]);
    return o ? send(res, 200, { id: o.id, status: o.status, lines: o.lines, subtotal: o.subtotal, promo: o.promo, discount: o.discount, shipping: o.shipping, total: o.total, createdAt: o.createdAt }) : send(res, 404, { error: 'No order with that number.' });
  }

  if (req.method === 'POST' && route === '/api/accounts') {
    const body = await readJson(req);
    const name = clean(body.name, 80), email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!name) throw new Error('Add your name.');
    if (!emailOk(email)) throw new Error('That email address looks wrong.');
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 200) throw new Error('Use a password of 8 to 200 characters.');
    if (db.accounts.some((a) => a.email === email)) throw new Error('There is already an account with that email. Continue as guest instead.');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(body.password, salt, 64).toString('hex'); // never store the password itself
    db.accounts.push({ id: crypto.randomUUID(), name, email, salt, hash, createdAt: new Date().toISOString() }); save();
    return send(res, 201, { name, email });
  }

  if (req.method === 'POST' && route === '/api/newsletter') {
    const { email, consent } = await readJson(req);
    if (!emailOk(email)) throw new Error('That email address looks wrong.');
    if (consent !== true) throw new Error('Please tick the box to agree to emails.');
    if (!db.subscribers.some((s) => s.email === email.toLowerCase())) {
      db.subscribers.push({ email: email.toLowerCase(), at: new Date().toISOString() }); save();
    }
    return send(res, 200, { ok: true });
  }

  send(res, 404, { error: 'Not found.' });
}

const server = http.createServer((req, res) => {
  const route = new URL(req.url, 'http://x').pathname;
  if (!route.startsWith('/api/')) return serveStatic(req, res);
  api(req, res, route).catch((e) => send(res, 400, { error: e.message }));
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
