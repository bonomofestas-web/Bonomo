import React, { useState } from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import type { Lead, LeadActivity } from '../../../types/admin';
import { realTextOf } from './WaForwardModal';

interface Props {
  act: LeadActivity;
  lead: Lead;
  onClose: () => void;
}

/** "Salvar no histórico": leva a mensagem para o histórico do lead/cliente com um comentário */
export const WaSaveHistoryModal: React.FC<Props> = ({ act, lead, onClose }) => {
  const { addLeadNote, addClientNote } = useAdminState();
  const [comment, setComment] = useState('');
  const incoming = act.metadata?.fromMe === false || /recebid|compartilhad/i.test(act.title || '');
  const who = incoming ? (lead.name || 'Cliente') : (act.authorName || 'Equipe');
  const when = new Date(act.timestamp).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const content = realTextOf(act) || (act.mediaUrl ? `[${act.mediaType === 'image' ? 'Foto' : act.mediaType === 'video' ? 'Vídeo' : act.mediaType === 'audio' ? 'Áudio' : 'Documento'}] ${act.mediaUrl}` : '');

  const save = () => {
    const note = [
      `Mensagem salva do WhatsApp (${who}, ${when}):`,
      `"${content}"`,
      comment.trim() ? `\nComentário: ${comment.trim()}` : '',
    ].filter(Boolean).join('\n');
    if (lead.isClient) addClientNote(lead.id, note); else addLeadNote(lead.id, note);
    toast.success('Mensagem salva no histórico');
    onClose();
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(440px, 100%)', display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 16, boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BookmarkPlus size={17} color="var(--adm-accent)" />
          <div style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)' }}>Salvar no histórico</div>
          <button type="button" onClick={onClose} title="Fechar" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'flex' }}><X size={18} /></button>
        </div>
        <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)', background: 'var(--adm-bg-input)', borderLeft: '3px solid var(--adm-accent)', borderRadius: 8, padding: '8px 10px', maxHeight: 140, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginBottom: 3 }}>{who} · {when}</div>
          {content || 'Mensagem sem texto'}
        </div>
        <textarea
          value={comment}
          autoFocus
          onChange={e => setComment(e.target.value.slice(0, 1000))}
          placeholder="Comentário (opcional): por que essa informação é importante?"
          rows={3}
          style={{ resize: 'vertical', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', outline: 'none' }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}>Cancelar</button>
          <button type="button" onClick={save} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#FFF', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>
            <BookmarkPlus size={14} /> Salvar
          </button>
        </div>
      </div>
    </div>
  );
};
