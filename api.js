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
const resetLimits = () => writes.clear(); // tests only
const fail = (status, msg) => Object.assign(new Error(msg), { status });

/* ---------- Sessions: a random token in an HttpOnly cookie; the server keeps only its SHA-256 hash ---------- */
const SESSION_DAYS = 7;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const sessionCookie = (token, maxAge) => `tinpan_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
function startSession(db, account) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.sessions = db.sessions.filter((x) => x.expires > Date.now()); // drop expired ones while we are here
  db.sessions.push({ hash: sha(token), accountId: account.id, expires: Date.now() + SESSION_DAYS * 864e5 });
  return sessionCookie(token, SESSION_DAYS * 86400);
}
function signedIn(db, cookie) {
  const token = /(?:^|;\s*)tinpan_session=([^;]+)/.exec(cookie || '')?.[1];
  const s = token && db.sessions.find((x) => x.hash === sha(token) && x.expires > Date.now());
  return s ? db.accounts.find((a) => a.id === s.accountId) : null;
}
const keepOnlyThisSession = (db, a, cookie) => { // sign out other devices when sign-in gets stricter
  const h = sha(/tinpan_session=([^;]+)/.exec(cookie)[1]);
  db.sessions = db.sessions.filter((x) => x.accountId !== a.id || x.hash === h);
};
const mask = (phone) => '•••• ' + phone.slice(-4);
const me = (a) => ({ name: a.name, email: a.email, twofa: !!(a.totp || a.phone), app: !!a.totp, phone: a.phone ? mask(a.phone) : null, sms: smsMode() !== 'off' });

/* ---------- Text-message codes, sent and checked by Twilio Verify (it makes the code, expires it and allows 5 checks) ---------- */
// Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SID in the environment. Without them the local server prints codes
// to its own console (SMS_DEV, set by server.js) and the live site turns text codes off.
const smsMode = () => (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_VERIFY_SID ? 'twilio' : process.env.SMS_DEV ? 'dev' : 'off');
const devCodes = new Map(); // local testing only: phone -> { code, expires, tries }
async function twilio(path, form) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_VERIFY_SID: service } = process.env;
  const res = await fetch(`https://verify.twilio.com/v2/Services/${service}/${path}`, {
    method: 'POST', body: new URLSearchParams(form),
    headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const TEXTS_PER_HOUR = 5; // each text costs money, so cap them per account
async function smsSend(a, phone = a.phone) {
  const now = Date.now();
  a.smsLog = (a.smsLog || []).filter((t) => now - t < 3600e3);
  if (a.smsLog.length >= TEXTS_PER_HOUR) throw fail(429, 'Too many texts sent. Try again in an hour, or use your authenticator app.');
  a.smsLog.push(now);
  if (smsMode() === 'dev') {
    const code = String(crypto.randomInt(1e6)).padStart(6, '0');
    devCodes.set(phone, { code, expires: now + 10 * 60e3, tries: 0 });
    return console.log(`[dev text to ${phone}] Your Tinpan code is ${code}`);
  }
  const { status } = await twilio('Verifications', { To: phone, Channel: 'sms' });
  if (status >= 400) throw fail(400, "We couldn't text that number. Check it, including the country code.");
}
async function smsCheck(phone, code) {
  const c = typeof code === 'string' ? code.replace(/\s/g, '') : '';
  if (!/^\d{4,10}$/.test(c)) return false;
  if (smsMode() === 'dev') {
    const d = devCodes.get(phone);
    if (!d || d.expires < Date.now() || ++d.tries > 5) return false;
    const good = crypto.timingSafeEqual(Buffer.from(d.code.padEnd(10)), Buffer.from(c.padEnd(10)));
    if (good) devCodes.delete(phone); // one use only
    return good;
  }
  const { data } = await twilio('VerificationCheck', { To: phone, Code: c }); // 404 when expired or used: not approved
  return data.status === 'approved';
}
const lastDevCode = (phone) => devCodes.get(phone)?.code; // tests only

/* ---------- 2FA: RFC 6238 codes from an authenticator app (30-second, 6 digits, SHA-1, what every app expects) ---------- */
// shortcut: the secret is stored as-is in the database; encrypt it with a server key before real use.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const toB32 = (buf) => [...buf].map((b) => b.toString(2).padStart(8, '0')).join('').match(/.{5}/g).map((b) => B32[parseInt(b, 2)]).join(''); // 20 bytes = 32 chars exactly
const fromB32 = (s) => Buffer.from([...s].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map((b) => parseInt(b, 2)));
function totp(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromB32(secret)).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// Accepts the code for now or 30 s either side (phone clocks drift). Returns the time step used, so the same code can't be used twice, or 0.
function checkCode(secret, code, last = 0, now = Date.now()) {
  const c = typeof code === 'string' ? code.replace(/\s/g, '') : '';
  if (!/^\d{6}$/.test(c)) return 0;
  const t = Math.floor(now / 30000);
  return [t - 1, t, t + 1].find((s) => s > last && crypto.timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(c))) || 0;
}

const hashPassword = (pw, salt) => crypto.scryptSync(pw, salt, 64);
const DUMMY = { salt: '0'.repeat(32), hash: '0'.repeat(128) }; // unknown emails still pay for one scrypt, so timing doesn't reveal which emails exist
const MAX_FAILS = 5, LOCK_MS = 15 * 60e3;

