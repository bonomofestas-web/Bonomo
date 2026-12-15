import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, CalendarDays, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { contactService } from '../../services/contactService';
import { contractService } from '../../services/contractService';
import { eventStaffService, type EventStaff, type Party } from '../../services/eventStaffService';
import { canAccessFinance, canViewContractDocument } from '../../utils/accessPermissions';
import { formatDateBR } from '../ui/CalendarGrid';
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
const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '0.76rem' };
const addBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px dashed var(--adm-border)', background: 'transparent', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)' };

const Row: React.FC<{ title: string; detail?: string; onRemove?: () => void }> = ({ title, detail, onRemove }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
      {detail && <div style={small}>{detail}</div>}
    </div>
    {onRemove && (
      <button type="button" title="Tirar da escala" onClick={onRemove} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', padding: 4 }}><Trash2 size={13} /></button>
    )}
  </div>
);

/** O que a ficha mostra conforme o papel: equipe da festa (contrato), escala (colaborador) e orçamentos (fornecedor). */
export const EventRolesPanel: React.FC<Props> = ({ cardId, contactId, phone, venueId, readOnly }) => {
  const { currentUser } = useAdminState();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [contact, setContact] = useState<Contact | null>(null);
  const [contractId, setContractId] = useState('');
  const [agenda, setAgenda] = useState<EventStaff[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState('');
  const [role, setRole] = useState('');
  const [quotesOpen, setQuotesOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    setContact(null); setContractId(''); setAgenda([]); setPartyId(''); setRole(''); setQuotesOpen(false);
    if (!masterId) return;
    (async () => {
      const found = contactId
        ? await contactService.getContactById(contactId, masterId)
        : phone ? [...(await contactService.findByPhones(masterId, [phone])).values()][0] || null : null;
      const contract = await contractService.getContractByClientId(cardId, masterId);
      if (!alive) return;
      setContact(found);
      setContractId(contract?.id || '');
    })().catch(() => {});
    return () => { alive = false; };
  }, [cardId, contactId, phone, masterId]);

  const venue = venueId || '';
  const loadAgenda = useCallback(async () => {
    if (contact?.isCollaborator) setAgenda(await eventStaffService.listByPerson(masterId, { contactId: contact.id, collaboratorId: contact.collaboratorId || undefined }));
  }, [masterId, contact]);

  useEffect(() => { if (contact?.isCollaborator) { void loadAgenda(); void eventStaffService.upcomingParties(masterId, venue).then(setParties); } }, [contact, loadAgenda, masterId, venue]);

  const addResult = async (result: 'ok' | 'repeated' | 'error', reload: () => Promise<void>) => {
    if (result === 'repeated') toast.warning('Essa pessoa já está na escala desta festa.');
    else if (result === 'error') toast.error('Não foi possível colocar na escala.');
    else { setPartyId(''); setRole(''); await reload(); }
  };

  const addPartyToPerson = async () => {
    if (!contact || !partyId) { toast.warning('Escolha a festa.'); return; }
    const collaboratorId = contact.collaboratorId || undefined;
    await addResult(await eventStaffService.add({ masterId, venueId: venue, contractId: partyId, contactId: collaboratorId ? undefined : contact.id, collaboratorId, personName: contact.name, role, createdByName: currentUser?.name }), loadAgenda);
  };
  const remove = async (row: EventStaff, reload: () => Promise<void>) => {
    if (await eventStaffService.remove(masterId, row.id)) await reload(); else toast.error('Não foi possível tirar da escala.');
  };
  const partyLabel = (title: string, date?: string) => (date ? `${formatDateBR(date)} - ${title}` : title);

  if (!contractId && !contact?.isSupplier && !contact?.isCollaborator) return null;

  return (
    <>
      {contact?.isCollaborator && (
        <div style={box}>
          <div style={head}><CalendarDays size={12} color="#0EA5E9" /> Escala de {contact.name.split(' ')[0]}</div>
          {agenda.map(a => <Row key={a.id} title={partyLabel(a.partyTitle, a.partyDate)} detail={a.role} onRemove={readOnly ? undefined : () => void remove(a, loadAgenda)} />)}
          {!agenda.length && <div style={small}>Nenhuma festa na escala.</div>}
          {!readOnly && (
            <>
              <Select className="adm-input" style={field} value={partyId} onChange={e => setPartyId(e.target.value)} placeholder="Escolher festa">
                {parties.map(p => <option key={p.id} value={p.id}>{partyLabel(p.title, p.date)}</option>)}
              </Select>
              <input className="adm-input" style={field} value={role} onChange={e => setRole(e.target.value)} placeholder="Função na festa" />
              <button type="button" style={addBtn} onClick={() => void addPartyToPerson()}><Plus size={13} /> Escalar nesta festa</button>
            </>
          )}
        </div>
      )}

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
