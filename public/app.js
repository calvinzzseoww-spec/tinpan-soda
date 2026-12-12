const BATCH = 14; // current batch number shown on stamps (fictional)
const canSrc = (f) => `/img/can-${f.id}.png`; // rendered in Blender, see render/cans.py

// Signature: round ink batch stamp.
let stampSeq = 0;
function stamp(label = 'TINPAN SODA CO · SMALL BATCH ·') {
  const id = `st${stampSeq++}`;
  return `<svg viewBox="0 0 120 120" aria-hidden="true">
    <defs><path id="${id}" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0"/></defs>
    <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" stroke-width="3"/>
    <circle cx="60" cy="60" r="32" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text class="stamp-text" fill="currentColor"><textPath href="#${id}" textLength="270">${label}</textPath></text>
    <text x="60" y="54" text-anchor="middle" class="stamp-text" fill="currentColor">BATCH</text>
    <text x="60" y="76" text-anchor="middle" class="stamp-num" fill="currentColor">${String(BATCH).padStart(3, '0')}</text>
  </svg>`;
}

const icon = {
  minus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

let flavours = [];


/* ---------- Effect: 3D parallax hero (mouse + scroll, layers at different depths) ---------- */
(function parallax() {
  const hero = $('[data-parallax]');
  const layers = $$('.layer', hero).map((el) => ({ el, d: +el.dataset.depth }));
  let mx = 0, my = 0, tx = 0, ty = 0, lastSy = -1, raf = 0;
  const frame = () => {
    tx += (mx - tx) * 0.08; ty += (my - ty) * 0.08; // eased follow, never snaps
    const sy = Math.min(scrollY, innerHeight);
    for (const { el, d } of layers) el.style.transform = `translate3d(${tx * d * -60}px, ${ty * d * -40 - sy * d * 0.5}px, 0)`;
    const moving = Math.abs(mx - tx) + Math.abs(my - ty) > 0.001 || sy !== lastSy;
    lastSy = sy;
    raf = moving ? requestAnimationFrame(frame) : 0;
  };
  const kick = () => { if (!raf && !reduceMotion.matches) raf = requestAnimationFrame(frame); };
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = hero.getBoundingClientRect();
    mx = (e.clientX - r.left) / r.width - 0.5; my = (e.clientY - r.top) / r.height - 0.5; kick();
  });
  hero.addEventListener('pointerleave', () => { mx = my = 0; kick(); });
  addEventListener('scroll', kick, { passive: true });
})();

/* ---------- Hero: the can drops into a puddle of its own juice, ingredients float up out of it ---------- */
const heroStage = $('[data-stage]');
let pourI = 0, pourSeq = 0, pourBusy = false, springs = [];

async function pour(i) {
  const seq = ++pourSeq;
  const f = flavours[(pourI = (i + flavours.length) % flavours.length)];
  const drop = $('.drop', heroStage), puddle = $('.puddle', heroStage), floats = $('.floats', heroStage);
  const still = reduceMotion.matches;

  // Leave: can lifts out, puddle and ingredients shrink back. Skipped if we interrupt a running change.
  if (seq > 1 && !still && !pourBusy) { // first load drops straight in
    pourBusy = true;
    await Promise.all([
      drop.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-30%)', opacity: 0 }], { duration: 240, easing: GRAVITY, fill: 'forwards' }).finished,
      puddle.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 240, easing: EASE_OUT, fill: 'forwards' }).finished,
      ...$$('li', floats).map((li) => li.animate([{ opacity: 1 }, { transform: 'scale(.7)', opacity: 0 }], { duration: 200, easing: EASE_OUT, fill: 'forwards' }).finished),
    ]).catch(() => {});
  }
  if (seq !== pourSeq) return;
  pourBusy = true;

  await Promise.all(pourImgs(f).map((src) => { const im = new Image(); im.src = src; return im.decode().catch(() => {}); }));
  if (seq !== pourSeq) return;
  heroStage.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  springs.forEach((c) => c.stop()); springs = [];
  springs = landCan(heroStage, f);
  $('[data-pour-i]').textContent = String(pourI + 1).padStart(2, '0');
  $('[data-pour-n]').textContent = String(flavours.length).padStart(2, '0');
  $('[data-pour-name]').textContent = f.name;
  $('[data-pour-meta]').textContent = `${money(f.price)} a can · ${f.kcal} kcal · ${f.note}`;
  setTimeout(() => { if (seq === pourSeq) pourBusy = false; }, still ? 0 : 1420);
}

