// PocketPlay app: library, zip import, player and touch controls.
const $ = (s) => document.querySelector(s);
const frame = $('#frame');
let current = null;
const iconUrls = [];

const KEYS = {
  up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  ok: { key: 'Enter', code: 'Enter', keyCode: 13 },
  cancel: { key: 'Escape', code: 'Escape', keyCode: 27 },
};

// ---------- start ----------
async function boot() {
  if (!('serviceWorker' in navigator) || !('indexedDB' in window) || !('DecompressionStream' in window)) {
    $('#empty').hidden = false;
    $('#empty').innerHTML = '<p><b>This browser is too old for PocketPlay.</b> Update iOS (16.4 or newer) and open it in Safari.</p>';
    return;
  }
  await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    // First visit: reload once so the worker can serve games to this page.
    if (!sessionStorage.getItem('pp-reloaded')) { sessionStorage.setItem('pp-reloaded', '1'); location.reload(); return; }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  $('#pick').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); });
  setupPlayer();
  await render();
}

// ---------- library ----------
function fmtSize(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + ' GB';
  if (n >= 1e6) return (n / 1e6).toFixed(0) + ' MB';
  return Math.max(1, Math.round(n / 1e3)) + ' KB';
}

async function render() {
  iconUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const games = (await PPDB.listGames()).sort((a, b) => b.added - a.added);
  const lib = $('#library');
  lib.textContent = '';
  $('#empty').hidden = games.length > 0;
  for (const g of games) {
    const card = document.createElement('div');
    card.className = 'game';
    let icon;
    if (g.icon) {
      icon = document.createElement('img');
      const u = URL.createObjectURL(g.icon); iconUrls.push(u); icon.src = u; icon.alt = '';
    } else {
      icon = document.createElement('div');
      icon.textContent = (g.title.trim()[0] || '?').toUpperCase();
    }
    icon.className = 'icon';
    const info = document.createElement('div');
    info.className = 'info';
    info.innerHTML = '<div class="title"></div><div class="meta"></div>';
    info.querySelector('.title').textContent = g.title;
    info.querySelector('.meta').textContent = `${g.engine} · ${fmtSize(g.size)}`;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const playBtn = document.createElement('button');
    playBtn.className = 'btn primary'; playBtn.textContent = 'Play';
    playBtn.onclick = () => play(g);
    const delBtn = document.createElement('button');
    delBtn.className = 'danger'; delBtn.textContent = 'Delete';
    delBtn.onclick = async () => {
      if (!confirm(`Delete "${g.title}"? Its files are removed from this phone. Saves are kept if you add it again.`)) return;
      await PPDB.deleteGame(g.id); render();
    };
    actions.append(playBtn, delBtn);
    card.append(icon, info, actions);
    lib.append(card);
  }
  if (navigator.storage && navigator.storage.estimate) {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    $('#storage').textContent = quota ? `Storage used: ${fmtSize(usage)} of about ${fmtSize(quota)}` : '';
  }
}

// ---------- import ----------
function progress(fraction, text) {
  $('#progress').hidden = fraction === null;
  if (fraction !== null) { $('#progress i').style.width = Math.round(fraction * 100) + '%'; $('#progress span').textContent = text; }
}

function detectEngine(names) {
  if (names.has('js/rmmz_core.js')) return 'RPG Maker MZ';
  if (names.has('js/rpg_core.js')) return 'RPG Maker MV';
  if ([...names].some((n) => n.startsWith('tyrano/'))) return 'TyranoBuilder';
  if (names.has('c2runtime.js')) return 'Construct 2';
  if (names.has('scripts/c3runtime.js') || names.has('c3runtime.js') || names.has('scripts/main.js') && names.has('data.json')) return 'Construct 3';
  return 'HTML5';
}

function unsupportedReason(names) {
  const list = [...names];
  if (list.some((n) => /(^|\/)game\.(rgssad|rgss2a|rgss3a)$/.test(n)) || list.some((n) => /(^|\/)game\.ini$/.test(n)))
    return 'This looks like an RPG Maker XP / VX / VX Ace game. Those need a different player and are not supported yet.';
  if (list.some((n) => /(^|\/)renpy\//.test(n))) return "This looks like a Ren'Py game. Ren'Py is not supported yet.";
  if (list.some((n) => n.endsWith('.swf'))) return 'This looks like a Flash game. Flash is not supported yet.';
  if (list.some((n) => n.endsWith('.pck'))) return 'This looks like a Godot game. Godot is not supported yet.';
  return 'No index.html found in this zip. PocketPlay plays web-based games (RPG Maker MV/MZ, TyranoBuilder, HTML5).';
}

function newId() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16);
}

function importFile(file) {
  if (/\.gba$/i.test(file.name)) return importGba(file, file.name);
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') return importZip(file);
  alert('PocketPlay takes .zip files (web games, or a zipped .gba) and .gba files.');
}

// GBA: the ROM is stored as one file; saves are kept by mGBA under saveKey (from the file name),
// so deleting and re-adding the same ROM keeps its saves.
async function importGba(blob, name) {
  try {
    progress(0, 'Adding GBA game…');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length < 192 || bytes.length > 64e6 || bytes[0xb2] !== 0x96)
      throw new Error("This doesn't look like a Game Boy Advance ROM (.gba).");
    const base = name.split('/').pop().replace(/\.gba$/i, '');
    const saveKey = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
    const id = newId();
    await PPDB.putFiles([[id + '/rom.gba', new Blob([bytes])]]);
    await PPDB.putGame({ id, title: base, engine: 'Game Boy Advance', kind: 'gba', size: bytes.length, files: 1,
      start: 'rom.gba', saveKey, icon: null, added: Date.now() });
    progress(1, 'Done');
  } catch (err) {
    alert(err && err.name === 'QuotaExceededError' ? 'Not enough storage for this game.' : (err.message || String(err)));
  } finally {
    progress(null);
    render();
  }
}

