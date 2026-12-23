import { toast } from 'sonner';

/**
 * Conta somente leitura (teste vencido ou assinatura bloqueada): o BANCO recusa a gravação com o código TESTE_ENCERRADO.
 * Esta camada só mostra a mensagem amigável em qualquer ação de registro; a trava de verdade fica no banco.
 */
export const LOCK_EVENT = 'f5:account-locked';
let last = 0;
let installed = false;

export function installLockedNotice() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await original(...args);
    if (!response.ok && (response.status === 400 || response.status === 403 || response.status === 409)) {
      try {
        const text = await response.clone().text();
        const limitMark = text.indexOf('LIMITE_DO_PLANO:');
        if (limitMark >= 0) {
          const message = text.slice(limitMark + 'LIMITE_DO_PLANO:'.length).replace(/["\\}\]].*$/s, '').trim();
          if (Date.now() - last > 4000) { last = Date.now(); toast.error(message || 'Seu plano chegou ao limite. Faça o upgrade para continuar.', { duration: 8000 }); }
          window.dispatchEvent(new Event('f5:limits-refresh'));
        }
        const mark = text.indexOf('TESTE_ENCERRADO:');
        if (mark >= 0) {
          const message = text.slice(mark + 'TESTE_ENCERRADO:'.length).replace(/["\\}\]].*$/s, '').trim();
          if (Date.now() - last > 4000) { last = Date.now(); toast.error(message || 'Seu período de teste terminou. Fale com o F5 System para ativar o plano.', { duration: 8000 }); }
          window.dispatchEvent(new Event(LOCK_EVENT));
        }
      } catch { /* resposta sem corpo legível */ }
    }
    return response;
  };
}
