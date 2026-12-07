/**
 * Cadence IndexedDB Storage Layer
 * Stores compressed meal photos, daily meal logs, USDA lookup cache,
 * and mirrors workout state for durable offline storage without localStorage quota limits.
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
      if (!db.objectStoreNames.contains('usdaCache')) {
        db.createObjectStore('usdaCache', { keyPath: 'key' });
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
  /** Save or update a meal record */
  async putMeal(meal) {
    return runTx('meals', 'readwrite', (s) => s.put(meal));
  },

  /** Delete a meal record (and optionally its linked photo) */
  async deleteMeal(mealId, photoId = null) {
    await runTx('meals', 'readwrite', (s) => s.delete(mealId));
    if (photoId) {
      await runTx('photos', 'readwrite', (s) => s.delete(photoId));
    }
  },

  /** Load all meals sorted chronologically */
  async getAllMeals() {
    const rows = await runTx('meals', 'readonly', (s) => s.getAll());
    if (!Array.isArray(rows)) return [];
    return rows.sort((a, b) => {
      const cmpDate = (a.date || '').localeCompare(b.date || '');
      if (cmpDate !== 0) return cmpDate;
      return (a.time || '00:00').localeCompare(b.time || '00:00');
    });
  },

  /** Load meals for a specific ISO date (YYYY-MM-DD) */
  async getMealsByDate(isoDate) {
    try {
      const database = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = database.transaction('meals', 'readonly');
        const idx = tx.objectStore('meals').index('by_date');
        const req = idx.getAll(isoDate);
        req.onsuccess = () => {
          const list = Array.isArray(req.result) ? req.result : [];
          list.sort((a, b) => (a.time || '00:00').localeCompare(b.time || '00:00'));
          resolve(list);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  },

  /** Store compressed photo thumbnail + medium preview */
  async putPhoto(photoRecord) {
    return runTx('photos', 'readwrite', (s) => s.put(photoRecord));
  },

  /** Retrieve photo record by photoId */
  async getPhoto(photoId) {
    if (!photoId) return null;
    return runTx('photos', 'readonly', (s) => s.get(photoId));
  },

  /** Load all photos into a Map<photoId, photoRecord> */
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

  /** Cache a USDA FoodData Central query */
  async putUsdaCache(key, results) {
    return runTx('usdaCache', 'readwrite', (s) =>
      s.put({ key, results, cachedAt: Date.now() })
    );
  },

  async getUsdaCache(key, maxAgeMs = 1000 * 60 * 60 * 24 * 14) {
    const rec = await runTx('usdaCache', 'readonly', (s) => s.get(key));
    if (!rec) return null;
    if (Date.now() - rec.cachedAt > maxAgeMs) return null;
    return rec.results || null;
  },

  /** Mirror workout/settings state in IndexedDB alongside localStorage */
  async setKV(key, value) {
    return runTx('kv', 'readwrite', (s) => s.put({ key, value, updatedAt: Date.now() }));
  },

  async getKV(key) {
    const rec = await runTx('kv', 'readonly', (s) => s.get(key));
    return rec ? rec.value : null;
  },
};
