import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { callApi, type CallSettings } from '../../../services/callService';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 10 };
const h: React.CSSProperties = { fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const p: React.CSSProperties = { fontSize: '0.8rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 };
const pill = (on: boolean): React.CSSProperties => ({ padding: '6px 14px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', border: '1px solid var(--adm-border)', background: on ? 'rgba(16,185,129,0.15)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });

/** Gravação das ligações: quanto tempo guardar e aviso ao contato. Só a gestão altera (o servidor confere). */
export const CallSettingsPanel: React.FC = () => {
  const [cfg, setCfg] = useState<CallSettings | null>(null);
  const [days, setDays] = useState('');
  const [keep, setKeep] = useState(true);
  const [beep, setBeep] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    callApi<CallSettings>('call-settings-get').then(c => {
      setCfg(c); setKeep(c.retentionDays === null); setDays(c.retentionDays ? String(c.retentionDays) : '90'); setBeep(c.beep);
    }).catch(() => setCfg({ retentionDays: null, beep: false }));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await callApi('call-settings-set', { retentionDays: keep ? null : Number(days), beep });
      toast.success('Configuração de ligações salva.');
    } catch (e: any) { toast.error(e?.message || 'Não foi possível salvar.'); } finally { setSaving(false); }
  };

  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 760 }}>
      <div style={card}>
        <div style={h}>Gravações das ligações</div>
        <div style={p}>Todas as ligações feitas e recebidas pelo F5 são gravadas (os dois lados) e ficam na conversa do lead, para quem pode ver esse lead.</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" style={pill(keep)} onClick={() => setKeep(true)} disabled={!cfg}>Guardar para sempre</button>
          <button type="button" style={pill(!keep)} onClick={() => setKeep(false)} disabled={!cfg}>Apagar o áudio depois de</button>
          {!keep && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>
              <input type="number" min={1} max={3650} value={days} onChange={e => setDays(e.target.value)} style={{ width: 80, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)' }} /> dias
            </span>
          )}
        </div>
        <div style={p}>Ao apagar, só o áudio sai; o registro da ligação (quem, quando e quanto tempo) continua na conversa.</div>
      </div>
      <div style={card}>
        <div style={h}>Aviso de gravação ao contato</div>
        <div style={p}>Ligado, o contato ouve dois toques curtos quando a ligação é atendida. Desligado, a gravação é silenciosa. Confirme com o jurídico da sua empresa o que a lei de proteção de dados exige para o seu caso.</div>
        <div><button type="button" style={pill(beep)} onClick={() => setBeep(v => !v)} disabled={!cfg}>{beep ? 'AVISO LIGADO' : 'AVISO DESLIGADO'}</button></div>
      </div>
      <div><button type="button" className="btn-primary" onClick={save} disabled={saving || !cfg}>{saving ? 'Salvando...' : 'Salvar'}</button></div>
    </div>
  );
};