$$('[data-pour]').forEach((b) => b.addEventListener('click', () => flavours.length && pour(pourI + +b.dataset.pour)));
let heroInView = true;
new IntersectionObserver(([en]) => { heroInView = en.isIntersecting; }, { threshold: 0.4 }).observe($('.hero'));
addEventListener('keydown', (e) => {
  if (!heroInView || !flavours.length || e.altKey || e.metaKey || e.ctrlKey) return;
  if (e.target.closest?.('input, textarea, select, dialog[open]')) return;
  if (e.key === 'ArrowRight') pour(pourI + 1);
  else if (e.key === 'ArrowLeft') pour(pourI - 1);
});

/* ---------- Effect: liquid distortion ripple on a can ---------- */
const liquidMap = $('[data-liquid-map]');
let liquidRaf = 0, liquidImg = null;
function ripple(img) {
  if (reduceMotion.matches || !finePointer.matches) return;
  cancelAnimationFrame(liquidRaf);
  if (liquidImg) liquidImg.style.filter = '';
  liquidImg = img;
  img.style.filter = 'url(#liquid) drop-shadow(0 28px 24px rgb(0 0 0 / .35))';
  const start = performance.now(), dur = 700;
  const step = (t) => {
    const p = Math.min((t - start) / dur, 1);
    liquidMap.setAttribute('scale', (Math.sin(p * Math.PI) * 26 * (1 - p * 0.4)).toFixed(2));
    if (p < 1) liquidRaf = requestAnimationFrame(step);
    else { img.style.filter = ''; liquidImg = null; }
  };
  liquidRaf = requestAnimationFrame(step);
}

/* ---------- Effect: image accordion lineup ---------- */
const narrow = matchMedia('(max-width: 860px)');
function openPanel(li) {
  if (li.classList.contains('open') || narrow.matches) return;
  $$('.panel.open').forEach((p) => p.classList.remove('open'));
  li.classList.add('open');
  ripple($('.panel-can img', li));
}

function renderLineup() {
  const list = $('[data-flavours]'), tpl = $('#flavour-tpl');
  const wasOpen = $('.panel.open')?.dataset.id;
  list.replaceChildren(...flavours.map((f, i) => {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.dataset.id = f.id;
    li.style.setProperty('--c', f.label);
    li.style.setProperty('--ink', f.ink);
    const img = $('.panel-can img', li);
    img.src = canSrc(f); img.alt = `${f.name} can`;
    const canBtn = $('.panel-can', li);
    canBtn.setAttribute('aria-label', `Look closer at ${f.name}`);
    canBtn.addEventListener('click', () => (li.classList.contains('open') || narrow.matches ? openPop(f, canBtn) : openPanel(li)));
    $('.f-name', li).textContent = f.name;
    $('.panel-tab', li).textContent = f.name;
    $('.f-note', li).textContent = f.note;
    $('.f-price', li).textContent = money(f.price);
    $('.f-kcal', li).textContent = `${f.kcal} kcal`;
    $('.more', li).addEventListener('click', () => openPop(f, canBtn));
    $('.more', li).setAttribute('aria-label', `More about ${f.name}`);
    if (f.stock <= 0) li.classList.add('soldout');
    li.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') openPanel(li); });
    li.addEventListener('focusin', () => openPanel(li));
    li.addEventListener('click', (e) => { if (e.target === li) openPanel(li); });
    if (wasOpen ? f.id === wasOpen : i === 0) li.classList.add('open');
    return li;
  }));
}

