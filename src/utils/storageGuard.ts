// O navegador dá cerca de 5 MB por site. Cópias de leads/clientes são refeitas pelo servidor, então podem ser descartadas.
// Login, preferências e rascunhos nunca são apagados daqui.
export const LEADS_CACHE_KEY = 'f5_admin_leads_v11';
const CLIENTS_CACHE_KEY = 'bonomo_admin_clients_v9';
export const LEADS_CACHE_MAX_CHARS = 1_500_000;

const OLD_CACHE = /^(f5|bonomo)_admin_(leads|clients)_v\d+$/;

function removeOldCaches() {
  Object.keys(localStorage)
    .filter(k => OLD_CACHE.test(k) && k !== LEADS_CACHE_KEY && k !== CLIENTS_CACHE_KEY)
    .forEach(k => localStorage.removeItem(k));
}

export function installStorageGuard() {
  try {
    removeOldCaches();
    if ((localStorage.getItem(LEADS_CACHE_KEY)?.length || 0) > LEADS_CACHE_MAX_CHARS) localStorage.removeItem(LEADS_CACHE_KEY);
  } catch { /* armazenamento bloqueado pelo navegador */ }

  const rawSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    try {
      rawSetItem.call(this, key, value);
      return;
    } catch { /* sem espaço: libera os caches e tenta de novo */ }
    try {
      removeOldCaches();
      [LEADS_CACHE_KEY, CLIENTS_CACHE_KEY].filter(k => k !== key).forEach(k => localStorage.removeItem(k));
      rawSetItem.call(this, key, value);
    } catch (error) {
      console.warn(`Armazenamento do navegador cheio: "${key}" não foi salvo.`, error);
    }
  };
}
