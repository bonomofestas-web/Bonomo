// Aceite dos termos: aparece no primeiro acesso e sempre que a versão do pacote jurídico muda.
import React, { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { LEGAL_PAGES, LEGAL_VERSION } from '../public/legalText';

export const LegalGate: React.FC<{ onLogout: () => void }> = ({ onLogout }) => {
  const [needs, setNeeds] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let on = true;
    void supabase.rpc('my_legal_state', { p_version: LEGAL_VERSION }).then(({ data, error }) => { if (on && !error && data === false) setNeeds(true); });
    return () => { on = false; };
  }, []);

  if (!needs) return null;
  const accept = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('legal_accept', { p_version: LEGAL_VERSION });
    if (!error) setNeeds(false);
    setBusy(false);
  };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100001, background: 'rgba(8,6,14,0.82)', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={{ maxWidth: 520, width: '100%', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 20, padding: 28 }}>
        <ScrollText size={28} color="var(--adm-accent)" />
        <h2 style={{ margin: '12px 0 6px', fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>Termos e políticas do F5 System</h2>
        <p style={{ margin: '0 0 12px', fontSize: '0.86rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' }}>
          Para continuar, leia e aceite os documentos abaixo. Eles explicam como o sistema funciona, como tratamos dados, cancelamento e uso de IA.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', marginBottom: 16 }}>
          {LEGAL_PAGES.map(p => <a key={p.id} href={`/${p.id}`} target="_blank" rel="noreferrer" style={{ color: 'var(--adm-accent)', fontSize: '0.84rem', fontWeight: 700 }}>{p.title}</a>)}
        </div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.86rem', color: 'var(--adm-text-title)', cursor: 'pointer', marginBottom: 18 }}>
          <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} style={{ marginTop: 3 }} />
          Li e aceito os Termos de Uso, a Política de Privacidade e as demais políticas acima.
        </label>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" onClick={onLogout} style={{ padding: '10px 16px', borderRadius: 11, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Sair</button>
          <button type="button" disabled={!checked || busy} onClick={() => void accept()} style={{ padding: '10px 18px', borderRadius: 11, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: 'pointer', opacity: checked ? 1 : 0.5, fontFamily: 'inherit' }}>Aceitar e continuar</button>
        </div>
      </div>
    </div>
  );
};
