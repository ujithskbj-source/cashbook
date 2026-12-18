/* Cashbook cloud sync (Google Firebase) — keeps the PC and phone on the same books, live.

   Switched on only when firebase-config.js holds your Firebase project's settings.
   How it works:
   - Your login (lock.js) is a Firebase account: the same username (email) and password on every device.
   - The books are split into small records (see bookItems in app.js): one per entry, account, cash count,
     budget year and bank reconciliation, plus one for general settings. Each lives in Firestore at
     users/{your account}/items/{key}, where only your account can read or write it (firestore.rules).
   - After every save, only the records that changed are uploaded, straight away.
   - Each device listens for records changed elsewhere and applies them within a second or two.
     If two devices changed the same record, the later change wins.
   - Nothing is lost offline: Firestore queues the uploads on the device and sends them when the connection is back,
     and Cashbook re-sends any change the cloud hasn't confirmed the next time it starts.
   The theme and backup settings stay per device. */
'use strict';

window.Cloud = (() => {
  const cfg = window.FIREBASE_CONFIG;
  const enabled = !!(cfg && window.firebase) && !LOCAL_FILE;
  const SK = KEY + '-sync';
  let meta = readMeta();                 // {device, uid, email, linked, cursor, h:{key:hash}, u:{key:ms}, p:{key:1 = not yet confirmed}}
  meta.device ||= uid(); meta.h ||= {}; meta.u ||= {}; meta.p ||= {}; writeMeta();
  let auth = null, db = null, unsub = null, user = null;
  let state = enabled ? 'signed-out' : 'off', lastOk = null, errMsg = '', pendingRender = false, pushing = 0;

  function readMeta() { try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch { return {}; } }
  function writeMeta() { localStorage.setItem(SK, JSON.stringify(meta)); }
  function resetMeta(u) { meta = {device: meta.device, uid: u?.uid, email: u?.email, linked: false, cursor: 0, h: {}, u: {}, p: {}}; writeMeta(); }
  const col = () => db.collection('users').doc(user.uid).collection('items');
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length.toString(36); }
  const persistLocal = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

  /* ---------- upload ---------- */
  function diff(resend) {
    const items = S ? bookItems(S) : {}, now = Date.now(), out = [];
    for (const k in items) { const h = hash(items[k]); if (meta.h[k] !== h) { meta.h[k] = h; meta.u[k] = now; out.push({k, d: items[k], u: now}); } }
    for (const k in meta.h) if (!(k in items)) { delete meta.h[k]; meta.u[k] = now; out.push({k, del: true, u: now}); }
    // at start-up: changes sent last time that the cloud never confirmed (app closed mid-upload, an error) go again
    if (resend) { const sent = new Set(out.map(x => x.k)); for (const k in meta.p) if (!sent.has(k)) out.push(k in items ? {k, d: items[k], u: meta.u[k] || now} : {k, del: true, u: meta.u[k] || now}); }
    out.forEach(x => { meta.p[x.k] = 1; });
    writeMeta();
    return out;
  }
  async function push(list) {
    if (!list.length || !user) return;
    pushing++; setState(navigator.onLine ? 'syncing' : 'offline');
    try {
      const ts = firebase.firestore.FieldValue.serverTimestamp();
      for (let i = 0; i < list.length; i += 400) {
        const part = list.slice(i, i + 400), batch = db.batch();
        part.forEach(x => batch.set(col().doc(x.k), x.del ? {del: true, d: null, u: x.u, by: meta.device, t: ts} : {d: x.d, u: x.u, by: meta.device, del: false, t: ts}));
        await batch.commit();   // with offline support this waits until the server has it
        part.forEach(x => { if (meta.u[x.k] === x.u || !(x.k in meta.u)) delete meta.p[x.k]; });
        writeMeta();
      }
      lastOk = Date.now();
    } catch (e) { errMsg = friendly(e); setState('error'); pushing--; return; }
    pushing--; setState(navigator.onLine ? 'synced' : 'offline');
  }
  function changed() { if (meta.linked && user) push(diff()); else renderStatus(); }

  /* ---------- download (live) ---------- */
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
        applyBookItem(S, k, x.del ? null : x.d);
        meta.u[k] = x.u; delete meta.p[k];
        if (x.del) delete meta.h[k]; else meta.h[k] = hash(bookItems(S)[k] ?? x.d);
        got++;
      });
      meta.cursor = maxT; writeMeta();
      if (!pushing) { lastOk = snap.metadata.fromCache ? lastOk : Date.now(); setState(snap.metadata.fromCache && !navigator.onLine ? 'offline' : 'synced'); }
      if (got) { persistLocal(); window.Backup?.changed(); refresh(`Updated from your other device (${got} change${got > 1 ? 's' : ''})`); }
    }, e => { errMsg = friendly(e); setState('error'); });
  }
  function refresh(msg) {
    const busy = $('#modal-root').innerHTML || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    if (busy) pendingRender = true; else render();
    if (msg && !AppLock.blocking()) toast(msg);
  }
  function flush() { if (pendingRender && !$('#modal-root').innerHTML) { pendingRender = false; render(); } }
  document.addEventListener('focusout', () => setTimeout(flush, 50));

  /* ---------- linking an account to this device ---------- */
  const hasData = b => !!b && (b.txns.length > 0 || b.accounts.some(a => a.type === 'bank'));
  async function link() {
    if (meta.linked && meta.uid === user.uid) { listen(); push(diff(true)); return; }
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
  function remoteBook(remote) { const b = blankBook(); b.accounts = []; for (const [k, x] of Object.entries(remote)) if (!x.del) applyBookItem(b, k, x.d); return b; }
  function adopt(remote, maxT) {
    const keep = {theme: S?.settings?.theme || 'dark', lastBackup: S?.lastBackup || null};
    const b = remoteBook(remote); b.settings.theme = keep.theme; b.lastBackup = keep.lastBackup;
    meta.h = {}; meta.u = {}; meta.p = {};
    for (const [k, x] of Object.entries(remote)) meta.u[k] = x.u || 0;
    if (!b.accounts.length) b.accounts = blankBook().accounts;
    S = b; const items = bookItems(S); for (const k in items) meta.h[k] = hash(items[k]);
    meta.linked = true; meta.cursor = maxT; writeMeta(); persistLocal();
    listen(); go('dashboard'); toast('Your books were loaded from the cloud');
  }
  async function mergeIn(remote, maxT) {   // keep this device's books and add everything only the cloud has
    const n = mergeBooks(S, remoteBook(remote));
    meta.h = {}; meta.u = {}; meta.p = {}; meta.linked = true; meta.cursor = maxT; writeMeta();
    for (const [k, x] of Object.entries(remote)) meta.u[k] = x.u || 0;
    persistLocal(); listen(); await push(diff());
    toast(`Merged: ${n} entr${n === 1 ? 'y' : 'ies'} added from the cloud`); go('dashboard');
  }
  async function replaceCloud(remote, maxT) {
    meta.h = {}; meta.u = {}; meta.p = {}; meta.linked = true; meta.cursor = maxT; writeMeta();
    const list = diff(), now = Date.now(), mine = new Set(list.map(x => x.k));
    for (const k in remote) if (!mine.has(k) && !remote[k].del) { list.push({k, del: true, u: now}); meta.p[k] = 1; }
    listen(); await push(list); toast("The cloud now holds this device's books"); render();
  }
  function chooseModal(remote, maxT) {
    const n = Object.entries(remote).filter(([k, x]) => k.startsWith('tx_') && !x.del).length;
    openModal(`<div class="mh"><h3>Which books should be used?</h3></div>
      <div class="mb"><p style="margin:0;line-height:1.55">This device and your cloud account both have books. The cloud has <b>${n}</b> entries; this device has <b>${S.txns.length}</b>.</p>
        <p style="margin:0;line-height:1.55"><b>Merge both</b> keeps every entry from both, so nothing is lost. If the same entry was changed in both places, this device's version is kept.</p></div>
      <div class="mf" style="flex-wrap:wrap;gap:8px"><button class="btn" id="cl-more">Other choices…</button><div class="r" style="flex-wrap:wrap">
        <button class="btn pri" id="cl-merge">Merge both (recommended)</button></div></div>`, {sticky: true});
    $('#cl-merge').onclick = () => { closeModal(); mergeIn(remote, maxT); };
    $('#cl-more').onclick = () => {
      $('#modal-root .mb').innerHTML = `<p style="margin:0;line-height:1.55"><b>Use only the cloud copy</b> replaces this device's ${S.txns.length} entries with the cloud's ${n}.<br><b>Use only this device's copy</b> replaces the cloud's ${n} entries with this device's ${S.txns.length}, on every device.</p>`;
      $('#modal-root .mf').innerHTML = `<button class="btn" id="cl-back">Back</button><div class="r" style="flex-wrap:wrap"><button class="btn" id="cl-mine">Use only this device's copy</button><button class="btn" id="cl-cloud">Use only the cloud copy</button></div>`;
      $('#cl-back').onclick = () => chooseModal(remote, maxT);
      $('#cl-cloud').onclick = () => { closeModal(); adopt(remote, maxT); };
      $('#cl-mine').onclick = () => {
        $('#modal-root .mb').innerHTML = `<p style="margin:0;line-height:1.55"><b>Replace the cloud copy?</b> The ${n} entries in the cloud will be replaced by this device's ${S.txns.length} entries, on every device. This can't be undone.</p>`;
        $('#modal-root .mf').innerHTML = `<button class="btn" id="cl-back2">Back</button><div class="r"><button class="btn danger" id="cl-yes">Replace cloud copy</button></div>`;
        $('#cl-back2').onclick = () => chooseModal(remote, maxT);
        $('#cl-yes').onclick = () => { closeModal(); replaceCloud(remote, maxT); };
      };
    };
  }

  /* ---------- account (used by the login screen in lock.js) ---------- */
  function friendly(e) {
    const c = e?.code || '';
    const map = {
      'auth/invalid-email': 'That username is not a valid email address.', 'auth/missing-password': 'Enter your password.',
      'auth/invalid-credential': 'Wrong username or password.', 'auth/invalid-login-credentials': 'Wrong username or password.', 'auth/wrong-password': 'Wrong username or password.',
      'auth/user-not-found': 'No account with that username. First time? Choose “Create account”.',
      'auth/email-already-in-use': 'There is already an account with that username. Log in instead.', 'auth/weak-password': 'Use a password of at least 6 characters.',
      'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.', 'auth/network-request-failed': 'No internet connection.',
      'auth/admin-restricted-operation': 'New accounts are switched off for this Cashbook. Log in with your existing account.',
      'auth/operation-not-allowed': 'Email and password log-in is not switched on in Firebase (Authentication › Sign-in method).',
      'auth/requires-recent-login': 'For safety, log out and in again, then change the password.',
      'permission-denied': 'The cloud refused access. Check that the security rules from firestore.rules are published.',
      'unavailable': 'The cloud can’t be reached right now. Changes are kept and will upload later.',
    };
    return map[c] || e?.message || String(e);
  }
  const need = () => { if (!auth) throw {message: 'Cloud sync is not available right now.'}; };
  async function signIn(email, pw) { need(); return (await auth.signInWithEmailAndPassword(email, pw)).user; }
  async function createAccount(email, pw) { need(); return (await auth.createUserWithEmailAndPassword(email, pw)).user; }
  async function resetPassword(email) { need(); await auth.sendPasswordResetEmail(email); }
  async function checkPassword(pw) { need(); await auth.currentUser.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(auth.currentUser.email, pw)); }
  async function changePassword(oldPw, newPw) {
    try { await checkPassword(oldPw); } catch (e) { throw ['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(e?.code) ? {message: 'The current password is wrong.'} : e; }
    await auth.currentUser.updatePassword(newPw);
  }
  async function signOut() { unsub?.(); unsub = null; const em = meta.email; resetMeta(null); meta.email = em; writeMeta(); await auth?.signOut(); setState('signed-out'); render(); }

  /* ---------- status ---------- */
  function setState(s) { state = s; renderStatus(); }
  function ago(ms) { if (!ms) return ''; const s = (Date.now() - ms) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(ms).toLocaleString(); }
  function status() {
    if (state === 'off') return {label: 'Saved on this device', sub: 'Cloud sync not set up', short: 'On device', cls: ''};
    if (state === 'signed-out') return {label: 'Saved on this device', sub: 'Logged out of the cloud', short: 'On device', cls: ''};
    if (state === 'syncing') return {label: 'Syncing…', sub: user?.email, short: 'Syncing', cls: ''};
    if (state === 'offline') return {label: 'Offline · will sync later', sub: 'Changes are kept on this device', short: 'Offline', cls: 'warn'};
    if (state === 'error') return {label: 'Sync problem', sub: errMsg, short: 'Sync problem', cls: 'bad'};
    return {label: 'Synced · PC & phone', sub: `Last sync ${ago(lastOk)}`, short: 'Synced', cls: 'ok'};
  }
  function renderStatus() {
    const s = status();
    const el = document.getElementById('sync-status');
    if (el) el.innerHTML = `<b class="${s.cls}">${esc(s.label)}</b>${s.sub ? `<span>${esc(s.sub)}</span>` : ''}`;
    const m = document.getElementById('sync-m');
    if (m) { m.className = 'msync ' + s.cls; m.textContent = s.short; m.title = s.label + (s.sub ? ' · ' + s.sub : ''); }
  }
  setInterval(renderStatus, 30000);
  window.addEventListener('online', () => { if (user && meta.linked) { setState('synced'); changed(); } });
  window.addEventListener('offline', () => { if (user) setState('offline'); });

  function settingsCard() {
    if (!enabled) return `<section class="card" style="flex:1 1 340px"><h2>Cloud sync (PC &amp; phone)</h2>
      <p class="muted" style="margin:0;font-size:13px;line-height:1.5">Not set up yet, so your books stay on this device only. See “Turning on cloud sync” in README.md.</p></section>`;
    const s = status();
    return `<section class="card" style="flex:1 1 340px"><h2>Cloud sync (PC &amp; phone)</h2>
      <div class="preview"><span>Account</span><b>${esc(user?.email || meta.email || '—')}</b></div>
      <div class="preview"><span>Status</span><b class="${s.cls === 'ok' ? 'acc' : s.cls}">${esc(s.label)}${s.sub && state !== 'synced' ? ' · ' + esc(s.sub) : ''}</b></div>
      <div class="preview"><span>Last sync</span><b>${lastOk ? ago(lastOk) : '—'}</b></div>
      <div class="tools"><button class="btn" data-act="cloud-now">Sync now</button></div>
      <p class="muted" style="margin:0;font-size:12px;line-height:1.5">Every change is sent the moment you save it, and changes made on your other device appear here within seconds.</p></section>`;
  }
  Object.assign(ACTIONS, {
    'cloud-signout': () => confirmBox('Log out?', 'Your books stay on this device and in the cloud. Log in again with your username and password to carry on.', 'Log out', signOut, false),
    'cloud-now': () => { if (meta.linked && user) { listen(); push(diff()).then(() => toast('Synced')); } },
  });

  function start() {
    if (!enabled) { renderStatus(); return; }
    try {
      firebase.initializeApp(cfg);
      auth = firebase.auth(); db = firebase.firestore();
      db.enablePersistence({synchronizeTabs: true}).catch(() => {});   // private window or old browser: online only
    } catch (e) { errMsg = friendly(e); setState('error'); AppLock.cloudFailed(); return; }
    auth.onAuthStateChanged(u => {
      user = u;
      if (u) { meta.email = u.email; writeMeta(); link().then(() => { if (ui.view === 'settings') render(); }); }
      else { unsub?.(); unsub = null; setState('signed-out'); }
      AppLock.authChanged(u);
      if (!AppLock.blocking()) render();
    });
  }
  return {start, changed, flush, status, renderStatus, settingsCard, signOut, signIn, createAccount, resetPassword, checkPassword, changePassword, friendly,
    get enabled() { return enabled; }, get signedIn() { return !!user; }};
})();