/* ---------- Effect: exploded view, driven by scroll ---------- */
(function explode() {
  const sec = $('[data-explode]');
  const lid = $('.part-lid', sec), label = $('.part-label', sec), body = $('.part-body', sec);
  const notes = [['.c-lid', 0.15], ['.c-label', 0.32], ['.c-body', 0.5], ['.c-batch', 0.68]].map(([s, at]) => [$(s, sec), at]);
  let raf = 0;
  const update = () => {
    raf = 0;
    const r = sec.getBoundingClientRect();
    const p = Math.min(Math.max(-r.top / (r.height - innerHeight), 0), 1);
    const e = reduceMotion.matches ? (p > 0.15 ? 1 : 0) : 1 - Math.pow(1 - Math.min(p / 0.7, 1), 3); // ease-out
    lid.style.transform = `translateY(${e * -18}%) rotate(${e * -10}deg)`;
    label.style.transform = `translateX(${e * -4}%) scale(${1 + e * 0.14}) rotate(${e * 4}deg)`;
    body.style.transform = `translateY(${e * 16}%) rotate(${e * 6}deg)`;
    for (const [el, at] of notes) el.classList.toggle('on', p >= at);
  };
  addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
  update();
})();

function change(id, delta) {
  const f = flavours.find((x) => x.id === id);
  const qty = Math.max(0, Math.min((crate.get(id) || 0) + delta, f.stock, 48));
  qty ? crate.set(id, qty) : crate.delete(id);
  saveCrate();
  renderCrate();
}

