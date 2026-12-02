// Keeps loaded footage and 3D scans in the browser's own storage (IndexedDB) on this device, so a project still has them after a reload.
// Nothing leaves the device. Every call fails quietly (private browsing, storage full): the app works the same, it just forgets files.
const DB = 'flux-files',
  ST = 'files';
let dbp = null;
function open() {
  return (dbp ||= new Promise((res, rej) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) {
      rej(e);
    }
  }));
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode);
    const req = fn(t.objectStore(ST));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage is full.'));
  });
}
export const putFile = (key, rec) => run('readwrite', s => s.put(rec, key));
export const getFile = key => run('readonly', s => s.get(key));
export const delFile = key => run('readwrite', s => s.delete(key));
export const allKeys = () => run('readonly', s => s.getAllKeys());
export const newKey = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
