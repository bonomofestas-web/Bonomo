import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { contactService } from '../../services/contactService';
import { canAccessFinance, canViewContractDocument } from '../../utils/accessPermissions';
import { SupplierPanel } from './contacts/SupplierPanel';
import type { Contact } from '../../types/admin';

interface Props {
  /** Id do card aberto (cliente do contrato ou lead solto) */
  cardId: string;
  contactId?: string | null;
  phone?: string | null;
  venueId?: string | null;
  readOnly?: boolean;
}

const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 10, padding: 10, background: 'var(--adm-bg-card)', display: 'flex', flexDirection: 'column', gap: 8 };
const head: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' };
const small: React.CSSProperties = { fontSize: '0.7rem', color: 'var(--adm-text-muted)' };
const addBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px dashed var(--adm-border)', background: 'transparent', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)' };

/** O que a ficha mostra para um fornecedor: ficha e orçamentos. */
export const EventRolesPanel: React.FC<Props> = ({ contactId, phone }) => {
  const { currentUser } = useAdminState();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [contact, setContact] = useState<Contact | null>(null);
  const [quotesOpen, setQuotesOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    setContact(null); setQuotesOpen(false);
    if (!masterId) return;
    (async () => {
      const found = contactId
        ? await contactService.getContactById(contactId, masterId)
        : phone ? [...(await contactService.findByPhones(masterId, [phone])).values()][0] || null : null;
      if (!alive) return;
      setContact(found);
    })().catch(() => {});
    return () => { alive = false; };
  }, [contactId, phone, masterId]);

  if (!contact?.isSupplier) return null;

  return (
    <>
      {contact?.isSupplier && (
        <div style={box}>
          <div style={head}><Briefcase size={12} color="#B45309" /> Fornecedor</div>
          {contact.supplierProfile?.segment && <div style={small}>{contact.supplierProfile.segment}</div>}
          <button type="button" style={addBtn} onClick={() => setQuotesOpen(true)}>Orçamentos e ficha do fornecedor</button>
        </div>
      )}

      {quotesOpen && contact && createPortal(
        <div style={{ position: 'fixed', inset: 0, zIndex: 2500, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={e => { if (e.target === e.currentTarget) setQuotesOpen(false); }}>
          <div style={{ width: '100%', maxWidth: 760, maxHeight: '90vh', overflowY: 'auto', background: 'var(--adm-bg-card)', borderRadius: 14, padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <strong style={{ color: 'var(--adm-text-title)' }}>{contact.name}</strong>
              <button type="button" title="Fechar" onClick={() => setQuotesOpen(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
            </div>
            <SupplierPanel
              contact={contact}
              masterId={masterId}
              canDecide={canAccessFinance(currentUser) || canViewContractDocument(currentUser)}
              userName={currentUser?.name}
              onProfileSaved={profile => setContact(c => (c ? { ...c, supplierProfile: profile } : c))}
            />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};