let quoteSeq = 0, promo = ''; // promo: the applied code; the server checks it and works out the discount
async function renderCrate() {
  const items = [...crate].map(([id, qty]) => ({ id, qty }));
  $('[data-count]').textContent = items.reduce((s, i) => s + i.qty, 0);
  $('[data-crate-empty]').hidden = items.length > 0;
  $('[data-totals]').hidden = items.length === 0;
  $('[data-place]').disabled = items.length === 0;
  $('[data-crate]').replaceChildren(...items.map(({ id, qty }) => {
    const f = flavours.find((x) => x.id === id);
    const li = document.createElement('li');
    li.className = 'crate-item';
    li.style.setProperty('--c', f.label);
    li.innerHTML = `<span class="ol-art"><img src="${canSrc(f)}" alt="" width="800" height="1200"></span>
      <span class="ol-name"><strong>${esc(f.name)}</strong><span>${money(f.price)} a can</span></span>
      <span class="stepper"><button type="button" aria-label="One less ${esc(f.name)}">${icon.minus}</button><output aria-live="polite">${qty}</output><button type="button" aria-label="One more ${esc(f.name)}">${icon.plus}</button></span>
      <span class="line-total">${money(f.price * qty)}</span>
      <button class="remove" type="button" aria-label="Remove ${esc(f.name)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    const [less, more, remove] = li.querySelectorAll('button');
    less.onclick = () => change(id, -1);
    more.onclick = () => change(id, 1);
    remove.onclick = () => change(id, -qty);
    return li;
  }));
  if (!items.length) return;
  const seq = ++quoteSeq; // ignore stale quotes when clicking fast
  try {
    const q = await api('/api/quote', { items, promo });
    if (seq !== quoteSeq) return;
    tick($('[data-subtotal]'), q.subtotal);
    $('[data-shipping]').textContent = q.shipping ? money(q.shipping) : 'Free';
    $('[data-discount-row]').hidden = !q.discount;
    $('[data-discount]').textContent = `−${money(q.discount)}`;
    $('[data-discount-label]').textContent = q.promo ? `Promo ${q.promo}` : 'Discount';
    tick($('[data-total]'), q.total);
  } catch (e) { say($('[data-checkout-msg]'), e.message, 'error'); }
}

/* ---------- More info: a box over the page with the drink, what's in it, why you'll like it, and add to crate ---------- */
const pop = $('[data-pop]');
const TASTE = [['sweet', 'Sweet'], ['sour', 'Sour'], ['bitter', 'Bitter'], ['spice', 'Spice']];
let popF = null, popQty = 1, popSprings = [];
const popRoom = () => Math.max(0, Math.min(popF.stock, 48) - (crate.get(popF.id) || 0)); // same caps as change()

function renderBuy() {
  const room = popRoom();
  popQty = Math.max(1, Math.min(popQty, room || 1));
  $('[data-pop-qty-n]').textContent = popQty;
  $('[data-pop-buy-price]').textContent = `${money(popF.price * popQty)}${popQty > 1 ? ` for ${popQty}` : ' a can'}`;
  $('[data-pop-qty="-1"]').disabled = popQty <= 1;
  $('[data-pop-qty="1"]').disabled = popQty >= room;
  $('[data-pop-add]').disabled = room === 0;
  $('[data-pop-add-label]').textContent = popF.stock < 1 ? 'Sold out this batch' : room === 0 ? 'Crate limit reached' : 'Add to crate';
}

function openPop(f, from) {
  popF = f; popQty = 1;
  pop.style.setProperty('--flavour', f.label);
  $('[data-pop-stamp]').innerHTML = stamp();
  $('[data-pop-name]').textContent = f.name;
  $('[data-pop-note]').textContent = f.note;
  $('[data-pop-chips]').innerHTML = [`${money(f.price)} a can`, `${f.kcal} kcal`, '330 ml', f.stock < 1 ? 'Sold out this batch' : `${f.stock} left in this batch`].map((t) => `<li>${esc(t)}</li>`).join('');
  $('[data-pop-about]').textContent = f.about;
  $('[data-pop-ing]').innerHTML = f.ingredients.map((g) => `
    <li><div class="ing-art"><img src="/img/ing-${g.img}.png" alt="" width="600" height="600"></div><h4>${esc(g.name)}</h4><p>${esc(g.note)}</p></li>`).join('');
  const facts = [[f.kcal, 'kcal', 'Calories'], [f.sugar, 'g', 'Sugar'], [f.caffeine, 'mg', f.caffeine ? 'Caffeine, from kola nut' : 'Caffeine'], [100, '%', 'Plant based']];
  $('[data-pop-facts]').innerHTML = facts.map(([n, unit, label]) => `<div class="fact"><dt>${esc(label)}</dt><dd><span class="fact-n">${n}</span><span class="fact-u">${unit}</span></dd></div>`).join('');
  $('[data-pop-taste]').innerHTML = TASTE.map(([k, label]) => `<div class="t-row"><dt>${label}</dt><dd><span class="t-bar" aria-hidden="true"><i></i></span><span class="sr">${f.taste[k]} out of 5</span></dd></div>`).join('');
  $$('[data-pop-taste] .t-bar i').forEach((b, k) => b.style.setProperty('--v', f.taste[TASTE[k][0]] / 5)); // CSP blocks inline style attributes
  $('[data-pop-buy-can]').src = canSrc(f);
  $('[data-pop-buy-name]').textContent = f.name;
  renderBuy();

  pop.classList.remove('closing');
  pop.showModal();
  $('[data-pop-scroll]').scrollTop = 0;
  const card = $('.pop-card'), r = from.getBoundingClientRect(), c = card.getBoundingClientRect();
  card.style.setProperty('--origin', `${r.left + r.width / 2 - c.left}px ${r.top + r.height / 2 - c.top}px`);
  popSprings.forEach((s) => s.stop());
  popSprings = landCan($('[data-pop-can-stage]'), f, { tags: false });
  if (reduceMotion.matches) return;
  // Copy rises in after the box opens, numbers count up, taste bars fill.
  Motion.animate($$('.pop-info > *, .pop-sec'), { opacity: [0, 1], y: [14, 0] }, { duration: 0.5, ease: EASE, delay: Motion.stagger(0.05, { startDelay: 0.2 }) });
  $$('.fact-n', pop).forEach((n, k) => { const to = +n.textContent; Motion.animate(0, to, { duration: 1, delay: 0.4 + k * 0.08, ease: EASE, onUpdate: (v) => (n.textContent = Math.round(v)) }); });
  Motion.animate($$('.t-bar i', pop), { scaleX: [0, 1] }, { type: 'spring', bounce: 0.25, duration: 0.9, delay: Motion.stagger(0.08, { startDelay: 0.5 }) });
}
// Every centred box (More info, crate, tracking, sign up) is a <dialog class="pop"> and closes the same way.
function closeBox(d) {
  if (!d.open || d.classList.contains('closing')) return;
  if (reduceMotion.matches) return d.close();
  d.classList.add('closing');
  setTimeout(() => { d.close(); d.classList.remove('closing'); }, 180);
}
const closePop = () => closeBox(pop);
function openBox(name) {
  $$('dialog.pop[open]').forEach(closeBox);
  const d = $(`[data-box="${name}"]`);
  d.classList.remove('closing'); d.showModal();
  if (name === 'track') renderOrders();
  return d;
}
$$('[data-pop-qty]').forEach((b) => b.addEventListener('click', () => { popQty += +b.dataset.popQty; renderBuy(); }));
$('[data-pop-add]').addEventListener('click', () => {
  const add = Math.min(popQty, popRoom());
  if (!add) return;
  crate.set(popF.id, (crate.get(popF.id) || 0) + add); saveCrate(); renderCrate();
  closePop(); // done here: the box closes and the can flies into the crate count
  flyToCrate($('[data-pop-buy-can]'));
});
$('[data-pour-more]').addEventListener('click', (e) => flavours.length && openPop(flavours[pourI], e.currentTarget));
$('[data-pop-close]').addEventListener('click', closePop);
$$('dialog.pop').forEach((d) => {
  d.addEventListener('cancel', (e) => { e.preventDefault(); closeBox(d); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-box-close]')) closeBox(d); });
});
// Links to #crate and #track (header, "Go to checkout") open their box instead of scrolling.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href="#crate"], a[href="#track"]');
  if (!a) return;
  e.preventDefault();
  openBox(a.getAttribute('href').slice(1));
});

/* ---------- Sign up lives on its own page (/signup). Checkout sends people there once, then they come back here. ---------- */
const account = () => JSON.parse(localStorage.getItem('tinpan-account') || 'null');
(function welcome() {
  const acc = account(), link = $('[data-account-link]');
  if (acc?.guest) {
    link.textContent = 'Sign out'; link.title = 'Browsing as a guest';
    link.addEventListener('click', () => localStorage.removeItem('tinpan-account')); // then /signup shows again
  } else if (acc) {
    link.textContent = 'Account'; link.title = `Signed in as ${acc.name}`; link.href = '/signup?step=security';
    api('/api/me').catch(() => { localStorage.removeItem('tinpan-account'); link.textContent = 'Sign in'; link.href = '/signup?step=signin'; }); // session expired or signed out elsewhere
  }
  const draft = JSON.parse(sessionStorage.getItem('tinpan-checkout') || 'null'), form = $('[data-checkout]');
  if (draft) { for (const k of ['name', 'email', 'address']) if (draft[k]) form[k].value = draft[k]; sessionStorage.removeItem('tinpan-checkout'); }
  if (acc && !acc.guest) { form.name.value ||= acc.name; form.email.value ||= acc.email; }
  const box = { '#crate': 'crate', '#track': 'track' }[location.hash];
  if (box) {
    history.replaceState(null, '', location.pathname); // so a refresh doesn't reopen it
    addEventListener('load', () => {
      openBox(box);
      if (draft && acc) say($('[data-checkout-msg]'), `You're in${acc.guest ? ' as a guest' : `, ${acc.name.split(' ')[0]}`}. Check your details and place your order.`, 'ok');
    }, { once: true });
  }
})();

