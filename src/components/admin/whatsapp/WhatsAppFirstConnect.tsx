// Mensagens sem nenhum número conectado: aviso e conexão rápida (nome, unidade, funil e QR Code) sem sair da tela.
import { isCallsOnlySource } from '../../../utils/callSharing';
import React, { useState } from 'react';
import { Loader2, QrCode, Smartphone, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { Select } from '../../ui';
import { AdminWhatsAppConnectModal } from '../AdminWhatsAppConnectModal';
import { isUserDirector } from '../../../utils/accessPermissions';

const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.86rem', fontFamily: 'inherit', outline: 'none' };
const primary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '11px 18px', borderRadius: 12, border: 0, background: '#059669', color: '#fff', fontSize: '0.86rem', fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer' };
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' };

export const WhatsAppFirstConnect: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { sources, venues: scopedVenues, funnels, leads, currentUser, isInitialSyncComplete, addSource } = useAdminState();
  const [form, setForm] = useState<{ name: string; venueId: string; funnelId: string } | null>(null);
  const [sourceId, setSourceId] = useState('');
  const [busy, setBusy] = useState(false);

  const venueIds = new Set(scopedVenues.map(v => v.id));
  const mine = sources.filter(s => s.type === 'whatsapp_api' && !isCallsOnlySource(s) && venueIds.has(s.venueId));
  const none = isInitialSyncComplete && !mine.some(s => (s.configuration as { connectedPhone?: string } | undefined)?.connectedPhone);
  // Quem já tem conversa (o número só caiu) continua vendo a caixa; o aviso vai no topo
  const hasHistory = none && leads.some(l => l.lastMessageAt && venueIds.has(l.venueId));
  const canConnect = Boolean(currentUser && (currentUser.role === 'master' || currentUser.role === 'admin' || currentUser.isDev || isUserDirector(currentUser)));

  const funnelsOf = (venueId: string) => funnels.filter(f => f.venueId === venueId && !f.isPostSale && !f.parentFunnelId && !f.isHidden);
  const openForm = () => {
    const venueId = scopedVenues[0]?.id || '';
    setForm({ name: 'WhatsApp Comercial', venueId, funnelId: funnelsOf(venueId)[0]?.id || '' });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.name.trim()) { toast.error('Dê um nome para este número.'); return; }
    // número cadastrado e nunca conectado é reaproveitado, para não gastar outro do plano
    const pending = mine.find(s => s.venueId === form.venueId && !s.whatsappInstanceId);
    setBusy(true);
    try {
      const id = pending?.id || await addSource({ name: form.name.trim(), venueId: form.venueId, type: 'whatsapp_api', funnelId: form.funnelId, status: 'inactive', configuration: { whatsappDisplayName: form.name.trim() } });
      setSourceId(id);
      setForm(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível criar a conexão.');
    } finally {
      setBusy(false);
    }
  };

  const action = canConnect
    ? <button type="button" style={primary} onClick={openForm}><QrCode size={17} /> Fazer a primeira conexão</button>
    : <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>Peça ao gestor do negócio para conectar o número.</span>;

  return (
    <>
      {none && !hasHistory ? (
        <div style={{ display: 'grid', placeItems: 'center', minHeight: '70vh', padding: 24, textAlign: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, maxWidth: 420 }}>
            <Smartphone size={44} color="#059669" />
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Nenhum número de WhatsApp vinculado</div>
            <div style={{ fontSize: '0.86rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>Conecte o WhatsApp da empresa para receber e responder os clientes por aqui.</div>
            {action}
          </div>
        </div>
      ) : (
        <>
          {hasHistory && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap', padding: '8px 12px', borderBottom: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Nenhum número de WhatsApp conectado.</span>
              {action}
            </div>
          )}
          {children}
        </>
      )}

      {form && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 99990, background: 'rgba(0,0,0,0.7)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <form onSubmit={e => void submit(e)} style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 14, padding: 22, borderRadius: 18, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ flex: 1, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Conectar WhatsApp</span>
              <button type="button" aria-label="Fechar" onClick={() => setForm(null)} style={{ background: 'none', border: 0, cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
            </div>
            <label style={label}>Nome deste número
              <input style={field} autoFocus value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </label>
            {scopedVenues.length > 1 && (
              <label style={label}>Negócio
                <Select value={form.venueId} onChange={e => setForm({ ...form, venueId: e.target.value, funnelId: funnelsOf(e.target.value)[0]?.id || '' })}>
                  {scopedVenues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </Select>
              </label>
            )}
            {funnelsOf(form.venueId).length > 1 && (
              <label style={label}>Onde entram os novos contatos
                <Select value={form.funnelId} onChange={e => setForm({ ...form, funnelId: e.target.value })}>
                  {funnelsOf(form.venueId).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              </label>
            )}
            <button type="submit" style={primary} disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : <QrCode size={16} />} Gerar QR Code</button>
          </form>
        </div>
      )}

      <AdminWhatsAppConnectModal
        isOpen={Boolean(sourceId)} firstConnection source={sources.find(s => s.id === sourceId) || null}
        onClose={() => setSourceId('')}
        onOpenSources={() => { setSourceId(''); window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'sources' } })); }}
      />
    </>
  );
};
