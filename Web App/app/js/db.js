// On-device storage (IndexedDB). Nothing is sent anywhere.
// Stores: users, tx (transactions), images (receipt photos), settings.
let DB_NAME = 'cash-in-tracker';
const DB_VERSION = 1;
let dbPromise = null;

/** Use another database (the demo keeps its sample data apart from real records). */
export function useDatabase(name) {
  if (dbPromise) throw new Error('Choose the database before opening it');
  DB_NAME = name;
}

/** Close and delete the current database (used to reset the demo). */
export async function deleteDatabase() {
  if (dbPromise) {
    try { (await dbPromise).close(); } catch { /* not open */ }
    dbPromise = null;
  }
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve(); // another tab still has it open; it is deleted when that closes
  });
}

export function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('tx')) {
          const s = db.createObjectStore('tx', { keyPath: 'id' });
          s.createIndex('at', 'at');
          s.createIndex('ref', 'ref');
        }
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Close other tabs of this app and reload.'));
    });
  }
  return dbPromise;
}

const asPromise = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const finished = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Save was cancelled'));
});

export async function get(store, key) {
  const db = await openDB();
  return asPromise(db.transaction(store).objectStore(store).get(key));
}

export async function getAll(store) {
  const db = await openDB();
  return asPromise(db.transaction(store).objectStore(store).getAll());
}

export async function count(store) {
  const db = await openDB();
  return asPromise(db.transaction(store).objectStore(store).count());
}

export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return finished(tx);
}

export async function del(store, key) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return finished(tx);
}

/** Several writes in one all-or-nothing step. ops: [{store, put}|{store, del}] */
export async function batch(ops) {
  const db = await openDB();
  const stores = [...new Set(ops.map((o) => o.store))];
  const tx = db.transaction(stores, 'readwrite');
  for (const op of ops) {
    const s = tx.objectStore(op.store);
    if ('put' in op) s.put(op.put);
    else s.delete(op.del);
  }
  return finished(tx);
}

export async function keys(store) {
  const db = await openDB();
  return asPromise(db.transaction(store).objectStore(store).getAllKeys());
}
