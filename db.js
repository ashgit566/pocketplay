// Game library storage (IndexedDB). Shared by the page and the service worker.
// games: { id, title, engine, size, files, start, icon(Blob|null), added }
// files: key "<gameId>/<path in lower case>" -> Blob
(function (g) {
  const DB_NAME = 'pocketplay';
  const DB_VERSION = 1;
  let dbPromise;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open(DB_NAME, DB_VERSION);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return dbPromise;
  }
  const result = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const finished = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });

  async function tx(stores, mode) { return (await open()).transaction(stores, mode); }

  g.PPDB = {
    async listGames() { return result((await tx('games', 'readonly')).objectStore('games').getAll()); },
    async getGame(id) { return result((await tx('games', 'readonly')).objectStore('games').get(id)); },
    async putGame(game) { const t = await tx('games', 'readwrite'); t.objectStore('games').put(game); return finished(t); },
    async putFiles(entries) {
      const t = await tx('files', 'readwrite');
      const s = t.objectStore('files');
      for (const [key, blob] of entries) s.put(blob, key);
      return finished(t);
    },
    async getFile(key) { return result((await tx('files', 'readonly')).objectStore('files').get(key)); },
    async deleteGame(id) {
      const t = await tx(['games', 'files'], 'readwrite');
      t.objectStore('games').delete(id);
      t.objectStore('files').delete(IDBKeyRange.bound(id + '/', id + '/￿'));
      return finished(t);
    },
  };
})(self);
