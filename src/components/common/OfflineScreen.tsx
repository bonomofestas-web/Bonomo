import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';

/**
 * Sem internet: tampa o sistema com um aviso e, ao voltar a rede, recarrega a página.
 * Evita a pessoa seguir mexendo numa tela desatualizada (PC que hibernou, Wi-Fi que caiu).
 */
export const OfflineScreen: React.FC = () => {
  const [offline, setOffline] = useState<boolean>(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const wasOffline = useRef(offline);

  useEffect(() => {
    const goOffline = () => { wasOffline.current = true; setOffline(true); };
    const goOnline = () => {
      setOffline(false);
      // voltou depois de cair: recarrega para trazer tudo atualizado
      if (wasOffline.current) { wasOffline.current = false; window.location.reload(); }
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => { window.removeEventListener('offline', goOffline); window.removeEventListener('online', goOnline); };
  }, []);

  if (!offline) return null;
  return (
    <div role="alertdialog" aria-live="assertive" style={{ position: 'fixed', inset: 0, zIndex: 2147483000, display: 'grid', placeItems: 'center', padding: 24, background: 'rgba(8,8,12,0.94)', color: '#fff', textAlign: 'center', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      <div style={{ maxWidth: 420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <WifiOff size={44} />
        <strong style={{ fontSize: '1.25rem' }}>Você está sem internet</strong>
        <span style={{ fontSize: '0.92rem', opacity: 0.85, lineHeight: 1.5 }}>
          O sistema perdeu a conexão e as informações na tela podem estar desatualizadas. Atualize a página e tente retomar. Quando a internet voltar, a página recarrega sozinha.
        </span>
        <button type="button" onClick={() => window.location.reload()}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 20px', borderRadius: 12, border: 'none', background: '#fff', color: '#111', fontWeight: 800, cursor: 'pointer' }}>
          <RefreshCw size={16} /> Atualizar página
        </button>
      </div>
    </div>
  );
};