/* ---------- Promo code ---------- */
function showPromo() {
  $('[data-promo]').hidden = !!promo;
  $('[data-promo-on]').hidden = !promo;
  $('[data-promo-code]').textContent = promo;
}
$('[data-promo]').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('[data-promo-msg]'), code = e.target.code.value.trim().toUpperCase();
  if (!code) return say(msg, 'Type a promo code first.', 'error');
  try {
    const q = await api('/api/quote', { items: [...crate].map(([id, qty]) => ({ id, qty })), promo: code });
    promo = q.promo; e.target.reset(); say(msg, `${q.promoLabel}: you save ${money(q.discount)}.`, 'ok');
    showPromo(); renderCrate();
  } catch (err) { say(msg, err.message, 'error'); }
});
$('[data-promo-remove]').addEventListener('click', () => { promo = ''; say($('[data-promo-msg]'), ''); showPromo(); renderCrate(); });

/* ---------- Forms ---------- */
$('[data-checkout]').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, msg = $('[data-checkout-msg]');
  let bad = null;
  for (const el of form.elements) if (el.name) { const ok = el.checkValidity(); el.setAttribute('aria-invalid', !ok); if (!ok && !bad) bad = el; }
  if (bad) { say(msg, 'Add your name, a valid email and a delivery address.', 'error'); return bad.focus(); }
  if (!account()) { // sign up or go guest first, on its own page, then come back to the crate
    sessionStorage.setItem('tinpan-checkout', JSON.stringify(Object.fromEntries(new FormData(form))));
    return location.assign('/signup?next=crate');
  }
  const btn = $('[data-place]'); btn.disabled = true; btn.textContent = 'Placing order…';
  try {
    const data = Object.fromEntries(new FormData(form));
    const order = await api('/api/orders', { ...data, promo, items: [...crate].map(([id, qty]) => ({ id, qty })) });
    crate.clear(); localStorage.removeItem('tinpan-crate'); form.reset(); promo = ''; showPromo(); say($('[data-promo-msg]'), '');
    msg.className = 'msg';
    msg.innerHTML = `<span class="ticket">${stamp('ORDER RECEIVED · THANK YOU ·')}<span><strong>${esc(order.id)}</strong><span class="t-sub">Order received, ${money(order.total)}. Keep this number to track it.</span></span></span>`;
    rememberOrder(order.id);
    flavours = await api('/api/flavours'); renderLineup(); renderCrate();
  } catch (err) { say(msg, err.message, 'error'); }
  btn.textContent = 'Place order'; btn.disabled = crate.size === 0;
});

