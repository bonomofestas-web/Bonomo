/**
 * Cópia local das linhas de `leads` (IndexedDB) para baixar só o que mudou desde a última visita.
 * - Fonte da verdade continua sendo o banco: a lista de ids é conferida a cada carga (apagados e sem acesso somem).
 * - Escopo por Master + usuário; apagada no logout.
 * - Vale por 7 dias e apenas para o mesmo build do app (coluna nova no banco nunca fica faltando).
 * - Qualquer falha cai em carga completa.
 */
declare const __BUILD_ID__: string;

const DB_NAME = 'f5-lead-rows';
const STORE = 'snapshots';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface Snapshot { scope: string; build: string; fullAt: number; rows: any[] }

const build = () => (typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev');

function open(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'scope' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

export const leadRowCache = {
  async load(scope: string): Promise<Snapshot | null> {
    const db = await open();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(scope);
        req.onsuccess = () => {
          const snap = req.result as Snapshot | undefined;
          resolve(snap && snap.build === build() && Date.now() - snap.fullAt < MAX_AGE_MS && snap.rows.length ? snap : null);
        };
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  },
  async save(scope: string, rows: any[], fullAt: number): Promise<void> {
    const db = await open();
    if (!db) return;
    try { db.transaction(STORE, 'readwrite').objectStore(STORE).put({ scope, build: build(), fullAt, rows } satisfies Snapshot); } catch { /* cota ou aba anônima */ }
  },
  async clearAll(): Promise<void> {
    const db = await open();
    if (!db) return;
    try { db.transaction(STORE, 'readwrite').objectStore(STORE).clear(); } catch { /* ignore */ }
  },
};
