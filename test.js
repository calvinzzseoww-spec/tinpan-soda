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
    console.log('All checks passed.');
  } finally { server.close(); }
});
