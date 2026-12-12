/* Sign-up page (/signup): cookie choice first, then an account or guest, then back to the shop. Helpers come from shared.js. */
// Only these destinations are allowed, so ?next= can't send people to another site.
const next = new URLSearchParams(location.search).get('next') === 'crate' ? '/#crate' : '/';

function showStep(step) {
  $$('[data-step]').forEach((el) => (el.hidden = el.dataset.step !== step));
  $('[data-step-n]').hidden = !['cookies', 'account'].includes(step);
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

/* ---------- Sign in: password first; if the account has 2FA the server asks for the app code too ---------- */
$$('[data-go]').forEach((b) => b.addEventListener('click', () => showStep(b.dataset.go)));
$('[data-signin]').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, msg = $('[data-signin-msg]'), btn = $('[data-signin-btn]');
  if (!form.email.checkValidity() || !form.password.value) return say(msg, 'Add your email and password.', 'error');
  btn.disabled = true;
  try {
    done(await api('/api/login', Object.fromEntries(new FormData(form))));
  } catch (err) {
    const d = err.data || {};
    if (d.needsCode) {
      $('[data-code-field]').hidden = false; form.code.focus();
      $('[data-code-hint]').textContent = d.texted ? `Sent to ${d.phone}${d.app ? ', or use your authenticator app' : ''}` : 'From your authenticator app';
      $('[data-text-me]').hidden = !(d.app && d.phone && !d.texted);
    }
    say(msg, err.message, d.needsCode ? '' : 'error');
  }
  btn.disabled = false;
});
$('[data-text-me]').addEventListener('click', async () => {
  const form = $('[data-signin]'), msg = $('[data-signin-msg]');
  try { await api('/api/login', { email: form.email.value, password: form.password.value, sms: true }); }
  catch (err) { say(msg, err.message, err.data?.texted ? '' : 'error'); if (err.data?.texted) { $('[data-text-me]').hidden = true; $('[data-code-hint]').textContent = `Sent to ${err.data.phone}, or use your authenticator app`; } }
});

/* ---------- Account page (/signup?step=security): 2FA on/off and sign out ---------- */
async function showSecurity() {
  let acc;
  try { acc = await api('/api/me'); } catch { localStorage.removeItem('tinpan-account'); return showStep('signin'); }
  localStorage.setItem('tinpan-account', JSON.stringify({ name: acc.name, email: acc.email }));
  $('[data-me]').textContent = `Signed in as ${acc.name} (${acc.email}).`;
  $('[data-2fa-start]').hidden = acc.app; $('[data-2fa-setup]').hidden = true; $('[data-2fa-off]').hidden = !acc.app;
  $('[data-2fa-state]').textContent = acc.app ? 'On' : 'Off';
  $('[data-sms-state]').textContent = acc.phone ? `On · ${acc.phone}` : 'Off';
  $('[data-sms-off]').hidden = acc.sms || !!acc.phone;
  $('[data-sms-add]').hidden = !acc.sms || !!acc.phone; $('[data-sms-confirm]').hidden = true; $('[data-sms-remove]').hidden = !acc.phone;
  showStep('security');
}
$('[data-2fa-start]').addEventListener('click', async () => {
  try {
    const { secret, uri } = await api('/api/2fa/setup', {});
    $('[data-2fa-key]').textContent = secret.match(/.{4}/g).join(' '); $('[data-2fa-uri]').href = uri;
    $('[data-2fa-start]').hidden = true; $('[data-2fa-setup]').hidden = false; $('[data-2fa-setup]').code.focus();
  } catch (err) { say($('[data-2fa-msg]'), err.message, 'error'); }
});
for (const [sel, path, text] of [['[data-2fa-setup]', '/api/2fa/enable', '2FA is on. Other devices were signed out.'], ['[data-2fa-off]', '/api/2fa/disable', '2FA is off.']]) {
  $(sel).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api(path, { code: e.target.code.value }); e.target.reset(); await showSecurity(); say($('[data-2fa-msg]'), text, 'ok'); }
    catch (err) { say($('[data-2fa-msg]'), err.message, 'error'); }
  });
}
$('[data-sms-add]').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { sentTo } = await api('/api/2fa/phone', { phone: e.target.phone.value });
    e.target.hidden = true; $('[data-sms-confirm]').hidden = false; $('[data-sms-confirm]').code.focus();
    say($('[data-sms-msg]'), `Code sent to ${sentTo}.`, 'ok');
  } catch (err) { say($('[data-sms-msg]'), err.message, 'error'); }
});
for (const [sel, path, text] of [['[data-sms-confirm]', '/api/2fa/phone/confirm', 'Number confirmed. Other devices were signed out.'], ['[data-sms-remove]', '/api/2fa/phone/remove', 'Number removed.']]) {
  $(sel).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api(path, Object.fromEntries(new FormData(e.target))); e.target.reset(); await showSecurity(); say($('[data-sms-msg]'), text, 'ok'); }
    catch (err) { say($('[data-sms-msg]'), err.message, 'error'); }
  });
}
$('[data-signout]').addEventListener('click', async () => {
  await api('/api/logout', {}).catch(() => {});
  localStorage.removeItem('tinpan-account'); location.assign('/signup');
});

const asked = new URLSearchParams(location.search).get('step');
if (asked === 'security') showSecurity();
else showStep(asked === 'signin' ? 'signin' : localStorage.getItem('tinpan-cookies') ? 'account' : 'cookies');
if (!reduceMotion.matches) {
  Motion.animate('.auth-card', { opacity: [0, 1], y: [24, 0], scale: [0.97, 1] }, { type: 'spring', bounce: 0.2, duration: 0.7 });
  Motion.animate('.auth-can-l', { y: ['40%', '0%'], rotate: [-30, -14] }, { type: 'spring', bounce: 0.3, duration: 1, delay: 0.15 });
  Motion.animate('.auth-can-r', { y: ['40%', '0%'], rotate: [30, 12] }, { type: 'spring', bounce: 0.3, duration: 1, delay: 0.25 });
}
