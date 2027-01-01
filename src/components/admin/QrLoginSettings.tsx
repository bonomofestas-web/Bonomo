import React, { useCallback, useEffect, useState } from 'react';
import { Monitor } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { ScanQrButton } from '../auth/QrLogin';

interface Entry { approved_at: string; agent: string; entered: boolean }

const device = (agent: string) => {
  const system = /Windows/i.test(agent) ? 'Windows' : /Mac OS/i.test(agent) ? 'Mac' : /Linux/i.test(agent) ? 'Linux' : 'Computador';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Chrome\//.test(agent) ? 'Chrome' : /Firefox\//.test(agent) ? 'Firefox' : /Safari\//.test(agent) ? 'Safari' : '';
  return browser ? `${system} · ${browser}` : system;
};

/** Aba "QR Code" das configurações (só no celular): conectar o computador e ver as conexões que a própria pessoa autorizou. */
export const QrLoginSettings: React.FC<{ card: React.CSSProperties }> = ({ card }) => {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const load = useCallback(() => {
    void supabase.rpc('qr_login_history').then(({ data, error }) => setRows(error ? [] : (data as Entry[]) || []));
  }, []);
  // ao voltar da câmera a tela ganha o foco de novo: a lista se atualiza
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load); }, [load]);

  return (
    <>
      <div style={card}>
        <h3 style={{ margin: '0 0 4px', fontSize: '1rem', color: 'var(--adm-text-title)' }}>Entrar no computador</h3>
        <p style={{ margin: '0 0 14px', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Na tela de login do computador, escolha "QR Code" e conecte por aqui.</p>
        <ScanQrButton label="Escanear QR Code" style={{ width: '100%', minHeight: 44, fontSize: '0.9rem' }} />
      </div>
      <div style={card}>
        <h3 style={{ margin: '0 0 10px', fontSize: '1rem', color: 'var(--adm-text-title)' }}>Histórico de conexões</h3>
        {rows === null ? <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Carregando...</p>
          : !rows.length ? <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Nenhuma conexão por QR Code ainda.</p>
          : rows.map(r => (
            <div key={r.approved_at} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--adm-border)' }}>
              <Monitor size={16} color="var(--adm-text-muted)" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{device(r.agent)}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{new Date(r.approved_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{r.entered ? '' : ' · autorizado, sem entrar'}</div>
              </div>
            </div>
          ))}
      </div>
    </>
  );
};
