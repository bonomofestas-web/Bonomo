import React, { useEffect, useState } from 'react';
import { uazapiService } from '../../../services/uazapiService';
import { toast } from 'sonner';
import { Phone, PhoneCall, Globe } from 'lucide-react';
import { callApi, type CallSettings } from '../../../services/callService';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { askUpgrade } from '../../../utils/upgrade';
import { callSharedWith, callSharePatch, callShareOf, isCallShared, isCallsOnlySource } from '../../../utils/callSharing';
import { CallSharePicker } from './CallSharePicker';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 10 };
const h: React.CSSProperties = { fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const p: React.CSSProperties = { fontSize: '0.8rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 };
const pill = (on: boolean): React.CSSProperties => ({ padding: '6px 14px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', border: '1px solid var(--adm-border)', background: on ? 'rgba(16,185,129,0.15)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });

/** Números do espaço: quais ligam e qual é a ligação global (usada quando o funil do lead não tem número habilitado). */
const CallNumbers: React.FC = () => {
  const { sources, callSources, scopedMasterId, venues, updateSource } = useAdminState();
  const [busy, setBusy] = useState<string | null>(null);
  const venueIds = new Set((venues || []).map((v: any) => v.id));
  // Só aparecem números realmente conectados: não faz sentido habilitar ligação em instância parada
  // Foto e situação ao vivo (a foto salva é um link do WhatsApp que expira): consulta uma vez ao abrir a tela
  const [live, setLive] = useState<Record<string, { connected: boolean; avatar?: string }>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const lines = (sources || []).filter(s => s.type === 'whatsapp_api' && s.status === 'active' && s.venueId && venueIds.has(s.venueId)
    && (s.configuration as any)?.connectionStatus === 'connected' && live[s.id]?.connected !== false);
  useEffect(() => {
    let on = true;
    const cands = (sources || []).filter(s => s.type === 'whatsapp_api' && s.status === 'active' && (s.configuration as any)?.connectionStatus === 'connected');
    void (async () => {
      for (const src of cands) {
        const cfg: any = src.configuration || {};
        const token = String(src.whatsappInstanceId || cfg.instanceToken || cfg.token || '').trim();
        if (!token) continue;
        try {
          const res: any = await uazapiService.getInstanceStatus(token);
          const connected = res.connected === true || res.status === 'connected' || res.loggedIn === true;
          const avatar = res.profilePictureUrl || cfg.connectedAvatar;
          if (!on) return;
          setLive(prev => ({ ...prev, [src.id]: { connected, avatar } }));
          if (res.profilePictureUrl && res.profilePictureUrl !== cfg.connectedAvatar) void updateSource(src.id, { configuration: { ...cfg, connectedAvatar: res.profilePictureUrl } } as any).catch(() => undefined);
        } catch { /* oscilação: fica com o que está salvo */ }
      }
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(sources || []).length]);
  const venueName = (id?: string) => (venues || []).find((v: any) => v.id === id)?.name || '';
  // Cada negócio mostra os números dele e os que recebe emprestados de outro para ligar
  const borrowedBy = (vid: string) => (callSources || []).filter(s => s.type === 'whatsapp_api' && s.status === 'active' && s.callsEnabled
    && s.venueId !== vid && (s.configuration as any)?.connectionStatus === 'connected' && callSharedWith(s.configuration, vid));
  const groups = (venues || []).map((v: any) => ({ vid: v.id as string, own: lines.filter(s => s.venueId === v.id), borrowed: borrowedBy(v.id) }))
    .filter(g => g.own.length || g.borrowed.length)
    .sort((x, y) => venueName(x.vid).localeCompare(venueName(y.vid), 'pt-BR'));
  const sharedCount = lines.filter(s => isCallShared(s.configuration)).length;
  const enabledCount = lines.filter(s => s.callsEnabled).length;

  const apply = async (id: string, patch: { callsEnabled?: boolean; shareWith?: string[] }) => {
    const src = lines.find(s => s.id === id);
    if (!src || !scopedMasterId) return;
    const cfg: any = { ...(src.configuration || {}) };
    if (patch.shareWith !== undefined) Object.assign(cfg, callSharePatch(patch.shareWith));
    const enabled = patch.callsEnabled ?? (patch.shareWith?.length ? true : !!src.callsEnabled);
    setBusy(id);
    try {
      const { error } = await supabase.from('sources').update({ calls_enabled: enabled, configuration: cfg, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) {
        if (/limite de n/i.test(error.message || '')) {
          askUpgrade('call_numbers');
        } else toast.error(error.message || 'Não foi possível salvar.');
        return;
      }
      await updateSource(id, { callsEnabled: enabled, configuration: cfg });
    } catch (e: any) { toast.error(e?.message || 'Não foi possível salvar.'); } finally { setBusy(null); }
  };

  const btn = (on: boolean): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 10, fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', border: '1px solid ' + (on ? '#10B981' : 'var(--adm-border)'), background: on ? 'rgba(16,185,129,0.12)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });

  return (
    <div style={card}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <div style={h}>Números para ligação</div>
        <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>{lines.length} {lines.length === 1 ? 'número conectado' : 'números conectados'} · {enabledCount} com ligação habilitada · {sharedCount} {sharedCount === 1 ? 'compartilhado' : 'compartilhados'}</span>
      </div>
      <div style={p}>Escolha quais números conectados fazem e recebem ligações. Para um time que atende mais de um negócio, marque no número em quais outros negócios ele também pode ligar.</div>
      {lines.length === 0 && <div style={{ ...p, padding: '14px 16px', borderRadius: 12, border: '1px dashed var(--adm-border)' }}>Nenhum número conectado no momento. Conecte um número de WhatsApp em Origens para habilitar ligações.</div>}
      {groups.map(({ vid, own, borrowed }) => (
        <div key={vid} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
            {venueName(vid) || 'Negócio'} <span style={{ fontWeight: 600, color: 'var(--adm-text-muted)' }}>· {own.length} {own.length === 1 ? 'número próprio' : 'números próprios'}{borrowed.length ? ` · ${borrowed.length} de outro negócio` : ''}</span>
          </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {own.map(s => {
          const cfg: any = s.configuration || {};
          const digits = String(cfg.connectedPhone || '').replace(/\D/g, '');
          const phone = digits.length >= 12 ? `+${digits.slice(0, 2)} (${digits.slice(2, 4)}) ${digits.slice(4, digits.length - 4)}-${digits.slice(-4)}` : digits ? `+${digits}` : 'Telefone não informado';
          const on = !!s.callsEnabled;
          const share = callShareOf(cfg);
          const shared = isCallShared(cfg);
          return (
            <div key={s.id} style={{ border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--adm-bg-card)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {(live[s.id]?.avatar || cfg.connectedAvatar) && !broken[s.id]
                  ? <img src={live[s.id]?.avatar || cfg.connectedAvatar} alt="" onError={() => setBroken(b => ({ ...b, [s.id]: true }))} style={{ width: 46, height: 46, borderRadius: '50%', objectFit: 'cover' }} />
                  : <span style={{ width: 46, height: 46, borderRadius: '50%', background: 'var(--adm-bg-input)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-text-muted)' }}><Phone size={20} /></span>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{phone}</div>
                  {isCallsOnlySource(s) && <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#10B981' }}>Só ligação</div>}
                  {shared && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-accent)' }}><Globe size={11} /> Compartilhado</div>}
                </div>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 800, color: '#10B981' }}><span style={{ width: 7, height: 7, borderRadius: 999, background: '#10B981' }} />Conectado</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" style={btn(on)} disabled={busy === s.id} onClick={() => apply(s.id, { callsEnabled: !on, ...(on && shared && !isCallsOnlySource(s) ? { shareWith: [] } : {}) })}>
                  <PhoneCall size={14} /> {on ? 'Ligação habilitada' : 'Habilitar ligação'}
                </button>
              </div>
              <CallSharePicker venues={venues || []} value={share} disabled={busy === s.id} callsOnly={isCallsOnlySource(s)}
                onChange={ids => apply(s.id, { shareWith: isCallsOnlySource(s) && s.venueId && !ids.includes(s.venueId) ? [s.venueId, ...ids] : ids })} />
            </div>
          );
        })}
        {borrowed.map(s => {
          const digits = String((s.configuration as any)?.connectedPhone || '').replace(/\D/g, '');
          return (
            <div key={s.id} style={{ border: '1px dashed var(--adm-border)', borderRadius: 14, padding: 14, display: 'flex', alignItems: 'center', gap: 12, alignSelf: 'start' }}>
              <span style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--adm-bg-input)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-accent)', flexShrink: 0 }}><Globe size={18} /></span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{digits ? `+${digits} · ` : ''}Número de {venueName(s.venueId) || 'outro negócio'}, usado aqui só para ligação</div>
              </div>
            </div>
          );
        })}
        </div>
        </div>
      ))}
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
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 16, width: '100%', boxSizing: 'border-box' }}>
      <CallNumbers />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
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
      </div>
      <div><button type="button" className="btn-primary" onClick={save} disabled={saving || !cfg}>{saving ? 'Salvando...' : 'Salvar'}</button></div>
    </div>
  );
};
