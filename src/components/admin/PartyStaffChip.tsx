import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Users } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { contactService } from '../../services/contactService';
import { contractService } from '../../services/contractService';
import { eventStaffService, type EventStaff } from '../../services/eventStaffService';
import { formatDateBR } from '../ui/CalendarGrid';

interface Props {
  /** Id do cliente (card do pós-venda) aberto na conversa */
  cardId: string;
  masterId: string;
  /** Abre a conversa do parceiro (lead do funil Colaboradores e Fornecedores) na caixa de entrada */
  onOpenConversation?: (leadId: string, funnelId?: string) => void;
}

/** Escala da festa na faixa da conversa do pós-venda: quem trabalha na festa deste contrato. Só leitura; a edição continua na ficha. */
export const PartyStaffChip: React.FC<Props> = ({ cardId, masterId, onOpenConversation }) => {
  const { leads = [], funnels = [] } = useAdminState();
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [team, setTeam] = useState<EventStaff[] | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setTeam(null); setOpen(false);
    if (!cardId || !masterId) return;
    (async () => {
      const contract = await contractService.getContractByClientId(cardId, masterId);
      const rows = contract?.id ? await eventStaffService.listByContract(masterId, contract.id) : [];
      if (alive) setTeam(rows);
    })().catch(() => { if (alive) setTeam([]); });
    return () => { alive = false; };
  }, [cardId, masterId]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  // Telefone de cada escalado (contato da base): para achar a conversa dele no funil de parceiros
  useEffect(() => {
    if (!open || !team) return;
    let alive = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const t of team) {
        if (!t.contactId || phones[t.id]) continue;
        const c = await contactService.getContactById(t.contactId, masterId).catch(() => null);
        if (c?.primaryPhone) out[t.id] = c.primaryPhone;
      }
      if (alive && Object.keys(out).length) setPhones(p => ({ ...p, ...out }));
    })();
    return () => { alive = false; };
  }, [open, team, masterId]); // eslint-disable-line react-hooks/exhaustive-deps

  const partnerFunnelIds = new Set(funnels.filter(f => f.name === 'Colaboradores e Fornecedores').map(f => f.id));
  const conversationOf = (t: EventStaff) => {
    const d = (phones[t.id] || '').replace(/\D/g, '').slice(-8);
    if (d.length < 8) return undefined;
    return leads.find(l => l.funnelId && partnerFunnelIds.has(l.funnelId) && String(l.phone || '').replace(/\D/g, '').slice(-8) === d);
  };

  if (team === null) return null;
  const date = team.find(t => t.partyDate)?.partyDate;

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title="Escala da festa"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--adm-bg-card)', padding: '4px 10px', borderRadius: 8, border: open ? '1px solid #06B6D4' : '1px solid var(--adm-border)', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}
      >
        <Users size={13} color="#06B6D4" />
        Escala da festa ({team.length})
      </button>
      {open && (
        <div style={{ position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 40, minWidth: 260, maxWidth: 340, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 10, padding: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.14)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>
            Equipe da festa{date ? ` - ${formatDateBR(date)}` : ''}
          </div>
          {team.length === 0 && <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Ninguém escalado ainda. Escale pela ficha do cliente.</div>}
          {team.map(t => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{t.personName}</div>
                {t.role && <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{t.role}</div>}
              </div>
              {onOpenConversation && conversationOf(t) && (
                <button type="button" title={`Conversar com ${t.personName}`} onClick={() => { const l = conversationOf(t)!; setOpen(false); onOpenConversation(l.id, l.funnelId); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 800, color: '#0284C7' }}>
                  <MessageSquare size={12} /> Mensagem
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
