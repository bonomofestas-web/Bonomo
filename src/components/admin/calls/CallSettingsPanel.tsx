import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Phone, PhoneCall, Globe } from 'lucide-react';
import { callApi, type CallSettings } from '../../../services/callService';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { openUpgrade } from '../../../utils/upgrade';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 10 };
const h: React.CSSProperties = { fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const p: React.CSSProperties = { fontSize: '0.8rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 };
const pill = (on: boolean): React.CSSProperties => ({ padding: '6px 14px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', border: '1px solid var(--adm-border)', background: on ? 'rgba(16,185,129,0.15)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });

/** Números do espaço: quais ligam e qual é a ligação global (usada quando o funil do lead não tem número habilitado). */
const CallNumbers: React.FC = () => {
  const { sources, scopedMasterId, venues, updateSource } = useAdminState();
  const [busy, setBusy] = useState<string | null>(null);
  const venueIds = new Set((venues || []).map((v: any) => v.id));
  const lines = (sources || []).filter(s => s.type === 'whatsapp_api' && s.venueId && venueIds.has(s.venueId));

  const apply = async (id: string, patch: { callsEnabled?: boolean; pool?: boolean }) => {
    const src = lines.find(s => s.id === id);
    if (!src || !scopedMasterId) return;
    const cfg: any = { ...(src.configuration || {}) };
    if (patch.pool !== undefined) cfg.calls_pool = patch.pool;
    const enabled = patch.callsEnabled ?? (patch.pool ? true : !!src.callsEnabled);
    setBusy(id);
    try {
      const { error } = await supabase.from('sources').update({ calls_enabled: enabled, configuration: cfg, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) {
        if (/limite de n/i.test(error.message || '')) {
          toast.error('O plano atual atingiu o limite de números para ligação. Faça o upgrade para habilitar mais.', { action: { label: 'Ver planos', onClick: openUpgrade } });
        } else toast.error(error.message || 'Não foi possível salvar.');
        return;
      }
      await updateSource(id, { callsEnabled: enabled, configuration: cfg });
    } catch (e: any) { toast.error(e?.message || 'Não foi possível salvar.'); } finally { setBusy(null); }
  };

  const btn = (on: boolean): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 10, fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', border: '1px solid ' + (on ? '#10B981' : 'var(--adm-border)'), background: on ? 'rgba(16,185,129,0.12)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });

  return (
    <div style={card}>
      <div style={h}>Números para ligação</div>
      <div style={p}>Escolha quais números conectados fazem e recebem ligações. A ligação global usa o número como linha geral: quando o funil do lead não tem número habilitado, a chamada sai por ele (e já habilita a ligação).</div>
      {lines.length === 0 && <div style={p}>Nenhum número de WhatsApp conectado.</div>}
      {lines.map(s => {
        const cfg: any = s.configuration || {};
        const phone = cfg.connectedPhone || '';
        const on = !!s.callsEnabled;
        const pool = cfg.calls_pool === true;
        return (
          <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--adm-border)', flexWrap: 'wrap' }}>
            {cfg.connectedAvatar
              ? <img src={cfg.connectedAvatar} alt="" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }} />
              : <span style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--adm-bg-input)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-text-muted)' }}><Phone size={18} /></span>}
            <div style={{ flex: 1, minWidth: 160 }}>
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{s.name}</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{phone ? `+${String(phone).replace(/\D/g, '')}` : 'Telefone não informado'}</div>
            </div>
            <button type="button" style={btn(on)} disabled={busy === s.id} onClick={() => apply(s.id, { callsEnabled: !on, ...(on && pool ? { pool: false } : {}) })}>
              <PhoneCall size={14} /> {on ? 'Ligação habilitada' : 'Habilitar ligação'}
            </button>
            <button type="button" style={btn(pool)} disabled={busy === s.id} onClick={() => apply(s.id, { pool: !pool })}>
              <Globe size={14} /> {pool ? 'Ligação global ativa' : 'Ligação global'}
            </button>
          </div>
        );
      })}
    </div>
  );
};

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
      <CallNumbers />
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
