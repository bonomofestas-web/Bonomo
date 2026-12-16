import React, { useMemo, useState } from 'react';
import { Check, Forward, Loader2, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { useColdLeadSearch } from '../../../hooks/useColdLeadSearch';
import { isCollaboratorAssignedToLead, isManagerLike } from '../../../utils/funnelResponsibility';
import { sendToLead, type LeadSendKind } from '../../../utils/leadMessaging';
import { formatPhone } from '../../../utils/phoneFormatter';
import type { LeadActivity } from '../../../types/admin';

const MEDIA_LABELS = new Set(['Foto', 'Vídeo', 'Mensagem de voz', 'Figurinha', 'Documento', 'Arquivo de mídia', 'Áudio']);

/** Texto real da mensagem (sem os rótulos automáticos de mídia) */
export const realTextOf = (act: LeadActivity): string => {
  const t = String(act.metadata?.caption || act.text || '').trim();
  return act.mediaUrl && MEDIA_LABELS.has(t) ? '' : t;
};

const kindOf = (act: LeadActivity): LeadSendKind => {
  if (!act.mediaUrl) return 'text';
  switch (act.mediaType) {
    case 'image': case 'sticker': return 'image';
    case 'video': return 'video';
    case 'audio': return 'audio';
    case 'document': return 'document';
    default: return 'document';
  }
};

interface Props {
  act: LeadActivity;
  fromLeadId: string;
  onClose: () => void;
}

/** Encaminha uma mensagem de WhatsApp (texto ou mídia) para outros leads/clientes, marcada como encaminhada */
export const WaForwardModal: React.FC<Props> = ({ act, fromLeadId, onClose }) => {
  const { leads, funnels, sources, venueShareMembership, currentUser, viewingAsCollaborator, updateLeadData, updateLeadActivity } = useAdminState();
  const effectiveUser = viewingAsCollaborator || currentUser;
  const isManager = Boolean(effectiveUser && isManagerLike(effectiveUser));
  const [query, setQuery] = useState('');
  useColdLeadSearch(query);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return (leads || [])
      .filter(l => l.id !== fromLeadId && l.phone && !l.isRemovedFromFunnel)
      .filter(l => isManager || isCollaboratorAssignedToLead(l, effectiveUser))
      .filter(l => !q || (l.name || '').toLowerCase().includes(q) || (qDigits.length >= 3 && (l.phone || '').includes(qDigits)) || (l.code || '').toLowerCase().includes(q))
      .sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')))
      .slice(0, 40);
  }, [leads, query, fromLeadId, isManager, effectiveUser]);

  const toggle = (id: string) => setSelected(prev => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const submit = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    const ctx = { sources, funnels, venueShareMembership, currentUser, updateLeadData, updateLeadActivity };
    let ok = 0;
    for (const id of selected) {
      const lead = (leads || []).find(l => l.id === id);
      if (!lead) continue;
      const sent = await sendToLead(ctx, lead, {
        kind: kindOf(act),
        text: realTextOf(act),
        mediaUrl: act.mediaUrl,
        fileName: act.metadata?.fileName,
        forward: true,
      });
      if (sent) ok++;
    }
    setBusy(false);
    if (ok > 0) toast.success(ok === 1 ? 'Mensagem encaminhada' : `Mensagem encaminhada para ${ok} conversas`);
    onClose();
  };

  const preview = realTextOf(act) || (act.mediaType === 'image' ? 'Foto' : act.mediaType === 'video' ? 'Vídeo' : act.mediaType === 'audio' ? 'Áudio' : act.mediaUrl ? 'Documento' : '');

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(460px, 100%)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 16, boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Forward size={17} color="#10B981" />
          <div style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)' }}>Encaminhar mensagem</div>
          <button type="button" onClick={onClose} title="Fechar" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>
        <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', background: 'var(--adm-bg-input)', borderLeft: '3px solid #10B981', borderRadius: 8, padding: '6px 10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preview}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <Search size={14} color="var(--adm-text-muted)" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar lead ou cliente por nome, telefone ou código" style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.82rem', padding: '8px 0' }} />
        </div>
        <div style={{ flex: 1, minHeight: 120, maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {candidates.length === 0 && <div style={{ padding: 20, textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Nenhum contato encontrado.</div>}
          {candidates.map(l => {
            const on = selected.has(l.id);
            const fname = l.funnelId ? funnels.find(f => f.id === l.funnelId)?.name : '';
            return (
              <button key={l.id} type="button" onClick={() => toggle(l.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 8px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', border: `1px solid ${on ? '#10B981' : 'transparent'}`, background: on ? 'rgba(16,185,129,0.1)' : 'transparent' }}>
                {l.avatarUrl
                  ? <img src={l.avatarUrl} alt={l.name} style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover' }} />
                  : <span style={{ width: 34, height: 34, borderRadius: '50%', background: 'rgba(16,185,129,0.15)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.72rem' }}>{(l.name || 'L').trim().slice(0, 2).toUpperCase()}</span>}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 700, fontSize: '0.82rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name || l.code}</span>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatPhone(l.phone || '')}{fname ? ` · ${fname}` : ''}</span>
                </span>
                <span style={{ width: 18, height: 18, borderRadius: 6, border: `1.5px solid ${on ? '#10B981' : 'var(--adm-border)'}`, background: on ? '#10B981' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {on && <Check size={12} color="#FFF" />}
                </span>
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}>Cancelar</button>
          <button type="button" disabled={selected.size === 0 || busy} onClick={() => void submit()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: 'none', background: '#10B981', color: '#FFF', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', opacity: selected.size === 0 || busy ? 0.5 : 1 }}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Forward size={14} />} Encaminhar{selected.size > 0 ? ` (${selected.size})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
};
