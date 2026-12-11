/* Sign-up page (/signup): cookie choice first, then an account or guest, then back to the shop. Helpers come from shared.js. */
// Only these destinations are allowed, so ?next= can't send people to another site.
const next = new URLSearchParams(location.search).get('next') === 'crate' ? '/#crate' : '/';

function showStep(step) {
  $$('[data-step]').forEach((el) => (el.hidden = el.dataset.step !== step));
  $('[data-step-n]').textContent = step === 'cookies' ? 'Step 1 of 2' : 'Step 2 of 2';
  if (!reduceMotion.matches) Motion.animate(`[data-step="${step}"] > *`, { opacity: [0, 1], y: [10, 0] }, { duration: 0.4, ease: EASE, delay: Motion.stagger(0.04) });
}

$$('[data-cookies]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.cookies === 'all') $$('.cookie-list input:not(:disabled)').forEach((i) => (i.checked = true));
  localStorage.setItem('tinpan-cookies', JSON.stringify({ analytics: $('[name="analytics"]').checked, marketing: $('[name="marketing"]').checked }));
  showStep('account');
}));

function done(acc) {
  localStorage.setItem('tinpan-account', JSON.stringify(acc));
  location.assign(next); // back to Tinpan
}
$('[data-guest]').addEventListener('click', () => done({ guest: true }));
$('[data-signup]').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, msg = $('[data-signup-msg]');
  let bad = null;
  for (const el of form.elements) if (el.name) { const ok = el.checkValidity(); el.setAttribute('aria-invalid', !ok); if (!ok && !bad) bad = el; }
  if (bad) { say(msg, 'Add your name, a valid email and a password of 8 or more characters.', 'error'); return bad.focus(); }
  const btn = $('[data-signup-btn]'); btn.disabled = true; btn.textContent = 'Creating account…';
  try {
    done(await api('/api/accounts', Object.fromEntries(new FormData(form))));
  } catch (err) { say(msg, err.message, 'error'); btn.disabled = false; btn.textContent = 'Create account'; }
});

showStep(localStorage.getItem('tinpan-cookies') ? 'account' : 'cookies');
if (!reduceMotion.matches) {
  Motion.animate('.auth-card', { opacity: [0, 1], y: [24, 0], scale: [0.97, 1] }, { type: 'spring', bounce: 0.2, duration: 0.7 });
  Motion.animate('.auth-can-l', { y: ['40%', '0%'], rotate: [-30, -14] }, { type: 'spring', bounce: 0.3, duration: 1, delay: 0.15 });
  Motion.animate('.auth-can-r', { y: ['40%', '0%'], rotate: [30, 12] }, { type: 'spring', bounce: 0.3, duration: 1, delay: 0.25 });
}
