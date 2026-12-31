// Tiny IndexedDB wrapper: "items" (listing data) and "photos" (image blobs).
import { DB_NAME } from './env.js';

let dbp;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('items', { keyPath: 'id' });
        db.createObjectStore('photos', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const reqP = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const db = {
  allItems: () => tx('items', 'readonly', (s) => reqP(s.getAll())),
  getItem: (id) => tx('items', 'readonly', (s) => reqP(s.get(id))),
  putItem: (item) => tx('items', 'readwrite', (s) => { s.put(item); }),
  deleteItem: (id) => tx('items', 'readwrite', (s) => { s.delete(id); }),
  getPhoto: (id) => tx('photos', 'readonly', (s) => reqP(s.get(id))).then((r) => r?.blob),
  putPhoto: (id, blob) => tx('photos', 'readwrite', (s) => { s.put({ id, blob }); }),
  deletePhoto: (id) => tx('photos', 'readwrite', (s) => { s.delete(id); }),
};
