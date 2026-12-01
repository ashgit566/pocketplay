// PocketPlay GBA player: runs a stored .gba ROM in mGBA (WebAssembly).
// mGBA needs cross-origin isolation; sw.js adds the headers for this page and gba/*.
import mGBA from './gba/mgba.js';

const $ = (s) => document.querySelector(s);
const id = new URLSearchParams(location.search).get('id');
let emu = null;
let syncing = null;

function fail(text) { const m = $('#msg'); m.textContent = text; m.hidden = false; }
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 1500);
}

// Write mGBA's files (in-game saves, quick save) to storage. Calls are chained, never overlapping.
function sync() {
  if (!emu) return Promise.resolve();
  syncing = (syncing || Promise.resolve()).then(() => emu.FSSync()).catch((e) => console.warn(e));
  return syncing;
}

async function start() {
  if (!self.crossOriginIsolated) {
    // The service worker adds the needed headers; a first load may come before it is in control.
    if (!sessionStorage.getItem('pp-gba-reload') && 'serviceWorker' in navigator) {
      sessionStorage.setItem('pp-gba-reload', '1');
      await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
      location.reload(); return;
    }
    return fail('The GBA player could not start in this browser. Close PocketPlay completely and open it again.');
  }
  sessionStorage.removeItem('pp-gba-reload');

  const game = id && await PPDB.getGame(id);
  if (!game) return fail('Game not found. Go back and add it again.');
  document.title = game.title;
  const rom = await PPDB.getFile(id + '/' + game.start);
  if (!rom) return fail('This game\'s files are missing. Delete it and add it again.');

  emu = await mGBA({ canvas: $('#canvas') });
  await emu.FSInit();
  emu.setCoreSettings({ autoSaveStateEnable: false, restoreAutoSaveStateOnLoad: false });
  // The ROM is only put in mGBA's file system long enough to load it, so it isn't stored twice.
  const romPath = `/data/games/${game.saveKey}.gba`;
  emu.FS.writeFile(romPath, new Uint8Array(await rom.arrayBuffer()));
  const ok = emu.loadGame(romPath, `/data/saves/${game.saveKey}.sav`);
  emu.FS.unlink(romPath);
  if (!ok) return fail('mGBA could not open this ROM.');
  emu.addCoreCallbacks({ saveDataUpdatedCallback: () => sync() });
  setupMenu();
  setupPad();
}

function setupMenu() {
  $('#menuBtn').onclick = () => { $('#menu').hidden = !$('#menu').hidden; };
  $('#menu').onclick = async (e) => {
    const act = e.target.closest('button') && e.target.closest('button').dataset.act;
    $('#menu').hidden = true;
    if (act === 'save') { toast(emu.saveState(1) ? 'Saved' : 'Could not save'); await sync(); }
    if (act === 'load') toast(emu.loadState(1) ? 'Loaded' : 'No quick save yet');
    if (act === 'restart') emu.quickReload();
    if (act === 'exit') { await sync(); emu.quitGame(); location.href = './'; }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { emu.pauseGame(); sync(); } else emu.resumeGame();
  });
  addEventListener('pagehide', () => sync());
}

function setupPad() {
  for (const b of document.querySelectorAll('#gpad [data-btn]')) {
    const name = b.dataset.btn;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (b.setPointerCapture) b.setPointerCapture(e.pointerId);
      b.classList.add('on'); emu.buttonPress(name);
    });
    const release = () => { if (!b.classList.contains('on')) return; b.classList.remove('on'); emu.buttonUnpress(name); };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => b.addEventListener(t, release));
  }

  // D-pad is one touch zone: the thumb can slide between directions, diagonals included.
  const zone = $('.dzone');
  let held = new Set();
  const setDirs = (next) => {
    for (const d of held) if (!next.has(d)) { emu.buttonUnpress(d); zone.querySelector('.' + d).classList.remove('on'); }
    for (const d of next) if (!held.has(d)) { emu.buttonPress(d); zone.querySelector('.' + d).classList.add('on'); }
    held = next;
  };
  const aim = (e) => {
    const r = zone.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    const next = new Set();
    if (Math.hypot(x, y) > 0.12) {
      const a = Math.atan2(y, x) * 180 / Math.PI; // 0 = right, 90 = down
      if (a > -67.5 && a < 67.5) next.add('right');
      if (a > 112.5 || a < -112.5) next.add('left');
      if (a > 22.5 && a < 157.5) next.add('down');
      if (a < -22.5 && a > -157.5) next.add('up');
    }
    setDirs(next);
  };
  zone.addEventListener('pointerdown', (e) => { e.preventDefault(); zone.setPointerCapture(e.pointerId); aim(e); });
  zone.addEventListener('pointermove', (e) => { if (zone.hasPointerCapture(e.pointerId)) aim(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => zone.addEventListener(t, () => setDirs(new Set())));
  document.addEventListener('contextmenu', (e) => e.preventDefault());
}

// Test hook (used by the desktop test).
window.PPGBA = { get emu() { return emu; }, sync };

start().catch((e) => fail('The GBA player hit an error: ' + (e && e.message || e)));
