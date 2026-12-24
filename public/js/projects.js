// My projects: every project you change is kept in the browser's own storage on this device, with a small picture
// of it. Nothing leaves the device. Every call fails quietly (private browsing, storage full): the project you are
// in is still saved the ordinary way.
const DB = 'flux-projects',
  ST = 'projects';
let dbp = null;
function open() {
  return (dbp ||= new Promise((res, rej) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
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
    const t = db.transaction(ST, mode),
      req = fn(t.objectStore(ST));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage is full.'));
  });
}
export const putProject = rec => run('readwrite', s => s.put(rec));
export const getProject = id => run('readonly', s => s.get(id));
export const dropProject = id => run('readwrite', s => s.delete(id));
export const allProjects = async () => ((await run('readonly', s => s.getAll())) || []).sort((a, b) => b.when - a.when);

// "just now", "20 min ago", "yesterday", "3 Nov"
export function ago(when, now = Date.now()) {
  const m = Math.round((now - when) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 60 * 20) return Math.round(m / 60) + ' h ago';
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(when).setHours(0, 0, 0, 0)) / 864e5);
  if (days <= 1) return 'yesterday';
  if (days < 7) return days + ' days ago';
  return new Date(when).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
