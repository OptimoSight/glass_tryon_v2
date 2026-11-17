// Local frame library (IndexedDB). v2 stores GLBs in the browser; v3 (CRM) replaces this with a server API.
const DB = 'glass-tryon', STORE = 'frames';
const open = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode), s = t.objectStore(STORE), r = fn(s); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); }); };

export const saveFrame = (f) => tx('readwrite', (s) => s.put({ ...f, created: Date.now() }));
export const listFrames = async () => { try { return (await tx('readonly', (s) => s.getAll())) || []; } catch { return []; } };
export const deleteFrame = (id) => tx('readwrite', (s) => s.delete(id));

/** Library records -> catalogue entries understood by the try-on app. */
export async function libraryCatalog() {
  return (await listFrames()).sort((a, b) => b.created - a.created).map((f) => ({
    id: 'lib-' + f.id, name: f.name, price: f.price || '', glb: URL.createObjectURL(f.glb), thumb: f.thumb, fit: f.fit || {}, fromLibrary: true,
    colors: [{ id: 'default', name: f.colorName || 'Default', swatch: f.swatch || '#222' }],
  }));
}
