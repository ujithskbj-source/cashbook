/* Cashbook — login, app lock and fingerprint unlock.

   - With cloud sync set up, your login is your cloud account (username = your email, plus password): the same on
     the PC and the phone, and your books follow it. Without cloud sync you create a username and password per device.
   - Cashbook asks for it every time it opens, after it has been in the background for a while, and after a long
     time with no use. "Lock" in the sidebar locks it straight away.
   - On a phone with a fingerprint reader (or a PC with Windows Hello) you can unlock with your fingerprint instead.
     That uses the device's own secure sign-in (WebAuthn); Cashbook never sees the fingerprint itself.
   - The password is never stored. This device keeps only a salted PBKDF2 hash of it, so it can unlock offline.
   The lock keeps other people out of the app; it does not encrypt the copy saved in this browser. */
'use strict';

window.AppLock = (() => {
  const LK = KEY + '-login', SS = KEY + '-unlocked';
  const WIN = /Windows/.test(navigator.userAgent);
  const BIO = WIN ? 'Windows Hello' : 'fingerprint';
  let cfg = read();          // {user, salt, hash, iter, bio:{id, alg, key}, bioAsked, timeout}
  let state = 'start';       // wait (cloud: who is signed in?) | signin | setup | unlock | open
  let signup = false, pending = false, bioOk = false, autoBio = false, hiddenAt = 0, lastAct = Date.now(), fails = 0, waitUntil = 0, note = '';

  function read() { try { return JSON.parse(localStorage.getItem(LK)) || {}; } catch { return {}; } }
  function write() { localStorage.setItem(LK, JSON.stringify(cfg)); }
  const timeoutMin = () => cfg.timeout || 5;
  const markActive = () => { try { sessionStorage.setItem(SS, String(Date.now())); } catch {} };
  const recentlyOpen = () => { const t = +sessionStorage.getItem(SS) || 0; return Date.now() - t < timeoutMin() * 60000; };

  /* ---------- password hashing (PBKDF2-SHA256) ---------- */
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  async function hashPw(pw, salt, iter) {
    if (!crypto.subtle) { let h = 2166136261; for (const c of salt + pw) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return 'f' + (h >>> 0).toString(36); }
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter}, k, 256));
  }
  async function setPassword(pw) { cfg.salt = b64(crypto.getRandomValues(new Uint8Array(16))); cfg.iter = 150000; cfg.hash = await hashPw(pw, cfg.salt, cfg.iter); write(); }
  const pwMatches = async pw => !!cfg.hash && await hashPw(pw, cfg.salt, cfg.iter || 150000) === cfg.hash;

  /* ---------- fingerprint / Windows Hello (WebAuthn platform authenticator) ---------- */
  async function bioAvailable() {
    try { return !!window.PublicKeyCredential && window.isSecureContext && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
    catch { return false; }
  }
  async function enrollBio() {
    const cred = await navigator.credentials.create({publicKey: {
      rp: {name: 'Cashbook', id: location.hostname},
      user: {id: crypto.getRandomValues(new Uint8Array(16)), name: cfg.user || 'Cashbook', displayName: cfg.user || 'Cashbook'},
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{type: 'public-key', alg: -7}, {type: 'public-key', alg: -257}],
      authenticatorSelection: {authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged'},
      timeout: 60000, attestation: 'none'}});
    const r = cred.response;
    cfg.bio = {id: b64(cred.rawId), alg: r.getPublicKeyAlgorithm?.() ?? null, key: r.getPublicKey?.() ? b64(r.getPublicKey()) : null};
    cfg.bioAsked = true; write();
  }
  /** asks the device to check the fingerprint; resolves only if this device's own key signed our fresh challenge */
  async function bioCheck() {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const a = await navigator.credentials.get({publicKey: {challenge, rpId: location.hostname, userVerification: 'required', timeout: 60000,
      allowCredentials: [{type: 'public-key', id: unb64(cfg.bio.id), transports: ['internal']}]}});
    const r = a.response, cd = JSON.parse(new TextDecoder().decode(r.clientDataJSON)), ad = new Uint8Array(r.authenticatorData);
    if (cd.type !== 'webauthn.get' || cd.challenge !== b64(challenge) || cd.origin !== location.origin) throw new Error('mismatch');
    if (!(ad[32] & 4)) throw new Error('not verified');   // the "user verified" flag: fingerprint, face or PIN was checked
    if (cfg.bio.key && crypto.subtle) {
      const data = new Uint8Array([...ad, ...new Uint8Array(await crypto.subtle.digest('SHA-256', r.clientDataJSON))]);
      let ok = true;
      if (cfg.bio.alg === -7) {
        const k = await crypto.subtle.importKey('spki', unb64(cfg.bio.key), {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']);
        ok = await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, k, derToRaw(new Uint8Array(r.signature)), data);
      } else if (cfg.bio.alg === -257) {
        const k = await crypto.subtle.importKey('spki', unb64(cfg.bio.key), {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
        ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, r.signature, data);
      }
      if (!ok) throw new Error('bad signature');
    }
  }
  function derToRaw(der) {   // ECDSA signature DER SEQUENCE{r, s} -> 64-byte r||s
    let i = 2;
    const int = () => { i++; const len = der[i++]; let v = der.slice(i, i + len); i += len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
    const raw = new Uint8Array(64); raw.set(int()); raw.set(int(), 32); return raw;
  }

  /* ---------- screens ---------- */
  const root = () => document.getElementById('lock-root');
  function hide() { root().innerHTML = ''; document.body.classList.remove('locked'); }
  function frame(inner) {
    document.body.classList.add('locked');
    root().innerHTML = `<div class="lock-bg"><form class="lock-card" autocomplete="on" onsubmit="return false">
      <div class="lock-brand">${logoSvg(52)}<div><b>Cashbook</b><span>Personal Finance</span></div></div>${inner}
      <div class="lk-ver">Version ${APP_VERSION}${Cloud.enabled ? ' · cloud sync' : ' · this device only'}</div></form></div>`;
  }
  const fld = (id, label, type, val, ac) => `<div class="fld"><label for="${id}">${label}</label><input id="${id}" name="${id}" class="inp" type="${type}" value="${esc(val || '')}" autocomplete="${ac}" ${type === 'email' ? 'inputmode="email" autocapitalize="none"' : ''} spellcheck="false"></div>`;
  function show() {
    if (state === 'open') return hide();
    const cloud = Cloud.enabled, bio = cfg.bio && bioOk;
    if (state === 'wait') return frame(`<p class="muted lock-wait">Opening…</p>`);
    if (state === 'setup') frame(`<h2>Create your login</h2>
      <p class="muted lp">Cashbook will ask for this username and password every time it opens on this device.</p>
      ${fld('lk-user', 'Username', 'text', cfg.user, 'username')}${fld('lk-pass', 'Password', 'password', '', 'new-password')}${fld('lk-pass2', 'Confirm password', 'password', '', 'new-password')}
      <div class="err" id="lk-err"></div><button class="btn pri lk-go" id="lk-ok">Create login</button>`);
    if (state === 'signin') frame(`<h2>${signup ? 'Create your account' : 'Log in'}</h2>
      <p class="muted lp">${signup ? 'Do this once, on your first device. Then log in with the same username and password on your other devices.' : 'Use the same username (your email) and password on your PC and your phone. Your books follow your login.'}</p>
      ${fld('lk-user', 'Username (email)', 'email', cfg.user && cfg.user.includes('@') ? cfg.user : '', 'username')}
      ${fld('lk-pass', 'Password', 'password', '', signup ? 'new-password' : 'current-password')}${signup ? fld('lk-pass2', 'Confirm password', 'password', '', 'new-password') : ''}
      <div class="err" id="lk-err">${esc(note)}</div><button class="btn pri lk-go" id="lk-ok">${signup ? 'Create account' : 'Log in'}</button>
      <div class="lk-links">${signup ? '<button type="button" class="link" id="lk-mode">I already have an account</button>' : '<button type="button" class="link" id="lk-forgot">Forgot password?</button><button type="button" class="link" id="lk-mode">First time? Create account</button>'}</div>
      ${navigator.onLine ? '' : '<p class="muted lp">You are offline. Logging in the first time on a device needs the internet.</p>'}`);
    if (state === 'unlock') frame(`<h2>Welcome back</h2>
      ${fld('lk-user', cloud ? 'Username (email)' : 'Username', cloud ? 'email' : 'text', cfg.user, 'username')}${fld('lk-pass', 'Password', 'password', '', 'current-password')}
      <div class="err" id="lk-err">${esc(note)}</div><button class="btn pri lk-go" id="lk-ok">Log in</button>
      ${bio ? `<button type="button" class="btn lk-bio" id="lk-bio">${svg('finger')}Use ${BIO}</button>` : ''}
      <div class="lk-links"><button type="button" class="link" id="lk-forgot">Forgot password?</button>${cloud ? '<button type="button" class="link" id="lk-other">Use another account</button>' : ''}</div>`);
    bind();
    const first = $('#lk-user'); (first && !first.value ? first : $('#lk-pass'))?.focus({preventScroll: true});
    if (state === 'unlock' && bio && !autoBio && document.visibilityState === 'visible') { autoBio = true; setTimeout(doBio, 350); }
  }
  function bind() {
    const err = $('#lk-err'), ok = $('#lk-ok'), user = () => $('#lk-user')?.value.trim() || '', pw = () => $('#lk-pass')?.value || '';
    if (!ok) return;
    const busy = (on, label) => { ok.disabled = on; if (label) ok.textContent = label; };
    const fail = m => { note = ''; err.textContent = m; busy(false, state === 'setup' ? 'Create login' : state === 'signin' && signup ? 'Create account' : 'Log in'); };
    ok.onclick = async () => {
      err.textContent = ''; note = '';
      try {
        if (state === 'setup') {
          if (!user()) return fail('Choose a username.');
          if (pw().length < 6) return fail('Use a password of at least 6 characters.');
          if (pw() !== $('#lk-pass2').value) return fail('The two passwords are different.');
          busy(true, 'Saving…'); cfg.user = user(); await setPassword(pw()); open();
        } else if (state === 'signin') {
          if (!user() || !pw()) return fail('Enter your username (email) and password.');
          if (signup && pw() !== $('#lk-pass2').value) return fail('The two passwords are different.');
          busy(true, signup ? 'Creating…' : 'Logging in…'); pending = true;
          const u = signup ? await Cloud.createAccount(user(), pw()) : await Cloud.signIn(user(), pw());
          if (cfg.user && cfg.user.toLowerCase() !== u.email.toLowerCase()) cfg = {timeout: cfg.timeout};   // another account: forget the old one's fingerprint
          cfg.user = u.email; await setPassword(pw()); pending = false; signup = false; open();
        } else if (state === 'unlock') {
          if (Date.now() < waitUntil) return fail(`Too many tries. Wait ${Math.ceil((waitUntil - Date.now()) / 1000)} seconds.`);
          if (!user() || !pw()) return fail('Enter your username and password.');
          busy(true, 'Checking…');
          const sameUser = user().toLowerCase() === (cfg.user || '').toLowerCase();
          let good = sameUser && await pwMatches(pw());
          if (!good && sameUser && Cloud.signedIn && navigator.onLine) {   // the password may have been changed on your other device
            try { await Cloud.checkPassword(pw()); await setPassword(pw()); good = true; } catch {}
          }
          if (!good && !cfg.hash && !navigator.onLine) return fail('You are offline. Connect to the internet to log in the first time on this device.');
          if (!good) { fails++; if (fails >= 5) waitUntil = Date.now() + Math.min(300, 30 * 2 ** (fails - 5)) * 1000; return fail('Wrong username or password.'); }
          open();
        }
      } catch (e) { pending = false; fail(Cloud.friendly(e)); }
    };
    $$('#lock-root input').forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } }));
    $('#lk-bio')?.addEventListener('click', doBio);
    $('#lk-mode')?.addEventListener('click', () => { signup = !signup; note = ''; show(); });
    $('#lk-other')?.addEventListener('click', () => Cloud.signOut());
    $('#lk-forgot')?.addEventListener('click', async () => {
      if (Cloud.enabled) {
        const em = user(); if (!em) { err.textContent = 'Enter your username (email) first.'; return; }
        try { await Cloud.resetPassword(em); err.textContent = ''; note = ''; $('#lk-err').innerHTML = `<span class="acc">We emailed a link to ${esc(em)}. Set a new password with it, then log in here with the new one.</span>`; }
        catch (e) { err.textContent = Cloud.friendly(e); }
      } else forgotLocal();
    });
  }
  function forgotLocal() {
    frame(`<h2>Forgot your password?</h2>
      <p class="lp">Cashbook can't show or recover a password: it isn't stored anywhere. To get in again, erase Cashbook on this device and start fresh, then bring your books back with <b>Restore from backup</b> (your Google Drive backup files are not touched).</p>
      <div class="err" id="lk-err"></div>
      <button type="button" class="btn danger lk-go" id="lk-erase">Erase Cashbook on this device</button>
      <div class="lk-links"><button type="button" class="link" id="lk-back">Back, I remember it</button></div>`);
    $('#lk-back').onclick = () => show();
    $('#lk-erase').onclick = () => {
      if (!confirm('Erase all Cashbook data on this device? Your backup files are kept.')) return;
      localStorage.removeItem(KEY); localStorage.removeItem(LK); cfg = {}; S = null; state = 'setup'; show(); render();
    };
  }
  async function doBio() {
    const err = $('#lk-err');
    try { await bioCheck(); open(); }
    catch (e) { if (err && e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') err.textContent = `${BIO} didn't work. Type your password instead.`; }
  }

  /* ---------- state changes ---------- */
  function open() {
    state = 'open'; fails = 0; note = ''; lastAct = Date.now(); markActive(); hide(); render();
    if (bioOk && !cfg.bio && !cfg.bioAsked) setTimeout(offerBio, 700);
  }
  function lock() {
    if (state !== 'open') return;
    state = 'unlock'; autoBio = false; try { sessionStorage.removeItem(SS); } catch {}
    show();
  }
  function offerBio() {
    if (state !== 'open' || $('#modal-root').innerHTML) return;
    cfg.bioAsked = true; write();
    openModal(`<div class="mh"><h3>Unlock with your ${BIO}?</h3><button class="x" data-close>×</button></div>
      <div class="mb"><p style="margin:0;line-height:1.55">Next time Cashbook opens on this device, ${WIN ? 'use Windows Hello (face, fingerprint or PIN)' : 'touch the fingerprint sensor'} instead of typing your password. Your password still works too.</p></div>
      <div class="mf"><div class="r"><button class="btn" data-close>Not now</button><button class="btn pri" id="bio-on">Turn on</button></div></div>`);
    $('#bio-on').onclick = async () => { try { await enrollBio(); closeModal(); toast(`${BIO} unlock is on`); render(); } catch (e) { closeModal(); toast(`${BIO} wasn't set up`); } };
  }
  /** called by cloud.js whenever Firebase knows who is signed in (user) or that nobody is (null) */
  function authChanged(u) {
    if (!Cloud.enabled || pending) return;   // a log-in in progress finishes in its own handler
    if (!u) { if (state !== 'signin') { state = 'signin'; signup = false; show(); render(); } return; }
    if (state === 'open' && (cfg.user || '').toLowerCase() === u.email.toLowerCase()) return;
    if ((cfg.user || '').toLowerCase() !== u.email.toLowerCase()) { cfg = {timeout: cfg.timeout, user: u.email}; write(); }
    if (recentlyOpen() && cfg.hash) { state = 'open'; markActive(); hide(); render(); }
    else { state = 'unlock'; show(); }
  }
  /** Firebase couldn't start: fall back to this device's own login */
  function cloudFailed() { if (state === 'wait') { state = cfg.hash ? 'unlock' : 'setup'; show(); } }

  function init() {
    if (LOCAL_FILE) { state = 'open'; return; }
    if (Cloud.enabled) state = 'wait';
    else state = cfg.hash ? (recentlyOpen() ? 'open' : 'unlock') : 'setup';
    if (state === 'open') markActive(); else show();
    bioAvailable().then(v => { bioOk = v; if (state === 'unlock') show(); if (ui.view === 'settings' && state === 'open') render(); });
  }

  /* lock after time in the background, or after a long time with no use */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (state === 'open') { hiddenAt = Date.now(); markActive(); } return; }
    if (state === 'open' && hiddenAt && Date.now() - hiddenAt > timeoutMin() * 60000) lock();
    else if (state === 'unlock' && cfg.bio && bioOk && !autoBio && !$('#lk-pass')?.value) { autoBio = true; setTimeout(doBio, 350); }
  });
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { const n = Date.now(); if (state === 'open' && n - lastAct > 20000) markActive(); lastAct = n; }, true));
  setInterval(() => { if (state === 'open' && !document.hidden && Date.now() - lastAct > Math.max(15, timeoutMin()) * 60000) lock(); }, 30000);
  window.addEventListener('pagehide', () => { if (state === 'open') markActive(); });
  window.addEventListener('online', () => { if (state === 'signin') show(); });

  /* ---------- settings ---------- */
  function settingsCard() {
    return `<section class="card" style="flex:1 1 340px"><h2>Login &amp; security</h2>
      <div class="preview"><span>${Cloud.enabled ? 'Logged in as' : 'Username'}</span><b>${esc(cfg.user || '—')}</b></div>
      ${bioOk ? `<label class="tgl" data-act="bio-toggle"><input type="checkbox" ${cfg.bio ? 'checked' : ''} tabindex="-1"> Unlock with ${BIO} on this device</label>`
        : `<span class="muted" style="font-size:13px">Fingerprint unlock isn't available on this device or browser.</span>`}
      <div class="fld"><label for="lk-to">Lock when Cashbook has been in the background for</label><select id="lk-to" class="sel" data-lock-timeout>${[1, 5, 15, 30, 60].map(m => `<option value="${m}" ${m === timeoutMin() ? 'selected' : ''}>${m} minute${m > 1 ? 's' : ''}</option>`).join('')}</select></div>
      <div class="tools"><button class="btn" data-act="change-pw">Change password</button><button class="btn" data-act="lock-now">${svg('lock')}Lock now</button>${Cloud.signedIn ? '<button class="btn" data-act="cloud-signout">Log out</button>' : ''}</div>
      <p class="muted" style="margin:0;font-size:12px;line-height:1.5">The lock keeps other people out of Cashbook. It doesn't encrypt the copy saved on this device, so keep the device's own screen lock on as well.</p>
    </section>`;
  }
  document.addEventListener('change', e => { if (e.target.matches('[data-lock-timeout]')) { cfg.timeout = +e.target.value; write(); toast(`Cashbook locks after ${cfg.timeout} minute${cfg.timeout > 1 ? 's' : ''} in the background`); } });
  function changePwModal() {
    openModal(`<div class="mh"><h3>Change password</h3><button class="x" data-close>×</button></div>
      <div class="mb">${fld('cp-old', 'Current password', 'password', '', 'current-password')}${fld('cp-new', 'New password', 'password', '', 'new-password')}${fld('cp-new2', 'Confirm new password', 'password', '', 'new-password')}
        ${Cloud.signedIn ? '<p class="muted" style="margin:0;font-size:12px">This changes your login on every device. Your other devices ask for the new password the next time they lock.</p>' : ''}
        <div class="err" id="cp-err"></div></div>
      <div class="mf"><div class="r"><button class="btn" data-close>Cancel</button><button class="btn pri" id="cp-ok">Change password</button></div></div>`);
    $('#cp-ok').onclick = async () => {
      const o = $('#cp-old').value, n = $('#cp-new').value, err = $('#cp-err');
      if (n.length < 6) return err.textContent = 'Use a new password of at least 6 characters.';
      if (n !== $('#cp-new2').value) return err.textContent = 'The two new passwords are different.';
      $('#cp-ok').disabled = true;
      try {
        if (Cloud.signedIn) await Cloud.changePassword(o, n);
        else if (!await pwMatches(o)) throw {message: 'The current password is wrong.'};
        await setPassword(n); closeModal(); toast('Password changed');
      } catch (e) { err.textContent = Cloud.friendly(e); $('#cp-ok').disabled = false; }
    };
  }
  Object.assign(ACTIONS, {
    'lock-now': lock,
    'change-pw': changePwModal,
    'bio-toggle': async () => {
      if (cfg.bio) { delete cfg.bio; write(); toast(`${BIO} unlock is off on this device`); render(); return; }
      try { await enrollBio(); toast(`${BIO} unlock is on`); } catch { toast(`${BIO} wasn't set up`); }
      render();
    },
  });

  return {init, authChanged, cloudFailed, lock, settingsCard,
    blocking: () => state !== 'open', shown: () => !!root()?.innerHTML, canLock: () => state === 'open' && (!!cfg.hash || Cloud.signedIn),
    get user() { return cfg.user; }};
})();
