/**
 * Cadence IndexedDB Storage Layer
 * Stores compressed meal photos, daily meal logs, and mirrored workout state
 * for durable offline storage without localStorage quota limits.
 */

const DB_NAME = 'cadence_pcl_db';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('meals')) {
        const mealStore = db.createObjectStore('meals', { keyPath: 'id' });
        mealStore.createIndex('by_date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('photos')) {
        db.createObjectStore('photos', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
  return dbPromise;
}

async function runTx(storeName, mode, fn) {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      let resultVal;
      if (req && typeof req.onsuccess !== 'undefined') {
        req.onsuccess = () => {
          resultVal = req.result;
        };
        req.onerror = () => reject(req.error);
      }
      tx.oncomplete = () => resolve(resultVal);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  } catch {
    return null;
  }
}

export const db = {
  async putMeal(meal) {
    return runTx('meals', 'readwrite', (s) => s.put(meal));
  },

  async deleteMeal(mealId, photoId = null) {
    await runTx('meals', 'readwrite', (s) => s.delete(mealId));
    if (photoId) {
      await runTx('photos', 'readwrite', (s) => s.delete(photoId));
    }
  },

  async getAllMeals() {
    const rows = await runTx('meals', 'readonly', (s) => s.getAll());
    if (!Array.isArray(rows)) return [];
    return rows.sort((a, b) => {
      const cmpDate = (a.date || '').localeCompare(b.date || '');
      if (cmpDate !== 0) return cmpDate;
      return (a.time || '00:00').localeCompare(b.time || '00:00');
    });
  },

  async putPhoto(photoRecord) {
    return runTx('photos', 'readwrite', (s) => s.put(photoRecord));
  },

  async getAllPhotosMap() {
    const rows = await runTx('photos', 'readonly', (s) => s.getAll());
    const map = new Map();
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r && r.id) map.set(r.id, r);
      }
    }
    return map;
  },

  async setKV(key, value) {
    return runTx('kv', 'readwrite', (s) => s.put({ key, value, updatedAt: Date.now() }));
  },

  async getKV(key) {
    const rec = await runTx('kv', 'readonly', (s) => s.get(key));
    return rec ? rec.value : null;
  },
};