async function handle(method, route, body, store, ip = 'unknown', cookie = '') {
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
    const db = await store.load(); const a = signedIn(db, cookie); if (a) order.accountId = a.id;
    db.orders.push(order); await store.save(db);
    return ok(201, { id: order.id, total: order.total, status: order.status });
  }

  if (method === 'GET' && route === '/api/orders/mine') {
    const db = await store.load(), a = signedIn(db, cookie);
    if (!a) return ok(401, { error: 'Sign in to see your orders.' });
    return ok(200, db.orders.filter((o) => o.accountId === a.id).map((o) => o.id).reverse().slice(0, 50));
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
    const hash = hashPassword(body.password, salt).toString('hex'); // never store the password itself
    const account = { id: crypto.randomUUID(), name, email, salt, hash, createdAt: new Date().toISOString() };
    db.accounts.push(account); const setCookie = startSession(db, account); await store.save(db);
    return { ...ok(201, me(account)), cookie: setCookie };
  }

  if (method === 'POST' && route === '/api/login') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '', pw = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const db = await store.load(), a = db.accounts.find((x) => x.email === email);
    if (a?.lockedUntil > Date.now()) throw fail(429, 'Too many wrong tries on this account. Try again in 15 minutes.');
    const wrong = async (msg) => { // count the miss against the account and lock it after MAX_FAILS
      if (a) { a.fails = (a.fails || 0) + 1; if (a.fails >= MAX_FAILS) { a.fails = 0; a.lockedUntil = Date.now() + LOCK_MS; } await store.save(db); }
      return fail(401, msg);
    };
    const rec = a || DUMMY;
    if (!crypto.timingSafeEqual(hashPassword(pw, rec.salt), Buffer.from(rec.hash, 'hex')) || !a) throw await wrong('Wrong email or password.'); // same message either way
    if (a.totp || a.phone) {
      if (!body.code) { // text the code only when there's no app, or the visitor asks for a text
        const text = a.phone && smsMode() !== 'off' && (!a.totp || body.sms === true);
        if (text) { await smsSend(a); await store.save(db); }
        return ok(401, { needsCode: true, app: !!a.totp, phone: a.phone ? mask(a.phone) : null, texted: !!text,
          error: text ? `We texted a 6-digit code to ${mask(a.phone)}.` : 'Enter the 6-digit code from your authenticator app.' });
      }
      const step = a.totp && checkCode(a.totp, body.code, a.totpLast);
      if (step) a.totpLast = step;
      else if (!(a.phone && (await smsCheck(a.phone, body.code)))) throw await wrong('That code is wrong or has expired. Use the newest one.');
    }
    a.fails = 0; const setCookie = startSession(db, a); await store.save(db);
    return { ...ok(200, me(a)), cookie: setCookie };
  }

  if (method === 'GET' && route === '/api/me') {
    const a = signedIn(await store.load(), cookie);
    return a ? ok(200, me(a)) : ok(401, { error: 'Not signed in.' });
  }

  if (method === 'POST' && route === '/api/logout') {
    const db = await store.load(), token = /(?:^|;\s*)tinpan_session=([^;]+)/.exec(cookie || '')?.[1];
    if (token) { db.sessions = db.sessions.filter((x) => x.hash !== sha(token)); await store.save(db); }
    return { ...ok(200, { ok: true }), cookie: sessionCookie('', 0) };
  }

  if (method === 'POST' && route.startsWith('/api/2fa/')) {
    const db = await store.load(), a = signedIn(db, cookie);
    if (!a) throw fail(401, 'Sign in first.');
    if (route === '/api/2fa/setup') {
      if (a.totp) throw fail(400, '2FA is already on.');
      a.totpPending = toB32(crypto.randomBytes(20)); await store.save(db);
      return ok(200, { secret: a.totpPending, uri: `otpauth://totp/Tinpan:${encodeURIComponent(a.email)}?secret=${a.totpPending}&issuer=Tinpan` });
    }
    if (route === '/api/2fa/enable') {
      if (!a.totpPending) throw fail(400, 'Start 2FA setup first.');
      const step = checkCode(a.totpPending, body.code);
      if (!step) throw fail(400, "That code didn't match. Check the key and your phone's clock, then try the newest code.");
      Object.assign(a, { totp: a.totpPending, totpLast: step }); delete a.totpPending;
      keepOnlyThisSession(db, a, cookie); await store.save(db); return ok(200, me(a));
    }
    if (route === '/api/2fa/phone') {
      if (smsMode() === 'off') throw fail(400, 'Text-message codes are not set up on this site yet.');
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s().-]/g, '') : '';
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw fail(400, 'Enter your number with its country code, starting with +.');
      a.phonePending = phone; await smsSend(a, phone); await store.save(db);
      return ok(200, { sentTo: mask(phone) });
    }
    if (route === '/api/2fa/phone/confirm') {
      if (!a.phonePending || !(await smsCheck(a.phonePending, body.code))) throw fail(400, "That code didn't match. Use the newest text, or send a new one.");
      a.phone = a.phonePending; delete a.phonePending;
      keepOnlyThisSession(db, a, cookie); await store.save(db); return ok(200, me(a));
    }
    if (route === '/api/2fa/phone/remove') {
      const pw = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
      if (!crypto.timingSafeEqual(hashPassword(pw, a.salt), Buffer.from(a.hash, 'hex'))) throw fail(400, 'That password is wrong.');
      delete a.phone; await store.save(db); return ok(200, me(a));
    }
    if (route === '/api/2fa/disable') {
      const step = a.totp && checkCode(a.totp, body.code, a.totpLast);
      if (!step) throw fail(400, 'Enter a current code from your authenticator app to turn 2FA off.');
      delete a.totp; delete a.totpLast; await store.save(db); return ok(200, me(a));
    }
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
const blankDb = (db) => ({ orders: [], subscribers: [], accounts: [], sessions: [], ...db });

module.exports = { handle, priceOrder, blankDb, totp, toB32, resetLimits, lastDevCode };
