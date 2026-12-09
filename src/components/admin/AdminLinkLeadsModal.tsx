import React, { useEffect, useState } from 'react';
import { ArrowRight, Link2, Loader2, X } from 'lucide-react';
import type { Lead } from '../../types/admin';
import { useAdminState } from '../../context/AdminStateContext';

interface AdminLinkLeadsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Os dois leads selecionados no funil */
  leads: [Lead, Lead] | null;
  onLinked?: () => void;
}

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18 };

/** Vincular dois leads do mesmo funil: o principal continua no funil; o dependente vira um contato dele (conversa propria dentro do mesmo lead). */
export const AdminLinkLeadsModal: React.FC<AdminLinkLeadsModalProps> = ({ isOpen, onClose, leads, onLinked }) => {
  const { linkLeads } = useAdminState();
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !leads) return;
    setError(''); setBusy(false);
    // sugestao: o mais antigo fica como principal
    const [a, b] = leads;
    setParentId(new Date(a.createdAt || 0).getTime() <= new Date(b.createdAt || 0).getTime() ? a.id : b.id);
  }, [isOpen, leads]);

  if (!isOpen || !leads) return null;
  const parent = leads.find(l => l.id === parentId) || leads[0];
  const child = leads.find(l => l.id !== parent.id) || leads[1];
  const sameFunnel = Boolean(parent.funnelId && parent.funnelId === child.funnelId);

  const confirm = async () => {
    setBusy(true); setError('');
    const err = await linkLeads(parent.id, child.id);
    if (err) { setError(err); setBusy(false); return; }
    onLinked?.();
    onClose();
  };

  const pick = (l: Lead, role: 'Principal' | 'Dependente') => (
    <button
      key={l.id} type="button" onClick={() => setParentId(l.id)}
      style={{ ...card, padding: '14px 16px', textAlign: 'left', cursor: 'pointer', flex: 1, minWidth: 0, fontFamily: 'inherit',
        borderColor: role === 'Principal' ? 'var(--adm-accent)' : 'var(--adm-border)',
        background: role === 'Principal' ? 'color-mix(in srgb, var(--adm-accent) 9%, var(--adm-bg-card))' : 'var(--adm-bg-card)' }}
    >
      <div style={{ fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: role === 'Principal' ? 'var(--adm-accent)' : 'var(--adm-text-muted)' }}>{role}</div>
      <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</div>
      <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{l.phone || 'Sem telefone'}</div>
    </button>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(8,12,24,0.6)', backdropFilter: 'blur(3px)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }} onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" style={{ ...card, width: 'min(560px, 100%)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', boxShadow: '0 24px 70px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '18px 22px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}><Link2 size={18} /></div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--adm-text-title)' }}>Vincular leads</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Os dois passam a ser um card so.</div>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} disabled={busy} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>
        <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Toque no lead que deve ser o principal (o que continua no funil).</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {pick(parent, 'Principal')}
            <ArrowRight size={18} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />
            {pick(child, 'Dependente')}
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.82rem', lineHeight: 1.7, color: 'var(--adm-text-body)' }}>
            <li>O dependente sai do funil e vira um contato do principal, com a conversa dele em uma aba propria dentro do mesmo lead.</li>
            <li>As mensagens, tarefas e agendamentos do dependente passam para o principal.</li>
            <li>Mensagens novas do numero do dependente caem no lead principal.</li>
            <li>Da para desvincular depois (no contato vinculado, na ficha do lead): o lead volta ao funil com as mensagens dele.</li>
          </ul>
          {!sameFunnel && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.82rem' }}>Os dois leads precisam estar no mesmo funil.</div>}
          {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.82rem' }}>{error}</div>}
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', padding: '14px 22px', borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" onClick={onClose} disabled={busy} style={{ padding: '10px 16px', borderRadius: 11, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Cancelar</button>
          <button type="button" onClick={() => void confirm()} disabled={busy || !sameFunnel}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px', borderRadius: 11, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: busy || !sameFunnel ? 0.55 : 1, fontFamily: 'inherit' }}>
            {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />} Vincular
          </button>
        </div>
      </div>
    </div>
  );
};