/* ---------- Your orders: cards for orders placed in this browser, plus search by order number ---------- */
const myOrders = () => JSON.parse(localStorage.getItem('tinpan-orders') || '[]');
const rememberOrder = (id) => localStorage.setItem('tinpan-orders', JSON.stringify([id, ...myOrders().filter((x) => x !== id)].slice(0, 20)));
const STEPS = ['Received', 'Packed', 'On its way', 'Delivered'];

function orderCard(o) {
  const at = STEPS.findIndex((s) => s.toLowerCase() === o.status) + 1 || 1;
  const cans = o.lines.reduce((s, l) => s + l.qty, 0);
  return `<li class="order">
    <div class="order-top">
      <div><strong class="order-id">${esc(o.id)}</strong><span class="order-date">${new Date(o.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · ${cans} can${cans > 1 ? 's' : ''}</span></div>
      <span class="status"><i aria-hidden="true"></i>${STEPS[at - 1]}</span>
    </div>
    <ol class="tracker" aria-label="Order progress: step ${at} of ${STEPS.length}">${STEPS.map((s, k) => `<li class="${k < at ? 'done' : ''}">${s}</li>`).join('')}</ol>
    <ul class="order-lines">${o.lines.map((l) => {
      const f = flavours.find((x) => x.id === l.id);
      return `<li><span class="ol-art" data-c="${f ? f.label : ''}"><img src="/img/can-${esc(l.id)}.png" alt="" width="800" height="1200" loading="lazy"></span>
        <span class="ol-name"><strong>${esc(l.name)}</strong><span>${l.qty} × ${money(l.each)}</span></span><span class="ol-total">${money(l.total)}</span></li>`;
    }).join('')}</ul>
    <dl class="order-sum">
      <div><dt>Subtotal</dt><dd>${money(o.subtotal)}</dd></div>
      ${o.discount ? `<div class="disc"><dt>Promo ${esc(o.promo)}</dt><dd>−${money(o.discount)}</dd></div>` : ''}
      <div><dt>Delivery</dt><dd>${o.shipping ? money(o.shipping) : 'Free'}</dd></div>
      <div class="grand"><dt>Total</dt><dd>${money(o.total)}</dd></div>
    </dl>
  </li>`;
}
async function renderOrders() {
  const list = $('[data-orders]'), mine = account()?.email ? await api('/api/orders/mine').catch(() => []) : [];
  const ids = [...new Set([...mine, ...myOrders()])].slice(0, 30); // account orders from any device, plus ones placed here
  const orders = (await Promise.all(ids.map((id) => api(`/api/orders/${id}`).catch(() => null)))).filter(Boolean);
  list.innerHTML = orders.map(orderCard).join('');
  $$('.ol-art', list).forEach((el) => el.dataset.c && el.style.setProperty('--c', el.dataset.c)); // CSP blocks inline style attributes
  $('[data-orders-empty]').hidden = orders.length > 0;
  if (!reduceMotion.matches && orders.length) Motion.animate($$('.order', list), { opacity: [0, 1], y: [16, 0] }, { duration: 0.45, ease: EASE, delay: Motion.stagger(0.06) });
}
$('[data-news]').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, msg = $('[data-news-msg]');
  if (!form.email.checkValidity()) return say(msg, 'That email address looks wrong.', 'error');
  if (!form.consent.checked) return say(msg, 'Tick the box so we know you want the emails.', 'error');
  try { await api('/api/newsletter', { email: form.email.value, consent: true }); form.reset(); say(msg, "You're on the list. Expect one email per new batch.", 'ok'); }
  catch (err) { say(msg, err.message, 'error'); }
});

