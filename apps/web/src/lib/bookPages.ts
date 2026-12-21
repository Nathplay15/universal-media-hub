/** Pages des BD et livres téléchargés (IndexedDB) : image (Blob) ou chapitre HTML */
export type StoredPage = Blob | { html: string; base: string };

const DB = 'umh_books';
const STORE = 'pages';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => {
        dbp = null;
        reject(r.error);
      };
    });
  }
  return dbp;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

const key = (ref: string, i: number) => `${ref}\n${i}`;
export const putPage = (ref: string, i: number, v: StoredPage) => run<void>('readwrite', (s) => s.put(v, key(ref, i)));
export const getPage = (ref: string, i: number) => run<StoredPage | undefined>('readonly', (s) => s.get(key(ref, i)));
export const hasPage = async (ref: string, i: number) => (await run<number>('readonly', (s) => s.count(key(ref, i)))) > 0;
/** Toutes les pages d'un titre (clés « ref\n0 » à « ref\n99999 ») */
export const deletePages = (ref: string) => run<void>('readwrite', (s) => s.delete(IDBKeyRange.bound(`${ref}\n`, `${ref}\n\uffff`))).catch(() => undefined);
