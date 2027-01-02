import { isPromotedPartner } from '../../utils/senderResolver';
import React, { useEffect, useState } from 'react';
import { Contact as ContactIcon, Target } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { contactService } from '../../services/contactService';
import { PARTNER_FUNNEL } from '../../utils/senderResolver';

export interface PartnerRoles { supplier: boolean; collaborator: boolean }
interface SheetPerson { name?: string; phone?: string; venueId?: string; funnelId?: string; tags?: string[]; group?: string; contactId?: string; customFieldValues?: Record<string, any> }

/** O que a pessoa já é (fornecedor/colaborador): pelas etiquetas do card e, com o menu aberto, pelo cadastro. */
export function usePartnerRoles(person: SheetPerson | null | undefined, open: boolean): PartnerRoles {
  const { currentUser } = useAdminState();
  const [fromContact, setFromContact] = useState<PartnerRoles>({ supplier: false, collaborator: false });
  useEffect(() => {
    setFromContact({ supplier: false, collaborator: false });
    const masterId = currentUser?.masterId || currentUser?.id;
    if (!open || !person?.phone || !masterId) return;
    let alive = true;
    void contactService.findExisting(masterId, { phones: [person.phone] }).then(c => {
      if (alive && c) setFromContact({ supplier: Boolean(c.isSupplier), collaborator: Boolean(c.isCollaborator) });
    });
    return () => { alive = false; };
  }, [open, person?.phone]); // eslint-disable-line react-hooks/exhaustive-deps
  const marks = [person?.group, ...(person?.tags || [])].map(t => String(t || '').toLowerCase());
  return {
    supplier: fromContact.supplier || marks.includes('fornecedor'),
    collaborator: fromContact.collaborator || marks.includes('colaborador'),
  };
}

const item: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: 'none', background: 'transparent',
  color: 'var(--adm-text-title, #FFFFFF)', cursor: 'pointer', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600,
};

/** Itens dos 3 pontinhos presentes em qualquer ficha. Quem abre as telas é o AdminPortal (eventos). */
export const ContactSheetActions: React.FC<{ lead: SheetPerson; partnerRoles?: PartnerRoles; canPartners?: boolean; onPick: () => void }> = ({ lead, partnerRoles, canPartners, onPick }) => {
  const { funnels } = useAdminState();
  const isPartnerCard = funnels.find(f => f.id === lead.funnelId)?.name === PARTNER_FUNNEL;
  const isPartner = isPartnerCard || Boolean(partnerRoles?.supplier || partnerRoles?.collaborator);
  const send = (event: string) => {
    onPick();
    window.dispatchEvent(new CustomEvent(event, { detail: { contactId: lead.contactId, name: lead.name, phone: lead.phone, venueId: lead.venueId } }));
  };
  return (
    <>
      <button type="button" style={item} onClick={() => send('f5:open-contact-sheet')}>
        <ContactIcon size={14} /> Ver ficha do contato
      </button>
      {canPartners && isPartner && !isPromotedPartner(lead) && (
        <button type="button" style={item} onClick={() => send('f5:promote-to-lead')}>
          <Target size={14} color="#3B82F6" /> Transformar em lead
        </button>
      )}
    </>
  );
};