api('/api/flavours')
  .then((data) => {
    flavours = data; for (const id of crate.keys()) if (!flavours.some((f) => f.id === id)) crate.delete(id); renderLineup(); renderCrate(); pour(0);
    flavours.forEach((f) => pourImgs(f).forEach((src) => { new Image().src = src; })); // warm the cache so arrows feel instant
  })
  .catch(() => { $('[data-flavours]').innerHTML = '<li class="loading">Couldn\'t load the lineup. Refresh to try again.</li>'; });

/* ---------- Scroll motion (Motion inView). Patterns after 21st.dev's "Vertical Cut Reveal", "Blur Reveal" and number tickers ---------- */
if (!reduceMotion.matches) {
  $$('main section:not(.hero) h2').forEach(cutReveal); // sections inside boxes are not in main
  $$('.section-head > p, .news-copy > p:first-of-type, .news form, .foot > p').forEach((el) => blurReveal(el));
  const lineupList = $('[data-flavours]');
  new MutationObserver((_, mo) => { if (lineupList.children.length > 1) { mo.disconnect(); blurReveal(lineupList, { children: true }); } }).observe(lineupList, { childList: true });
}

/* ---------- Effects: particle portrait (newsletter can) and dither explosion (footer wordmark) ---------- */
// Each turns an element into particles on a canvas laid over it. They fly in when scrolled into view, scatter from the
// pointer, and hand back to the crisp original once they settle, so the resting page shows the real image and text.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; // 4x4 ordered-dither thresholds

