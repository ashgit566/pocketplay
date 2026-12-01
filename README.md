# PocketPlay

## ▶ [Open PocketPlay](https://ashgit566.github.io/pocketplay/)
On iPhone: open the link in **Safari** → Share → **Add to Home Screen**.

A Safari web app that plays web-based indie games on iPhone: RPG Maker MV / MZ, TyranoBuilder, Construct and other HTML5 games, plus Game Boy Advance ROMs (`.gba`, your own dumps). No App Store, no Mac.

**GBA:** tap **Add game** and pick a `.gba` (or a .zip with one inside). Touch controls: D-pad (slide for diagonals), A, B, L, R, Start, Select. ☰ has Quick save / Quick load (one slot per game), Restart, Exit. In-game saves are kept automatically, also if you delete and re-add the same ROM file.

## Use it
1. On your PC, zip the game's folder (the one with `index.html`; for RPG Maker MV it is often `www`).
2. Copy the .zip to your iPhone (Files app, iCloud Drive, AirDrop).
3. Open PocketPlay in Safari → Share → **Add to Home Screen**.
4. Tap **Add game**, pick the .zip, then **Play**.

In a game, the ☰ button opens: touch controls on/off, restart, exit.

## How it works
- `zip.js` reads the zip with the browser's own `DecompressionStream`, one file at a time.
- `db.js` stores each file in IndexedDB.
- `sw.js` (service worker) serves a stored game at `play/<id>/…`, with case-insensitive file names and byte ranges for audio/video.
- `inject.js` runs inside each game first and gives it its own save space (`localStorage` prefix), so RPG Maker saves don't mix.
- `app.js` is the library, importer, player and touch controls.
- `gba.html` + `gba.js` run GBA games in [mGBA](https://mgba.io) compiled to WebAssembly (`gba/`, MPL-2.0, see `gba/NOTICE.txt`). mGBA uses threads, which need cross-origin isolation; `sw.js` adds those headers for the GBA page only, so web games are unaffected. mGBA keeps saves in its own IndexedDB (`/data/saves`, `/data/states`); the ROM itself stays only in PocketPlay's storage.

No build step, no libraries. Needs iOS 16.4+.

## Not supported yet
RPG Maker XP / VX / VX Ace, Ren'Py, Flash, Godot, ZIP64 zips (over 4 GB or 65,535 files).

## Test locally
`python -m http.server 8765` in this folder, open http://localhost:8765. Test zips are in `test/` (not published).
