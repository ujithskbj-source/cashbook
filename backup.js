/* Cashbook — automatic backups into your Google Drive folder, every 2 minutes.

   On the PC, Google Drive for desktop shows your Drive as a folder (H: › My Drive). You choose a folder inside it
   once (for example "Cashbook Backups"). While Cashbook is open, it checks every 2 minutes and, if anything
   changed, writes a full backup there; Google Drive then uploads it. It also backs up when you switch away.
   Files: Cashbook-backup-latest.json (always the newest) and Cashbook-backup-YYYY-MM-DD.json (one per day, holding
   that day's last state; the last 60 days are kept). Bring one back with Settings › Restore from backup.
   This uses the browser's File System Access API (Chrome or Edge on a computer). Phones don't have it; there,
   "Save a backup to Google Drive" hands the file to the Drive app through the share sheet. */
'use strict';

window.Backup = (() => {
  const EVERY = 2 * 60000, KEEP_DAYS = 60, LS = KEY + '-drive';
  const can = 'showDirectoryPicker' in window && !LOCAL_FILE;
  let dir = null, perm = 'none', st = readSt(), busy = false, err = '', ready = false;

  function readSt() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } }   // {last, hash, folder, pruned}
  function writeSt() { localStorage.setItem(LS, JSON.stringify(st)); }
  // the chosen folder is remembered in IndexedDB (a folder handle can't be kept in localStorage)
  function idb(mode, fn) {
    return new Promise((res, rej) => {
      const o = indexedDB.open('cashbook-backup' + (window.CASHBOOK_PROFILE || ''), 1);
      o.onupgradeneeded = () => o.result.createObjectStore('kv');
      o.onerror = () => rej(o.error);
      o.onsuccess = () => { const tx = o.result.transaction('kv', mode), r = fn(tx.objectStore('kv')); tx.oncomplete = () => { o.result.close(); res(r?.result); }; tx.onerror = () => rej(tx.error); };
    });
  }
  function contentHash() {   // what the books hold, ignoring per-device things like the theme
    const s = Object.entries(bookItems(S)).sort().join('|'); let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + s.length.toString(36);
  }

  async function init() {
    if (!can) return;
    try { dir = await idb('readonly', s => s.get('dir')); } catch {}
    if (dir) { try { perm = await dir.queryPermission({mode: 'readwrite'}); } catch { perm = 'none'; } }
    ready = true;
    if (S && !AppLock.blocking() && ui.view === 'dashboard') render(); else renderStatus();
    if (perm === 'granted') run();
  }
  async function choose() {
    let d;
    try { d = await showDirectoryPicker({id: 'cashbook-backups', mode: 'readwrite', startIn: 'documents'}); }
    catch (e) { if (e.name !== 'AbortError') toast(`That folder can't be used: ${e.message}`); return; }
    dir = d; perm = 'granted'; st = {folder: dir.name}; writeSt();
    try { await idb('readwrite', s => s.put(dir, 'dir')); } catch {}
    await run(true); render();
    if (!err) toast(`Backups go to “${dir.name}” every 2 minutes`);
  }
  async function resume() {
    if (!dir) return choose();
    try { perm = await dir.requestPermission({mode: 'readwrite'}); } catch { perm = 'denied'; }
    if (perm === 'granted') await run(true);
    render();
  }
  async function stop() { dir = null; perm = 'none'; st = {}; err = ''; writeSt(); try { await idb('readwrite', s => s.delete('dir')); } catch {} render(); toast('Automatic Drive backups are off'); }

  async function writeFile(name, text) {
    const fh = await dir.getFileHandle(name, {create: true}), w = await fh.createWritable();
    await w.write(text); await w.close();
  }
  async function run(force) {
    if (!dir || perm !== 'granted' || !S || busy) return;
    const h = contentHash();
    if (!force && h === st.hash) return;   // nothing changed since the last backup
    busy = true;
    try {
      const text = JSON.stringify(S, null, 1);
      await writeFile('Cashbook-backup-latest.json', text);
      await writeFile(`Cashbook-backup-${today()}.json`, text);
      st.last = Date.now(); st.hash = h; err = ''; writeSt();
      if (st.pruned !== today()) { st.pruned = today(); writeSt(); prune(); }
    } catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') { perm = 'prompt'; err = ''; }
      else err = e.message || String(e);
    }
    busy = false; renderStatus();
  }
  async function prune() {   // daily files older than 60 days
    const cut = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
    try { for await (const [name] of dir.entries()) { const m = /^Cashbook-backup-(\d{4}-\d{2}-\d{2})\.json$/.exec(name); if (m && m[1] < cut) await dir.removeEntry(name); } } catch {}
  }
  setInterval(() => run(), EVERY);
  document.addEventListener('visibilitychange', () => { if (document.hidden) run(); });

  /* phones: hand a backup file to the Drive app through the share sheet */
  async function shareToDrive() {
    const name = `Cashbook-backup-${today()}.txt`, file = new File([JSON.stringify(S, null, 1)], name, {type: 'text/plain'});
    if (navigator.canShare?.({files: [file]})) {
      try { await navigator.share({files: [file], title: name}); S.lastBackup = Date.now(); save(); render(); toast('Backup handed over — check it saved in Drive'); }
      catch (e) { if (e.name !== 'AbortError') toast(`Sharing didn't work: ${e.message}`); }
    } else backupNow();
  }

  /* ---------- status ---------- */
  function ago(ms) { if (!ms) return 'not yet'; const s = (Date.now() - ms) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(ms).toLocaleString(); }
  function renderStatus() {
    const el = document.getElementById('backup-status'); if (!el) return;
    if (!can) { el.innerHTML = ''; return; }
    if (!dir) { el.innerHTML = `<b class="warn">Drive backup off</b><span><button class="link dk" data-act="drive-choose">Set it up</button></span>`; return; }
    if (perm !== 'granted') { el.innerHTML = `<b class="warn">Drive backup paused</b><span><button class="link dk" data-act="drive-resume">Resume</button></span>`; return; }
    el.innerHTML = err ? `<b class="bad">Drive backup problem</b><span>${esc(err)}</span>` : `<b>Drive backup · every 2 min</b><span>Last ${ago(st.last)}</span>`;
  }
  setInterval(renderStatus, 30000);
  function settingsCard() {
    if (!can) return `<section class="card" style="flex:1 1 340px"><h2>Google Drive backups</h2>
      <p class="muted" style="margin:0;font-size:13px;line-height:1.5">The automatic backup every 2 minutes runs on your PC, into your Google Drive folder. On this device, every change is already saved in your cloud account the moment you make it.</p>
      <button class="btn" data-act="drive-share" style="align-self:flex-start">Save a backup to Google Drive now</button>
      <span class="muted" style="font-size:12px">Opens the share sheet: choose <b>Drive</b>, then <b>Save</b>.</span></section>`;
    if (!dir) return `<section class="card" style="flex:1 1 340px"><h2>Google Drive backups · every 2 minutes</h2>
      <p class="muted" style="margin:0;font-size:13px;line-height:1.5">Choose a folder inside your Google Drive folder, for example <b>H: › My Drive › Cashbook Backups</b>. While Cashbook is open, it saves a full backup there every 2 minutes whenever something changed, and Google Drive uploads it to the cloud.</p>
      <button class="btn pri" data-act="drive-choose" style="align-self:flex-start">Choose backup folder</button></section>`;
    return `<section class="card" style="flex:1 1 340px"><h2>Google Drive backups · every 2 minutes</h2>
      <div class="preview"><span>Folder</span><b>${esc(dir.name)}</b></div>
      <div class="preview"><span>Last backup</span><b class="${err ? 'bad' : ''}">${perm !== 'granted' ? 'Paused — click Resume' : err ? esc(err) : ago(st.last)}</b></div>
      <div class="tools">${perm !== 'granted' ? '<button class="btn pri" data-act="drive-resume">Resume backups</button>' : '<button class="btn" data-act="drive-now">Back up now</button>'}<button class="btn" data-act="drive-choose">Change folder</button><button class="btn" data-act="drive-stop">Stop</button></div>
      <p class="muted" style="margin:0;font-size:12px;line-height:1.5">Files: <b>Cashbook-backup-latest.json</b> and one per day for the last ${KEEP_DAYS} days. After the PC restarts, your browser may ask once to allow the folder again; choose <b>Allow on every visit</b>.</p></section>`;
  }
  Object.assign(ACTIONS, {
    'drive-choose': choose,
    'drive-resume': resume,
    'drive-stop': () => confirmBox('Stop automatic Drive backups?', 'The backup files already in the folder stay there.', 'Stop backups', stop, false),
    'drive-now': async () => { await run(true); toast(err ? `Backup failed: ${err}` : 'Backed up to Google Drive'); render(); },
    'drive-share': shareToDrive,
  });

  return {init, settingsCard, renderStatus, changed: () => {}, run,
    get needsSetup() { return can && ready && !dir; }, get paused() { return can && !!dir && perm !== 'granted'; }};
})();
