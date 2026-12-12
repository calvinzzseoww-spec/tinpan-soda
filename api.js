// Tinpan Soda Co. API, shared by the local server (server.js, JSON file) and Netlify (netlify/functions/api.mjs, Netlify Blobs).
// handle() takes a parsed request and a store { load(), save(db) } and returns { status, body }; thrown errors become 400s.
const crypto = require('node:crypto');
// shortcut: stock lives in memory and resets on restart (and per Netlify instance); persist sold counts before real use.
const flavours = structuredClone(require('./data/flavours.json'));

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
const ok = (status, body) => ({ status, body });

// shortcut: counts live in memory per process (so per Netlify instance); the rateLimit in netlify/functions/api.mjs is the cap across instances.
const WRITES_PER_MIN = 10, writes = new Map();
function limitWrites(ip) {
  const now = Date.now(), recent = (writes.get(ip) || []).filter((t) => now - t < 60e3);
  if (recent.length >= WRITES_PER_MIN) throw Object.assign(new Error('Too many tries. Wait a minute and try again.'), { status: 429 });
  if (writes.size > 1e4) writes.clear(); // keep memory bounded
  writes.set(ip, [...recent, now]);
}

async function handle(method, route, body, store, ip = 'unknown') {
  if (method === 'POST' && route !== '/api/quote') limitWrites(ip); // quote saves nothing and runs on every crate change
  if (method === 'GET' && route === '/api/flavours') return ok(200, flavours);

  if (method === 'POST' && route === '/api/quote') return ok(200, priceOrder(body.items, body.promo));

  if (method === 'POST' && route === '/api/orders') {
    const name = clean(body.name, 80), address = clean(body.address, 300);
    if (!name || !address) throw new Error('Name and delivery address are required.');
    if (!emailOk(body.email)) throw new Error('That email address looks wrong.');
    const quote = priceOrder(body.items, body.promo);
    quote.lines.forEach((l) => { flavours.find((f) => f.id === l.id).stock -= l.qty; });
    const order = { id: 'TP-' + crypto.randomBytes(4).toString('hex').toUpperCase(), createdAt: new Date().toISOString(), name, email: body.email, address, ...quote, status: 'received' };
    const db = await store.load(); db.orders.push(order); await store.save(db);
    return ok(201, { id: order.id, total: order.total, status: order.status });
  }

  const m = route.match(/^\/api\/orders\/(TP-[0-9A-F]{8})$/);
  if (method === 'GET' && m) {
    const o = (await store.load()).orders.find((x) => x.id === m[1]);
    return o ? ok(200, { id: o.id, status: o.status, lines: o.lines, subtotal: o.subtotal, promo: o.promo, discount: o.discount, shipping: o.shipping, total: o.total, createdAt: o.createdAt }) : ok(404, { error: 'No order with that number.' });
  }

  if (method === 'POST' && route === '/api/accounts') {
    const name = clean(body.name, 80), email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!name) throw new Error('Add your name.');
    if (!emailOk(email)) throw new Error('That email address looks wrong.');
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 200) throw new Error('Use a password of 8 to 200 characters.');
    const db = await store.load();
    if (db.accounts.some((a) => a.email === email)) throw new Error('There is already an account with that email. Continue as guest instead.');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(body.password, salt, 64).toString('hex'); // never store the password itself
    db.accounts.push({ id: crypto.randomUUID(), name, email, salt, hash, createdAt: new Date().toISOString() }); await store.save(db);
    return ok(201, { name, email });
  }

  if (method === 'POST' && route === '/api/newsletter') {
    const { email, consent } = body;
    if (!emailOk(email)) throw new Error('That email address looks wrong.');
    if (consent !== true) throw new Error('Please tick the box to agree to emails.');
    const db = await store.load();
    if (!db.subscribers.some((s) => s.email === email.toLowerCase())) { db.subscribers.push({ email: email.toLowerCase(), at: new Date().toISOString() }); await store.save(db); }
    return ok(200, { ok: true });
  }

  return ok(404, { error: 'Not found.' });
}

// Fill in lists missing from an older or empty store.
const blankDb = (db) => ({ orders: [], subscribers: [], accounts: [], ...db });

module.exports = { handle, priceOrder, blankDb };
