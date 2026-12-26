// Store audio locally. Only the per-tab reload draft needs the original text.
const maxEntries = 50;

export async function speechKey(request, profile) {
  const bytes = new TextEncoder().encode(JSON.stringify([profile, request]));
  return crypto.subtle.digest('SHA-256', bytes);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('voice-speech', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('audio');
      store.createIndex('created', 'created');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('无法打开语音缓存'));
    request.onsuccess = () => resolve(request.result);
  });
}

async function transaction(mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('audio', mode);
      tx.onabort = () => reject(tx.error);
      const request = operation(tx.objectStore('audio'));
      // Wait for commit before making the audio available for replay after reload.
      tx.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

export async function readSpeech(key) {
  const entry = await transaction('readonly', store => store.get(key));
  return entry?.blob instanceof Blob && entry.blob.size ? entry.blob : null;
}

export function saveSpeech(key, blob) {
  return transaction('readwrite', store => {
    const write = store.put({ blob, created: Date.now() }, key);
    // Evict old recordings without reading their audio into memory.
    const keys = store.index('created').getAllKeys();
    keys.onsuccess = () => {
      for (const old of keys.result.slice(0, -maxEntries)) store.delete(old);
    };
    return write;
  });
}

export function clearSpeech() {
  return transaction('readwrite', store => store.clear());
}
