/* Helpers loaded before app.js (classic script, so its top-level names are visible there). */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const money = (n) => '$' + n.toFixed(2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const GRAVITY = 'cubic-bezier(0.55, 0, 1, 0.45)'; // accelerates like a fall

// Crate lives in localStorage so it survives moving between pages.
const crate = new Map(JSON.parse(localStorage.getItem('tinpan-crate') || '[]'));
const saveCrate = () => localStorage.setItem('tinpan-crate', JSON.stringify([...crate]));
const crateCount = () => [...crate.values()].reduce((s, q) => s + q, 0);

function pourImgs(f) { return [`/img/drop-${f.id}.png`, `/img/puddle-${f.id}.png`, ...f.ingredients.map((g) => `/img/ing-${g.img}.png`)]; }

function splash(stage, color) {
  const box = $('.splash', stage), w = stage.offsetWidth;
  for (let k = 0; k < 12; k++) {
    const i = document.createElement('i');
    const a = Math.PI * (0.05 + 0.9 * Math.random()), d = w * (0.18 + Math.random() * 0.28), s = 0.4 + Math.random() * 0.9;
    i.style.background = color; box.append(i);
    const dx = Math.cos(a) * d * (k % 2 ? 1 : -1), up = -Math.sin(a) * d * 0.7;
    i.animate([
      { transform: `translate(0, 0) scale(${s})`, opacity: 1 },
      { transform: `translate(${dx * 0.6}px, ${up}px) scale(${s})`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dx}px, ${w * 0.06}px) scale(${s * 0.4})`, opacity: 0 },
    ], { duration: 650 + Math.random() * 200, easing: 'cubic-bezier(0.33, 0, 0.67, 1)' }).finished.then(() => i.remove());
  }
}

// Fill a .stage with flavour f, then drop the can into its puddle: fall, squash, the juice spreads and splashes,
// ingredients spring up out of it. Returns the Motion controls so a caller can stop them if it interrupts.
function landCan(stage, f, { tags = true } = {}) {
  const drop = $('.drop', stage), puddle = $('.puddle', stage), floats = $('.floats', stage);
  drop.style.transform = puddle.style.transform = puddle.style.opacity = '';
  drop.src = `/img/drop-${f.id}.png`; drop.alt = `A can of Tinpan ${f.name}`;
  puddle.src = `/img/puddle-${f.id}.png`;
  floats.innerHTML = f.ingredients.map((g) => `<li><img src="/img/ing-${g.img}.png" alt="" width="600" height="600">${tags ? `<span class="tag"><strong>${esc(g.name)}</strong><span>${esc(g.note)}</span></span>` : ''}</li>`).join('');
  if (reduceMotion.matches) { stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); return []; }

  const springs = [], spring = (el, values, opts) => springs.push(Motion.animate(el, values, { type: 'spring', ...opts })); // Motion (motion.dev), served from /vendor
  const LAND = 520;
  drop.animate([{ transform: 'translateY(-120vh) rotate(-6deg)' }, { transform: 'none' }], { duration: LAND, easing: GRAVITY });
  spring(drop, { scaleX: [1.08, 1], scaleY: [0.88, 1] }, { delay: LAND / 1000, bounce: 0.55, duration: 0.7 });
  puddle.style.opacity = '0';
  spring(puddle, { scaleX: [0.12, 1], scaleY: [0.08, 1], opacity: [0, 1] }, { delay: (LAND - 40) / 1000, bounce: 0.3, duration: 0.8, opacity: { duration: 0.2 } });
  const t = setTimeout(() => stage.isConnected && splash(stage, f.label), LAND - 20);
  springs.push({ stop: () => clearTimeout(t) });

  const sw = stage.offsetWidth, sh = stage.offsetHeight;
  $$('li', floats).forEach((li, k) => {
    const dx = sw / 2 - (li.offsetLeft + li.offsetWidth / 2), dy = sh * 0.8 - (li.offsetTop + li.offsetHeight / 2);
    li.style.opacity = '0';
    spring(li, { x: [dx, 0], y: [dy, 0], scale: [0.25, 1], opacity: [0, 1] }, { delay: (LAND + 60 + k * 90) / 1000, bounce: 0.35, duration: 0.9, opacity: { duration: 0.25 } });
    const tag = $('.tag', li);
    if (tag) tag.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: LAND + 560 + k * 90, easing: EASE_OUT, fill: 'backwards' });
  });
  return springs;
}

/* ---------- Motion: the can flies from where you clicked into the crate button ---------- */
function flyToCrate(fromImg) {
  const target = $('[data-crate-link]');
  const count = $('[data-count]');
  const bump = () => { count.classList.remove('bump'); void count.offsetWidth; count.classList.add('bump'); };
  if (!fromImg || reduceMotion.matches || !target.offsetParent) return bump();
  const a = fromImg.getBoundingClientRect(), b = target.getBoundingClientRect();
  const flyer = document.createElement('img');
  flyer.className = 'flyer'; flyer.src = fromImg.currentSrc || fromImg.src; flyer.alt = '';
  Object.assign(flyer.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  (fromImg.closest('dialog[open]:not(.closing)') || document.body).append(flyer); // an open dialog is in the top layer, so fly inside it; one that is closing is about to vanish
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  flyer.animate([
    { transform: 'translate(0,0) rotate(0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 80}px) rotate(-20deg) scale(.45)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) rotate(-35deg) scale(.08)`, opacity: 0.2 },
  ], { duration: 600, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' }).finished.then(() => { flyer.remove(); bump(); });
}

/* ---------- Scroll motion helpers (Motion). Patterns after 21st.dev's "Vertical Cut Reveal", "Blur Reveal" and number tickers ---------- */
const EASE = [0.23, 1, 0.32, 1];

// Headlines: letters rise out of a mask, one after another.
function cutReveal(h) {
  h.setAttribute('aria-label', h.textContent.replace(/\s+/g, ' ').trim()); // screen readers get the plain heading
  const split = (node) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 1) { split(n); continue; }
      const frag = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach((w) => {
        if (!w) return;
        if (/^\s+$/.test(w)) return frag.append(' ');
        const cut = document.createElement('span'); cut.className = 'cut'; cut.setAttribute('aria-hidden', 'true');
        for (const c of w) { const ch = document.createElement('span'); ch.className = 'ch'; ch.textContent = c; cut.append(ch); }
        frag.append(cut);
      });
      n.replaceWith(frag);
    }
  };
  split(h);
  const chars = $$('.ch', h);
  chars.forEach((c) => (c.style.transform = 'translateY(110%)'));
  Motion.inView(h, () => { Motion.animate(chars, { y: ['110%', '0%'] }, { type: 'spring', bounce: 0.2, duration: 0.8, delay: Motion.stagger(0.022) }); }, { amount: 0.6 });
}

// Blocks: blur, fade and rise in. Lists stagger their children.
function blurReveal(el, { children = false } = {}) {
  const items = children ? [...el.children] : [el];
  items.forEach((i) => Object.assign(i.style, { opacity: 0, filter: 'blur(10px)', transform: 'translateY(24px)' }));
  Motion.inView(el, () => {
    Motion.animate(items, { opacity: [0, 1], filter: ['blur(10px)', 'blur(0px)'], y: [24, 0] }, { duration: 0.7, ease: EASE, delay: Motion.stagger(0.08) })
      .then(() => items.forEach((i) => (i.style.filter = ''))); // a leftover filter would blur the panels' own effects
  }, { amount: 0.25 });
}

// Numbers: tween money from the old value to the new one.
function tick(el, value) {
  const from = el._v ?? value; el._v = value;
  if (reduceMotion.matches || from === value) return void (el.textContent = money(value));
  Motion.animate(from, value, { duration: 0.5, ease: EASE, onUpdate: (v) => (el.textContent = money(v)) });
}

/* ---------- API + form message helpers ---------- */
async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { data });
  return data;
}

function say(el, text, kind) { el.textContent = text; el.className = 'msg ' + (kind || ''); }