function particleField(el, host, { step, size, paint, start, dither = false }) {
  const cv = document.createElement('canvas'); cv.className = 'pfield'; cv.setAttribute('aria-hidden', 'true');
  el.after(cv);
  const ctx = cv.getContext('2d');
  let parts = [], raf = 0, mouse = null, reveal = 1, t0 = 0, W = 0, H = 0, dpr = 1;

  function build() {
    W = el.offsetWidth; H = el.offsetHeight; dpr = Math.min(devicePixelRatio, 2);
    const cs = getComputedStyle(el);
    Object.assign(cv.style, { left: el.offsetLeft + 'px', top: el.offsetTop + 'px', width: W + 'px', height: H + 'px', rotate: cs.rotate, filter: cs.filter, zIndex: cs.zIndex });
    cv.width = W * dpr; cv.height = H * dpr;
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const o = off.getContext('2d', { willReadFrequently: true }); paint(o, W, H);
    const img = o.getImageData(0, 0, W, H).data;
    parts = [];
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
      const i = ((y | 0) * W + (x | 0)) * 4;
      if (img[i + 3] < 128) continue;
      const gx = Math.round(x / step), gy = Math.round(y / step);
      parts.push({ tx: x, ty: y, x, y, vx: 0, vy: 0, c: `rgb(${img[i]},${img[i + 1]},${img[i + 2]})`, d: BAYER[(gy % 4) * 4 + (gx % 4)] });
    }
  }
  function show(canvas) { cv.style.visibility = canvas ? 'visible' : 'hidden'; el.style.visibility = canvas ? 'hidden' : 'visible'; }
  function frame(now) {
    reveal = dither ? Math.min(1, (now - t0) / 1100) : 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    let energy = 0;
    for (const p of parts) {
      if (mouse) {
        const dx = p.x - mouse.x, dy = p.y - mouse.y, d = Math.hypot(dx, dy), R = 140;
        if (d < R && d > 0.1) { const f = (1 - d / R) * (dither ? 9 : 5); p.vx += (dx / d) * f; p.vy += (dy / d) * f; }
      }
      p.vx = (p.vx + (p.tx - p.x) * 0.06) * 0.82; p.vy = (p.vy + (p.ty - p.y) * 0.06) * 0.82;
      p.x += p.vx; p.y += p.vy;
      energy += Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y);
      if (reveal * 16 <= p.d) continue; // dither: cells switch on in ordered-dither order
      ctx.fillStyle = p.c; ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }
    if (!mouse && reveal >= 1 && energy / parts.length < 0.05) { raf = 0; show(false); return; }
    raf = requestAnimationFrame(frame);
  }
  function run() { show(true); if (!raf) raf = requestAnimationFrame(frame); }

  el.style.visibility = 'hidden';
  Motion.inView(el, () => {
    build();
    for (const p of parts) start(p, W, H);
    t0 = performance.now(); run();
  }, { amount: 0.3 });
  addEventListener('resize', () => { if (!raf && parts.length) build(); }, { passive: true });
  host.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !parts.length) return;
    const r = cv.getBoundingClientRect(), a = -parseFloat(getComputedStyle(cv).rotate || 0) * Math.PI / 180;
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); // undo the CSS rotate
    mouse = { x: dx * Math.cos(a) - dy * Math.sin(a) + W / 2, y: dx * Math.sin(a) + dy * Math.cos(a) + H / 2 };
    run();
  });
  host.addEventListener('pointerleave', () => { mouse = null; });
}

if (!reduceMotion.matches) {
  // Particle portrait: the can assembles from a scattered cloud of its own colours.
  const newsCan = $('.news-can');
  newsCan.decode().catch(() => {}).then(() => particleField(newsCan, $('.news'), {
    step: 5, size: 4.2,
    paint: (o, W, H) => o.drawImage(newsCan, 0, 0, W, H),
    start: (p, W, H) => { p.x = p.tx + (Math.random() - 0.5) * W * 2.2; p.y = p.ty + (Math.random() - 0.5) * H * 1.2; },
  }));
  // Dither explosion: the wordmark flies back together from a blast, switching on in a dither pattern.
  const word = $('.foot .big');
  document.fonts.ready.then(() => particleField(word, $('.foot-stage'), {
    step: 7, size: 6, dither: true,
    paint: (o, W, H) => {
      const cs = getComputedStyle(word);
      o.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; o.letterSpacing = cs.letterSpacing; o.fillStyle = cs.color;
      const m = o.measureText(word.textContent);
      o.fillText(word.textContent, 0, (H - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent);
    },
    start: (p, W, H) => { const k = 1.6 + Math.random() * 1.6; p.x = W / 2 + (p.tx - W / 2) * k; p.y = H / 2 + (p.ty - H / 2) * k * 2; },
  }));
}