async function importZip(file) {
  let id = null;
  try {
    progress(0, 'Reading zip…');
    const entries = (await PPZip.listEntries(file)).filter((e) => !e.name.startsWith('__MACOSX/') && !/(^|\/)\.DS_Store$/.test(e.name));
    const lowerAll = new Set(entries.map((e) => e.name.toLowerCase()));
    const start = entries
      .filter((e) => /(^|\/)index\.html?$/i.test(e.name))
      .sort((a, b) => a.name.split('/').length - b.name.split('/').length)[0];
    const gba = !start && entries.find((e) => /\.gba$/i.test(e.name));
    if (gba) { progress(null); return await importGba(await PPZip.readEntry(file, gba), gba.name); }
    if (!start) throw new Error(unsupportedReason(lowerAll));

    const startName = start.name.split('/').pop();
    const root = start.name.slice(0, start.name.length - startName.length);
    const files = entries.filter((e) => e.name.startsWith(root));
    const names = new Set(files.map((e) => e.name.slice(root.length).toLowerCase()));
    const total = files.reduce((s, e) => s + e.usize, 0) || 1;

    id = newId();
    let title = file.name.replace(/\.zip$/i, '');
    let icon = null;
    let batch = [], batchBytes = 0, doneBytes = 0, count = 0;
    for (const entry of files) {
      const rel = entry.name.slice(root.length);
      const blob = await PPZip.readEntry(file, entry);
      if (entry === start) {
        const t = /<title[^>]*>([^<]*)<\/title>/i.exec(await blob.text());
        if (t && t[1].trim()) title = t[1].trim();
      }
      if (rel.toLowerCase() === 'icon/icon.png' && blob.size < 2e6) icon = blob;
      batch.push([id + '/' + rel.toLowerCase(), blob]);
      batchBytes += entry.usize; doneBytes += entry.usize; count++;
      if (batch.length >= 200 || batchBytes > 32e6) {
        await PPDB.putFiles(batch); batch = []; batchBytes = 0;
        progress(doneBytes / total, `Adding ${count} of ${files.length} files…`);
      }
    }
    if (batch.length) await PPDB.putFiles(batch);
    await PPDB.putGame({ id, title, engine: detectEngine(names), size: doneBytes, files: files.length,
      start: startName.toLowerCase(), icon, added: Date.now() });
    progress(1, 'Done');
  } catch (err) {
    if (id) await PPDB.deleteGame(id).catch(() => {});
    const full = err && err.name === 'QuotaExceededError';
    alert(full ? 'Not enough storage for this game. Delete a game or free up space on your phone.' : (err.message || String(err)));
  } finally {
    progress(null);
    render();
  }
}

// ---------- player ----------
function padPref(id) { try { return localStorage.getItem('pp-pad:' + id) === '1'; } catch { return false; } }
function setPad(on) {
  $('#pad').hidden = !on;
  $('#padState').textContent = on ? 'on' : 'off';
  if (current) try { localStorage.setItem('pp-pad:' + current.id, on ? '1' : '0'); } catch {}
}

function play(game) {
  if (game.kind === 'gba') { location.href = 'gba.html?id=' + encodeURIComponent(game.id); return; }
  current = game;
  document.body.classList.add('playing');
  $('#player').hidden = false;
  $('#menu').hidden = true;
  setPad(padPref(game.id));
  frame.src = `play/${game.id}/${game.start}`;
}

function exitGame() {
  frame.src = 'about:blank';
  $('#player').hidden = true;
  document.body.classList.remove('playing');
  current = null;
}

function sendKey(type, k) {
  const w = frame.contentWindow;
  if (!w || !w.document) return;
  const ev = new w.KeyboardEvent(type, { key: k.key, code: k.code, bubbles: true, cancelable: true });
  // Older engines (RPG Maker MV/MZ) read keyCode, which synthetic events leave at 0.
  Object.defineProperty(ev, 'keyCode', { get: () => k.keyCode });
  Object.defineProperty(ev, 'which', { get: () => k.keyCode });
  w.document.dispatchEvent(ev);
}

function setupPlayer() {
  $('#menuBtn').onclick = () => { $('#menu').hidden = !$('#menu').hidden; };
  $('#menu').onclick = (e) => {
    const act = e.target.closest('button') && e.target.closest('button').dataset.act;
    if (act === 'controls') setPad($('#pad').hidden);
    if (act === 'restart' && current) frame.src = `play/${current.id}/${current.start}`;
    if (act === 'exit') exitGame();
    $('#menu').hidden = true;
  };
  for (const b of document.querySelectorAll('#pad [data-key]')) {
    const k = KEYS[b.dataset.key];
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (b.setPointerCapture) b.setPointerCapture(e.pointerId);
      b.classList.add('on');
      sendKey('keydown', k);
    });
    const release = () => { if (!b.classList.contains('on')) return; b.classList.remove('on'); sendKey('keyup', k); };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => b.addEventListener(t, release));
  }
}

// Test hook (used by the desktop test, harmless on the phone).
window.PP = { importFile, importZip, render, play, exitGame, sendKey, KEYS };

boot();
