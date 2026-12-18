/* Cashbook cloud sync (Google Firebase) — keeps the PC and phone on the same books.

   Switched on only when firebase-config.js holds your Firebase project's settings.
   How it works:
   - The books are split into small records ("items"): one per entry, account, cash count,
     budget year and bank reconciliation, plus one for general settings. Each lives in
     Firestore at users/{your account}/items/{key}.
   - After every save, only the records that changed are uploaded (with the time of the change).
   - Each device listens for records the other device changed and applies them straight away.
     If both devices changed the same record, the later change wins.
   - Firestore keeps a copy on the device, so Cashbook works offline and uploads when back online.
   The theme and "last backup" stay per device. */
'use strict';

window.Cloud = (() => {
  const cfg = window.FIREBASE_CONFIG;
  const enabled = !!(cfg && window.firebase);
  const SK = KEY + '-sync';
  let meta = readMeta();                 // {device, uid, email, linked, cursor, h:{key:hash}, u:{key:ms}}
  meta.device ||= uid(); meta.h ||= {}; meta.u ||= {}; writeMeta();
  let auth = null, db = null, unsub = null, user = null;
  let state = enabled ? 'signed-out' : 'off', lastOk = null, errMsg = '', pendingRender = false, pushing = 0;

  function readMeta() { try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch { return {}; } }
  function writeMeta() { localStorage.setItem(SK, JSON.stringify(meta)); }
  function resetMeta(u) { meta = {device: meta.device, uid: u?.uid, email: u?.email, linked: false, cursor: 0, h: {}, u: {}}; writeMeta(); }
  const col = () => db.collection('users').doc(user.uid).collection('items');
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length.toString(36); }

  /* ---------- books <-> items ---------- */
  function itemsOf(b) {
    const m = {};
    m.meta = JSON.stringify({name: b.name, created: b.created, currency: b.settings.currency, closed: b.closed, reviewed: b.reviewed});
    b.accounts.forEach((a, i) => { m['ac_' + a.id] = JSON.stringify({...a, o: i}); });
    b.txns.forEach(t => { m['tx_' + t.id] = JSON.stringify(t); });
    b.counts.forEach(c => { m['cn_' + c.id] = JSON.stringify(c); });
    for (const y in b.budgets) m['bu_' + y] = JSON.stringify(b.budgets[y]);
    for (const k in b.recon) m['rc_' + k] = JSON.stringify(b.recon[k]);
    return m;
  }
  function upsert(arr, id, v) { const i = arr.findIndex(x => x.id === id); if (v == null) { if (i >= 0) arr.splice(i, 1); } else if (i >= 0) arr[i] = v; else arr.push(v); }
  function applyItem(b, key, str) {
    const cut = key.indexOf('_'), p = cut < 0 ? key : key.slice(0, cut), id = key.slice(cut + 1), v = str == null ? null : JSON.parse(str);
    if (p === 'meta') { if (v) { b.name = v.name; b.created = v.created; b.settings.currency = v.currency || 'LKR'; b.closed = v.closed || []; b.reviewed = v.reviewed || {}; } }
    else if (p === 'ac') { upsert(b.accounts, id, v); b.accounts.sort((x, y) => (x.o ?? 1e9) - (y.o ?? 1e9)); }
    else if (p === 'tx') upsert(b.txns, id, v);
    else if (p === 'cn') upsert(b.counts, id, v);
    else if (p === 'bu') { if (v) b.budgets[id] = v; else delete b.budgets[id]; }
    else if (p === 'rc') { if (v) b.recon[id] = v; else delete b.recon[id]; }
  }
  const persistLocal = () => localStorage.setItem(KEY, JSON.stringify(S));

  /* ---------- upload ---------- */
  function diff() {
    const items = S ? itemsOf(S) : {}, now = Date.now(), out = [];
    for (const k in items) { const h = hash(items[k]); if (meta.h[k] !== h) { meta.h[k] = h; meta.u[k] = now; out.push({k, d: items[k], u: now}); } }
    for (const k in meta.h) if (!(k in items)) { delete meta.h[k]; meta.u[k] = now; out.push({k, del: true, u: now}); }
    writeMeta();
    return out;
  }
  async function push(list) {
    if (!list.length || !user) return;
    pushing++; setState('syncing');
    try {
      const ts = firebase.firestore.FieldValue.serverTimestamp();
      for (let i = 0; i < list.length; i += 400) {
        const batch = db.batch();
        list.slice(i, i + 400).forEach(x => batch.set(col().doc(x.k), x.del ? {del: true, d: null, u: x.u, by: meta.device, t: ts} : {d: x.d, u: x.u, by: meta.device, del: false, t: ts}));
        await batch.commit();   // with offline support this waits until the server has it
      }
      lastOk = Date.now();
    } catch (e) { errMsg = friendly(e); setState('error'); pushing--; return; }
    pushing--; setState(navigator.onLine ? 'synced' : 'offline');
  }
  function changed() { if (meta.linked && user) push(diff()); else renderStatus(); }

  /* ---------- download ---------- */
  function listen() {
    unsub?.();
    const since = Math.max(0, (meta.cursor || 0) - 2 * 60000);   // re-read a 2-minute margin for late commits; applying twice is harmless
    unsub = col().where('t', '>', firebase.firestore.Timestamp.fromMillis(since)).onSnapshot({includeMetadataChanges: true}, snap => {
      let got = 0, maxT = meta.cursor || 0;
      snap.docChanges().forEach(ch => {
        if (ch.type === 'removed') return;
        const x = ch.doc.data(), k = ch.doc.id, t = x.t?.toMillis?.();
        if (t) maxT = Math.max(maxT, t);
        if (x.by === meta.device || !(x.u > (meta.u[k] || 0))) return;   // our own echo, or older than what we have
        if (!S) { S = blankBook(); S.accounts = []; }
        applyItem(S, k, x.del ? null : x.d);
        meta.u[k] = x.u;
        if (x.del) delete meta.h[k]; else meta.h[k] = hash(itemsOf(S)[k] ?? x.d);
        got++;
      });
      meta.cursor = maxT; writeMeta();
      if (!pushing) { lastOk = snap.metadata.fromCache ? lastOk : Date.now(); setState(snap.metadata.fromCache && !navigator.onLine ? 'offline' : 'synced'); }
      if (got) { persistLocal(); refresh(`Updated from your other device (${got} change${got > 1 ? 's' : ''})`); }
    }, e => { errMsg = friendly(e); setState('error'); });
  }
  function refresh(msg) {
    const busy = $('#modal-root').innerHTML || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    if (busy) pendingRender = true; else render();
    if (msg) toast(msg);
  }
  function flush() { if (pendingRender && !$('#modal-root').innerHTML) { pendingRender = false; render(); } }
  document.addEventListener('focusout', () => setTimeout(flush, 50));

  /* ---------- linking an account to this device ---------- */
  const hasData = b => !!b && (b.txns.length > 0 || b.accounts.some(a => a.type === 'bank'));
  async function link() {
    if (meta.linked && meta.uid === user.uid) { listen(); changed(); return; }
    resetMeta(user); setState('syncing');
    let snap;
    try { snap = await col().get({source: 'server'}); } catch (e) { errMsg = friendly(e); setState('error'); return; }
    const remote = {}; let maxT = 0;
    snap.forEach(d => { const x = d.data(); remote[d.id] = x; const t = x.t?.toMillis?.(); if (t) maxT = Math.max(maxT, t); });
    const cloudHas = Object.values(remote).some(x => !x.del);
    if (!cloudHas) { meta.linked = true; meta.cursor = maxT; writeMeta(); listen(); if (S) await push(diff()); toast('Cloud sync is on'); return; }
    if (!hasData(S)) { adopt(remote, maxT); return; }
    chooseModal(remote, maxT);
  }
  function adopt(remote, maxT) {
    const keep = {theme: S?.settings?.theme || 'dark', lastBackup: S?.lastBackup || null};
    const b = blankBook(); b.accounts = []; b.settings.theme = keep.theme; b.lastBackup = keep.lastBackup;
    meta.h = {}; meta.u = {};
    for (const [k, x] of Object.entries(remote)) { meta.u[k] = x.u || 0; if (!x.del) applyItem(b, k, x.d); }
    if (!b.accounts.length) b.accounts = blankBook().accounts;
    S = b; const items = itemsOf(S); for (const k in items) meta.h[k] = hash(items[k]);
    meta.linked = true; meta.cursor = maxT; writeMeta(); persistLocal();
    listen(); go('dashboard'); toast('Your books were loaded from the cloud');
  }
  async function replaceCloud(remote, maxT) {
    meta.h = {}; meta.u = {}; meta.linked = true; meta.cursor = maxT; writeMeta();
    const list = diff(), now = Date.now(), mine = new Set(list.map(x => x.k));
    for (const k in remote) if (!mine.has(k) && !remote[k].del) list.push({k, del: true, u: now});
    listen(); await push(list); toast("The cloud now holds this device's books"); render();
  }
  function chooseModal(remote, maxT) {
    const n = Object.entries(remote).filter(([k, x]) => k.startsWith('tx_') && !x.del).length;
    openModal(`<div class="mh"><h3>Which books should be used?</h3></div>
      <div class="mb"><p style="margin:0;line-height:1.55">This device and your cloud account both have books. The cloud has <b>${n}</b> entries; this device has <b>${S.txns.length}</b>.</p>
        <p class="muted" style="margin:0;font-size:13px">Tip: download a backup first (Settings › Download backup) if you're unsure.</p></div>
      <div class="mf" style="flex-wrap:wrap"><button class="btn" id="cl-cancel">Cancel and sign out</button><div class="r" style="flex-wrap:wrap">
        <button class="btn" id="cl-mine">Replace the cloud with this device's books</button><button class="btn pri" id="cl-cloud">Use the cloud copy here</button></div></div>`, {sticky: true});
    $('#cl-cloud').onclick = () => { closeModal(); adopt(remote, maxT); };
    $('#cl-mine').onclick = () => {   // second step inside the same box, so there is no way out without a choice
      $('#modal-root .mb').innerHTML = `<p style="margin:0;line-height:1.55"><b>Replace the cloud copy?</b> The ${n} entries in the cloud will be replaced by this device's ${S.txns.length} entries, on every device. This can't be undone.</p>`;
      $('#modal-root .mf').innerHTML = `<button class="btn" id="cl-back">Back</button><div class="r"><button class="btn danger" id="cl-yes">Replace cloud copy</button></div>`;
      $('#cl-back').onclick = () => chooseModal(remote, maxT);
      $('#cl-yes').onclick = () => { closeModal(); replaceCloud(remote, maxT); };
    };
    $('#cl-cancel').onclick = () => { closeModal(); signOut(); };
  }

  /* ---------- auth ---------- */
  function friendly(e) {
    const c = e?.code || '';
    const map = {
      'auth/invalid-email': 'That email address is not valid.', 'auth/missing-password': 'Enter your password.',
      'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.', 'auth/user-not-found': 'No account with that email. Use “Create account”.',
      'auth/email-already-in-use': 'There is already an account with that email. Use “Sign in”.', 'auth/weak-password': 'Use a password of at least 6 characters.',
      'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.', 'auth/network-request-failed': 'No internet connection.',
      'permission-denied': 'The cloud refused access. Check that the security rules from firestore.rules are published.',
      'unavailable': 'The cloud can’t be reached right now. Changes are kept and will upload later.',
    };
    return map[c] || e?.message || String(e);
  }
  function signInModal() {
    if (!enabled) return toast('Cloud sync is not set up yet — see README');
    openModal(`<div class="mh"><h3>Cloud sync · sign in</h3><button class="x" data-close>×</button></div>
      <div class="mb"><p class="muted" style="margin:0;font-size:13px;line-height:1.5">Use the same email and password on your PC and your phone. The first time, choose <b>Create account</b>.</p>
        <div class="fld"><label for="cl-email">Email</label><input id="cl-email" class="inp" type="email" autocomplete="username" value="${esc(meta.email || '')}" autofocus></div>
        <div class="fld"><label for="cl-pass">Password</label><input id="cl-pass" class="inp" type="password" autocomplete="current-password"></div>
        <button class="link" id="cl-forgot" style="align-self:flex-start">Forgot password?</button>
        <div class="err" id="cl-err"></div></div>
      <div class="mf"><button class="btn" id="cl-create">Create account</button><div class="r"><button class="btn" data-close>Cancel</button><button class="btn pri" id="cl-in">Sign in</button></div></div>`);
    const err = $('#cl-err'), em = () => $('#cl-email').value.trim(), pw = () => $('#cl-pass').value;
    // close only this sign-in box: signing in may already have opened the "which books?" question
    const run = async (fn, btn) => { err.textContent = ''; btn.disabled = true; try { await fn(); if ($('#cl-email')) closeModal(); } catch (e) { err.textContent = friendly(e); btn.disabled = false; } };
    $('#cl-in').onclick = e => run(() => auth.signInWithEmailAndPassword(em(), pw()), e.target);
    $('#cl-create').onclick = e => run(() => auth.createUserWithEmailAndPassword(em(), pw()), e.target);
    $('#cl-forgot').onclick = async () => { if (!em()) { err.textContent = 'Enter your email first.'; return; }
      try { await auth.sendPasswordResetEmail(em()); err.textContent = ''; toast('Password reset email sent'); } catch (e) { err.textContent = friendly(e); } };
    $('#cl-pass').onkeydown = e => { if (e.key === 'Enter') $('#cl-in').click(); };
  }
  async function signOut() { unsub?.(); unsub = null; const em = meta.email; resetMeta(null); meta.email = em; writeMeta(); await auth?.signOut(); setState('signed-out'); render(); }

  /* ---------- status ---------- */
  function setState(s) { state = s; renderStatus(); }
  function ago(ms) { if (!ms) return ''; const s = (Date.now() - ms) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(ms).toLocaleString(); }
  function status() {
    const bk = S?.lastBackup ? `Last backup ${dLabel(new Date(S.lastBackup).toISOString().slice(0, 10))}` : 'No backup yet';
    if (state === 'off') return {label: 'Saved on this device', sub: bk, cls: ''};
    if (state === 'signed-out') return {label: 'Saved on this device', sub: `Cloud sync off · ${bk}`, cls: ''};
    if (state === 'syncing') return {label: 'Syncing…', sub: user?.email, cls: ''};
    if (state === 'offline') return {label: 'Offline · will sync later', sub: 'Changes are kept on this device', cls: 'warn'};
    if (state === 'error') return {label: 'Sync problem', sub: errMsg, cls: 'bad'};
    return {label: 'Synced · PC & phone', sub: `Last sync ${ago(lastOk)}`, cls: ''};
  }
  function renderStatus() {
    const el = document.getElementById('sync-status'); if (!el) return;
    const s = status(); el.innerHTML = `<b class="${s.cls}">${esc(s.label)}</b>${s.sub ? `<span>${esc(s.sub)}</span>` : ''}`;
  }
  setInterval(renderStatus, 30000);
  window.addEventListener('online', () => { if (user && meta.linked) setState('synced'); });
  window.addEventListener('offline', () => { if (user) setState('offline'); });

  function settingsCard() {
    if (!enabled) return `<section class="card" style="flex:1 1 340px"><h2>Cloud sync (PC &amp; phone)</h2>
      <p class="muted" style="margin:0;font-size:13px;line-height:1.5">Not set up yet. Follow “Turning on cloud sync” in README.md: create a free Firebase project, then paste its settings into <b>firebase-config.js</b>. Until then your books stay on this device only.</p></section>`;
    if (!user) return `<section class="card" style="flex:1 1 340px"><h2>Cloud sync (PC &amp; phone)</h2>
      <p class="muted" style="margin:0;font-size:13px;line-height:1.5">Sign in with the same account on your PC and phone and both show the same books, automatically. Works offline too.</p>
      <button class="btn pri" data-act="cloud-signin" style="align-self:flex-start">Sign in or create account</button></section>`;
    const s = status();
    return `<section class="card" style="flex:1 1 340px"><h2>Cloud sync (PC &amp; phone)</h2>
      <div class="preview"><span>Signed in as</span><b>${esc(user.email)}</b></div>
      <div class="preview"><span>Status</span><b class="${s.cls}">${esc(s.label)}${s.sub && state !== 'synced' ? ' · ' + esc(s.sub) : ''}</b></div>
      <div class="preview"><span>Last sync</span><b>${lastOk ? ago(lastOk) : '—'}</b></div>
      <div class="tools"><button class="btn" data-act="cloud-now">Sync now</button><button class="btn" data-act="cloud-signout">Sign out</button></div>
      <p class="muted" style="margin:0;font-size:12px">Signing out keeps the books on this device; they just stop syncing.</p></section>`;
  }
  Object.assign(ACTIONS, {
    'cloud-signin': signInModal,
    'cloud-signout': () => confirmBox('Sign out of cloud sync?', 'Your books stay on this device but stop syncing with your other devices.', 'Sign out', signOut, false),
    'cloud-now': () => { if (meta.linked) { listen(); push(diff()).then(() => toast('Synced')); } },
  });

  function start() {
    if (!enabled) { renderStatus(); return; }
    try {
      firebase.initializeApp(cfg);
      auth = firebase.auth(); db = firebase.firestore();
      db.enablePersistence({synchronizeTabs: true}).catch(() => {});   // private window or old browser: online only
    } catch (e) { errMsg = friendly(e); setState('error'); return; }
    auth.onAuthStateChanged(u => {
      user = u;
      if (u) { meta.email = u.email; writeMeta(); link().then(() => { if (ui.view === 'settings') render(); }); }
      else { unsub?.(); unsub = null; setState('signed-out'); }
      render();
    });
  }
  return {start, changed, flush, status, renderStatus, settingsCard, signInModal, signOut,
    get enabled() { return enabled; }, get signedIn() { return !!user; }, _t: {itemsOf, applyItem, hash}};
})();
