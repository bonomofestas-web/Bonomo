/**
 * Reinício do app nos aparelhos. Mudar DATA_RESET numa versão faz duas coisas:
 * - quem está com o app aberto recebe o aviso de atualização sem a opção de adiar;
 * - ao abrir, as cópias locais de dados (leads, clientes, conversas) são descartadas e baixadas de novo.
 * Login, preferências e rascunhos ficam. Os arquivos do app não precisam disso: cada versão tem nomes novos.
 */
import { isDemoMode } from '../demo/demoMode';

export const DATA_RESET = '2026-12-28';
const FLAG = 'f5_data_reset';
const LOCAL_COPIES = /^(f5|bonomo)_admin_(leads|clients)_v\d+$/;

export function applyAppReset() {
  if (isDemoMode) return; // a demonstração guarda os dados dela nas mesmas chaves
  try {
    if (localStorage.getItem(FLAG) === DATA_RESET) return;
    Object.keys(localStorage).filter(k => LOCAL_COPIES.test(k)).forEach(k => localStorage.removeItem(k));
    localStorage.setItem(FLAG, DATA_RESET);
    // a exclusão entra na fila do navegador antes de o app abrir o banco local de novo
    indexedDB.deleteDatabase('f5-lead-rows');
    void indexedDB.databases?.().then(list => list.forEach(d => { if (d.name?.startsWith('f5-chat-cache-')) indexedDB.deleteDatabase(d.name); }));
    void window.caches?.keys().then(keys => keys.forEach(k => void window.caches.delete(k)));
  } catch { /* armazenamento bloqueado: segue sem limpar */ }
}
