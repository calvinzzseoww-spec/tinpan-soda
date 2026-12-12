// Run: node test.js — self-check for pricing and the API.
const assert = require('node:assert');
const os = require('node:os'), path = require('node:path');
process.env.DB_FILE = path.join(os.tmpdir(), `tinpan-test-${Date.now()}.json`);
const { server, priceOrder } = require('./server');

const q = priceOrder([{ id: 'yuzu-lemongrass', qty: 2 }]);
assert.deepStrictEqual([q.subtotal, q.shipping, q.total], [7, 4.5, 11.5]);
assert.strictEqual(priceOrder([{ id: 'yuzu-lemongrass', qty: 10 }]).shipping, 0); // free shipping at 30+
assert.throws(() => priceOrder([]), /empty/);
const p = priceOrder([{ id: 'yuzu-lemongrass', qty: 2 }], ' tinpan10 ');
assert.deepStrictEqual([p.promo, p.discount, p.total], ['TINPAN10', 0.7, 10.8]); // 7 - 0.70 + 4.50 delivery
assert.throws(() => priceOrder([{ id: 'yuzu-lemongrass', qty: 2 }], 'FREESODA'), /promo/);
assert.throws(() => priceOrder([{ id: 'nope', qty: 1 }]), /Unknown/);
assert.throws(() => priceOrder([{ id: 'yuzu-lemongrass', qty: 1.5 }]), /Quantity/);
assert.throws(() => priceOrder([{ id: 'cucumber-mint-tonic', qty: 1 }]), /left/);
assert.throws(() => priceOrder([{ id: 'smoked-pineapple', qty: 40 }, { id: 'smoked-pineapple', qty: 40 }]), /once/); // no stock bypass

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  try {
    assert.strictEqual((await (await fetch(base + '/api/flavours')).json()).length, 6);
    const bad = await post('/api/orders', { name: 'A', address: 'B', email: 'x', items: [{ id: 'yuzu-lemongrass', qty: 1 }] });
    assert.strictEqual(bad.status, 400);
    const ok = await (await post('/api/orders', { name: 'A', address: 'B', email: 'a@b.co', items: [{ id: 'yuzu-lemongrass', qty: 1 }] })).json();
    assert.match(ok.id, /^TP-[0-9A-F]{8}$/);
    const got = await (await fetch(`${base}/api/orders/${ok.id}`)).json();
    assert.deepStrictEqual([got.status, got.subtotal, got.shipping, got.total], ['received', 3.5, 4.5, 8]);
    assert.ok(!('email' in got) && !('address' in got)); // tracking by number must not leak personal details
    const acc = { name: 'A', email: 'Sam@B.co', password: 'longenough1' };
    assert.strictEqual((await post('/api/accounts', acc)).status, 201);
    assert.strictEqual((await post('/api/accounts', { ...acc, email: 'sam@b.co' })).status, 400); // same email, any case
    assert.strictEqual((await post('/api/accounts', { ...acc, email: 'c@d.co', password: 'short' })).status, 400);
    assert.ok(!require('node:fs').readFileSync(process.env.DB_FILE, 'utf8').includes('longenough1')); // password is hashed
    assert.strictEqual((await post('/api/newsletter', { email: 'a@b.co' })).status, 400); // no consent
    assert.strictEqual((await post('/api/newsletter', { email: 'a@b.co', consent: true })).status, 200);
    assert.strictEqual((await fetch(base + '/../server.js')).status !== 200, true);
    assert.strictEqual((await fetch(base + '/%')).status, 400); // malformed URL must not crash
    assert.strictEqual((await fetch(base + '/img/hero-can.png')).status, 200);
    // Guardrails: the server ignores prices, discounts and prototype tricks sent by the visitor.
    const forged = await (await post('/api/orders', { name: 'A', address: 'B', email: 'a@b.co', discount: 99, total: 0, items: [{ id: 'yuzu-lemongrass', qty: 1, each: 0 }] })).json();
    assert.strictEqual(forged.total, 8);
    const proto = await fetch(base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"__proto__":{"isAdmin":true},"name":"A","address":"B","email":"a@b.co","items":[{"id":"yuzu-lemongrass","qty":1}]}' });
    assert.strictEqual(proto.status, 201);
    assert.strictEqual(({}).isAdmin, undefined);
    // 10 writes a minute per visitor: 9 above, so the 10th passes and the 11th is refused.
    assert.strictEqual((await post('/api/newsletter', { email: 'e@f.co', consent: true })).status, 200);
    assert.strictEqual((await post('/api/newsletter', { email: 'e@f.co', consent: true })).status, 429);
    assert.strictEqual((await post('/api/quote', { items: [{ id: 'yuzu-lemongrass', qty: 1 }] })).status, 200); // quotes are not limited
    assert.match((await fetch(base + '/')).headers.get('content-security-policy'), /frame-ancestors 'none'/);

    // Sign-in, sessions and 2FA.
    const { totp, toB32, resetLimits } = require('./api.js');
    assert.strictEqual(totp(toB32(Buffer.from('12345678901234567890')), 1), '287082'); // RFC 6238 test vector
    resetLimits();
    const as = (cookie) => ({ headers: { cookie } });
    const postAs = (cookie, p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(b) });
    const jar = (res) => (res.headers.get('set-cookie') || '').split(';')[0];
    const su = await post('/api/accounts', { name: 'Kim', email: 'kim@b.co', password: 'kimpassword1' });
    const c1 = jar(su);
    assert.match(su.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    assert.strictEqual((await (await fetch(base + '/api/me', as(c1))).json()).twofa, false);
    assert.strictEqual((await fetch(base + '/api/me')).status, 401);
    assert.strictEqual((await fetch(base + '/api/me', as('tinpan_session=forged'))).status, 401);
    const wrongPw = await (await post('/api/login', { email: 'kim@b.co', password: 'nope-nope' })).json();
    const noUser = await (await post('/api/login', { email: 'nobody@b.co', password: 'nope-nope' })).json();
    assert.strictEqual(wrongPw.error, noUser.error); // doesn't reveal which emails have accounts
    const mineOrder = await (await postAs(c1, '/api/orders', { name: 'Kim', address: 'B', email: 'kim@b.co', items: [{ id: 'yuzu-lemongrass', qty: 1 }] })).json();
    assert.deepStrictEqual(await (await fetch(base + '/api/orders/mine', as(c1))).json(), [mineOrder.id]);
    assert.strictEqual((await fetch(base + '/api/orders/mine')).status, 401);
    assert.strictEqual((await post('/api/2fa/setup', {})).status, 401); // needs a session
    const { secret } = await (await postAs(c1, '/api/2fa/setup', {})).json();
    assert.strictEqual((await postAs(c1, '/api/2fa/enable', { code: '000000' })).status, 400);
    const step = Math.floor(Date.now() / 30000);
    assert.strictEqual((await (await postAs(c1, '/api/2fa/enable', { code: totp(secret, step) })).json()).twofa, true);
    resetLimits();
    const needs = await post('/api/login', { email: 'kim@b.co', password: 'kimpassword1' });
    assert.strictEqual(needs.status, 401);
    assert.strictEqual((await needs.json()).needsCode, true); // password alone is not enough
    assert.strictEqual((await post('/api/login', { email: 'kim@b.co', password: 'kimpassword1', code: totp(secret, step) })).status, 401); // code already used
    const li = await post('/api/login', { email: 'kim@b.co', password: 'kimpassword1', code: totp(secret, step + 1) });
    assert.strictEqual(li.status, 200);
    const c2 = jar(li);
    assert.strictEqual((await post('/api/login', { email: 'kim@b.co', password: 'kimpassword1', code: totp(secret, step + 1) })).status, 401); // replay refused
    const out = await postAs(c2, '/api/logout', {});
    assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
    assert.strictEqual((await fetch(base + '/api/me', as(c2))).status, 401); // the old cookie no longer works
    resetLimits();
    for (let i = 0; i < 4; i++) await post('/api/login', { email: 'kim@b.co', password: 'wrong-guess' }); // 1 miss since the last good sign-in (the replay) + 4 = 5
    assert.strictEqual((await post('/api/login', { email: 'kim@b.co', password: 'kimpassword1', code: totp(secret, step + 2) })).status, 429); // locked even with the right details

    // Text-message codes (dev mode: the server prints them instead of texting).
    const { lastDevCode } = require('./api.js');
    resetLimits();
    const c3 = jar(await post('/api/accounts', { name: 'Pat', email: 'pat@b.co', password: 'patpassword1' }));
    assert.strictEqual((await (await fetch(base + '/api/me', as(c3))).json()).sms, true);
    assert.strictEqual((await postAs(c3, '/api/2fa/phone', { phone: '12345' })).status, 400); // needs +country code
    assert.strictEqual((await postAs(c3, '/api/2fa/phone', { phone: '+1 555 123 4567' })).status, 200);
    assert.strictEqual((await postAs(c3, '/api/2fa/phone/confirm', { code: '000000' })).status, 400);
    assert.strictEqual((await (await postAs(c3, '/api/2fa/phone/confirm', { code: lastDevCode('+15551234567') })).json()).phone, '•••• 4567');
    const patLogin = { email: 'pat@b.co', password: 'patpassword1' };
    const texted = await (await post('/api/login', patLogin)).json();
    assert.deepStrictEqual([texted.needsCode, texted.texted], [true, true]);
    assert.strictEqual((await post('/api/login', { ...patLogin, code: '000000' })).status, 401);
    const smsCode = lastDevCode('+15551234567');
    assert.strictEqual((await post('/api/login', { ...patLogin, code: smsCode })).status, 200);
    assert.strictEqual((await post('/api/login', { ...patLogin, code: smsCode })).status, 401); // a texted code works once
    resetLimits();
    for (let i = 0; i < 3; i++) await post('/api/login', patLogin); // 2 texts so far + 3 = the hourly cap of 5
    assert.strictEqual((await post('/api/login', patLogin)).status, 429);
    assert.strictEqual((await postAs(c3, '/api/2fa/phone/remove', { password: 'wrong-one' })).status, 400);
    assert.strictEqual((await (await postAs(c3, '/api/2fa/phone/remove', { password: 'patpassword1' })).json()).phone, null);
    console.log('All checks passed.');
  } finally { server.close(); }
});
