import React, { useEffect, useState } from 'react';
import { uazapiService } from '../../../services/uazapiService';
import { toast } from 'sonner';
import { Phone, PhoneCall, Globe } from 'lucide-react';
import { callApi, type CallSettings } from '../../../services/callService';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { askUpgrade } from '../../../utils/upgrade';
import { CALL_SCOPE_LABEL, callFunnelOf, callScopeOf, callSharedWith, callSharePatch, callShareOf, isCallShared, isCallsOnlySource, type CallShare } from '../../../utils/callSharing';
import type { Source } from '../../../types/sources';
import { isModuleEnabled } from '../../../utils/entitlements';
import { CallSharePicker, type CallReach } from './CallSharePicker';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 10 };
const h: React.CSSProperties = { fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const p: React.CSSProperties = { fontSize: '0.8rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 };
const pill = (on: boolean): React.CSSProperties => ({ padding: '6px 14px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', border: '1px solid var(--adm-border)', background: on ? 'rgba(16,185,129,0.15)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });

/**
 * Números de WhatsApp em cartões (tela de Origens): para que servem, se ligam e onde.
 * `only` são os números a mostrar; `onOpen` abre o cadastro; `footer` é o movimento do número.
 */
export const CallNumbers: React.FC<{ only: Source[]; onOpen: (s: Source) => void; footer?: (s: Source) => React.ReactNode }> = ({ only, onOpen, footer }) => {
  const { sources, callSources, scopedMasterId, venues, funnels, entitlements, updateSource } = useAdminState();
  const canCallModule = isModuleEnabled(entitlements, 'ligacoes');
  const [busy, setBusy] = useState<string | null>(null);
  const venueIds = new Set((venues || []).map((v: any) => v.id));
  // Foto e situação ao vivo (a foto salva é um link do WhatsApp que expira): consulta uma vez ao abrir a tela
  const [live, setLive] = useState<Record<string, { connected: boolean; avatar?: string }>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const lines: Source[] = only.filter(s => s.venueId && venueIds.has(s.venueId));
  const isConnected = (s: Source) => live[s.id]?.connected ?? (s.configuration as any)?.connectionStatus === 'connected';
  useEffect(() => {
    let on = true;
    const cands: Source[] = (sources || []).filter((s: Source) => s.type === 'whatsapp_api' && s.status === 'active' && (s.configuration as any)?.connectionStatus === 'connected');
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
  const borrowedBy = (vid: string): Source[] => (canCallModule ? callSources || [] : []).filter((s: Source) => s.type === 'whatsapp_api' && s.status === 'active' && s.callsEnabled
    && s.venueId !== vid && (s.configuration as any)?.connectionStatus === 'connected' && callSharedWith(s.configuration, vid));
  const groups = (venues || []).map((v: any) => ({ vid: v.id as string, own: lines.filter(s => s.venueId === v.id), borrowed: borrowedBy(v.id) }))
    .filter(g => g.own.length || g.borrowed.length)
    .sort((x, y) => venueName(x.vid).localeCompare(venueName(y.vid), 'pt-BR'));
  const sharedCount = lines.filter(s => isCallShared(s.configuration)).length;
  const enabledCount = lines.filter(s => s.callsEnabled).length;

  const apply = async (id: string, patch: { callsEnabled?: boolean; shareWith?: CallShare; reach?: CallReach }) => {
    const src = lines.find(s => s.id === id);
    if (!src || !scopedMasterId) return;
    const cfg: any = { ...(src.configuration || {}) };
    if (patch.shareWith !== undefined) Object.assign(cfg, callSharePatch(patch.shareWith));
    if (patch.reach) Object.assign(cfg, { calls_scope: patch.reach.scope, calls_funnel_ids: patch.reach.funnelIds });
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <div style={h}>Números de WhatsApp</div>
        <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>{lines.length} {lines.length === 1 ? 'número' : 'números'}{canCallModule ? ` · ${enabledCount} com ligação habilitada · ${sharedCount} ${sharedCount === 1 ? 'compartilhado' : 'compartilhados'}` : ''}</span>
      </div>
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
          const connected = isConnected(s);
          const funnel = (funnels || []).find((f: any) => f.id === s.funnelId);
          const reach = callScopeOf(cfg);
          const use = isCallsOnlySource(s)
            ? `Só ligação · ${reach.scope === 'funnels' ? `${reach.funnelIds.length} ${reach.funnelIds.length === 1 ? 'funil escolhido' : 'funis escolhidos'}` : CALL_SCOPE_LABEL[reach.scope]}`
            : funnel ? `Funil: ${funnel.name}${callFunnelOf(funnel)?.isPostSale ? ' (Pós-venda)' : ''}` : 'Sem funil';
          return (
            <div key={s.id} style={{ border: `1px solid ${connected ? (on ? 'var(--adm-accent)' : 'var(--adm-border)') : '#EF4444'}`, borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--adm-bg-card)' }}>
              <div role="button" tabIndex={0} title="Abrir o número" onClick={() => onOpen(s)} onKeyDown={e => { if (e.key === 'Enter') onOpen(s); }} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                {(live[s.id]?.avatar || cfg.connectedAvatar) && !broken[s.id]
                  ? <img src={live[s.id]?.avatar || cfg.connectedAvatar} alt="" onError={() => setBroken(b => ({ ...b, [s.id]: true }))} style={{ width: 46, height: 46, borderRadius: '50%', objectFit: 'cover' }} />
                  : <span style={{ width: 46, height: 46, borderRadius: '50%', background: 'var(--adm-bg-input)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-text-muted)' }}><Phone size={20} /></span>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{phone}</div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 800, color: isCallsOnlySource(s) ? '#10B981' : funnel ? 'var(--adm-text-title)' : '#F59E0B' }}>{use}</div>
                  {shared && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-accent)' }}><Globe size={11} /> Compartilhado</div>}
                </div>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 800, color: connected ? '#10B981' : '#EF4444' }}><span style={{ width: 7, height: 7, borderRadius: 999, background: connected ? '#10B981' : '#EF4444' }} />{connected ? 'Conectado' : 'Desconectado'}</span>
              </div>
              {footer?.(s)}
              {canCallModule && (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" style={btn(on)} disabled={busy === s.id || (!connected && !on)} onClick={() => apply(s.id, { callsEnabled: !on, ...(on && shared && !isCallsOnlySource(s) ? { shareWith: [] } : {}) })}>
                      <PhoneCall size={14} /> {on ? 'Ligação habilitada' : 'Habilitar ligação'}
                    </button>
                  </div>
                  <CallSharePicker venues={venues || []} value={share} disabled={busy === s.id} callsOnly={isCallsOnlySource(s)}
                    onChange={next => apply(s.id, { shareWith: isCallsOnlySource(s) && s.venueId && next !== 'all' && !next.includes(s.venueId) ? [s.venueId, ...next] : next })}
                    reach={reach} onReachChange={r => apply(s.id, { reach: r })} />
                </>
              )}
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
      <div style={p}>Os números e onde cada um liga são configurados em Origens, junto com o atendimento.</div>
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
