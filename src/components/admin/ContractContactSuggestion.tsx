import React, { useMemo, useState } from 'react';
import { Link2, X, FileText, Check } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { useContractClientIds } from '../../hooks/useContractClientIds';
import { findContractContactPairs, clientPhones, type ContractContactPair } from '../../utils/contractContactLink';
import { isPhoneMatch } from '../../services/leadService';
import { formatPhone } from '../../utils/phoneFormatter';
import { generateUuid } from '../../utils/uuid';
import { Checkbox } from '../ui/Checkbox';
import type { Client, Lead, LeadContact } from '../../types/admin';

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');

const sectionTitle: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' };

/** Aviso e janela para vincular ao contrato as fichas soltas com o mesmo número (pós-venda). */
export const ContractContactSuggestion: React.FC<{ lead: Lead }> = ({ lead }) => {
  const { leads, clients, funnels, currentUser, updateClient, updateLeadData, prefetchLeadConversations } = useAdminState();
  const contractClientIds = useContractClientIds(currentUser?.masterId || currentUser?.id || '');
  const [isOpen, setIsOpen] = useState(false);
  const [unchecked, setUnchecked] = useState<Set<string>>(() => new Set());
  const pairs = useMemo(
    () => findContractContactPairs(lead, leads, clients, funnels, contractClientIds),
    [lead, leads, clients, funnels, contractClientIds],
  );

  if (pairs.length === 0) return null;

  const groups = new Map<string, ContractContactPair[]>();
  pairs.forEach(p => groups.set(p.contract.id, [...(groups.get(p.contract.id) || []), p]));
  const looseCount = new Set(pairs.map(p => p.loose.id)).size;
  const phone = formatPhone(pairs[0].loose.phone);

  const sourceOf = (p: ContractContactPair): Lead | Client | undefined =>
    p.loose.kind === 'lead' ? leads.find(l => l.id === p.loose.id) : clients.find(c => c.id === p.loose.id);

  /** Onde a ficha está, desde quando e a última mensagem: o que ajuda a reconhecer quem é. */
  const describe = (p: ContractContactPair) => {
    const source = sourceOf(p) as (Lead & Client) | undefined;
    const funnel = funnels.find(f => f.id === source?.funnelId)?.name || 'Pós-venda';
    const lastAct = [...(source?.activities || [])].reverse().find(a => (a as { type?: string }).type === 'contact');
    const lastText = source?.lastMessageText || (lastAct as { text?: string } | undefined)?.text || '';
    const lastAt = source?.lastMessageAt || (lastAct as { timestamp?: string } | undefined)?.timestamp;
    return {
      where: `Está no funil ${funnel}${source?.createdAt ? `, criada em ${day(source.createdAt)}` : ''}`,
      last: lastText ? `Última mensagem${lastAt ? ` (${day(lastAt)})` : ''}: ${lastText.replace(/^\[media:[^\]]*\]\s*/i, 'Arquivo ')}` : 'Sem mensagem recente',
    };
  };

  const open = () => {
    setUnchecked(new Set());
    setIsOpen(true);
    void prefetchLeadConversations(pairs.filter(p => p.loose.kind === 'lead').map(p => p.loose.id), 20);
  };

  const link = (selected: ContractContactPair[]) => {
    const { contract } = selected[0];
    // Os números que o contrato ainda não tem entram na ficha dele
    const known = clientPhones(contract);
    const extra: LeadContact[] = [];
    selected.forEach(pair => {
      const source = sourceOf(pair);
      [{ name: pair.loose.name, phone: pair.loose.phone }, ...((source?.contacts || []) as LeadContact[])].forEach(person => {
        if (!person.phone || known.some(p => isPhoneMatch(p, person.phone))) return;
        known.push(person.phone);
        extra.push({ id: generateUuid(), name: person.name || pair.loose.name, phone: person.phone, role: 'outro', roleCustomName: 'Outro contato', linkedLeadId: pair.loose.kind === 'lead' ? pair.loose.id : undefined });
      });
    });
    if (extra.length > 0) {
      const current: LeadContact[] = contract.contacts?.length
        ? (contract.contacts as unknown as LeadContact[])
        : [{ id: `payer_${contract.id}`, name: contract.payerName || contract.name, phone: contract.payerPhone || '', role: 'outro', isPrimaryDecisionMaker: true }];
      updateClient(contract.id, { contacts: [...current, ...extra] as never });
    }
    selected.forEach(pair => {
      if (pair.loose.kind === 'lead') {
        const full = leads.find(l => l.id === pair.loose.id);
        updateLeadData(pair.loose.id, { customFieldValues: { ...(full?.customFieldValues || {}), linkedClientId: contract.id } });
      } else {
        updateClient(pair.loose.id, { stage: 'archived' as never });
      }
    });
    void prefetchLeadConversations(selected.filter(p => p.loose.kind === 'lead').map(p => p.loose.id), 30);
    setIsOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); open(); }}
        title="Há fichas sem contrato com o mesmo telefone deste contrato"
        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800, background: 'var(--adm-accent-bg)', border: '1px solid var(--adm-accent)', color: 'var(--adm-accent)', cursor: 'pointer' }}
      >
        <Link2 size={11} strokeWidth={2.5} />
        <span>Vincular ao contrato ({looseCount})</span>
      </button>

      {isOpen && (
        <div
          onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) setIsOpen(false); }}
          style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div style={{ width: '100%', maxWidth: '540px', maxHeight: '90vh', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '14px', display: 'flex', flexDirection: 'column', textAlign: 'left', whiteSpace: 'normal', overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', padding: '18px 18px 12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  Este telefone já tem contrato
                </h2>
                <p style={{ margin: '5px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>
                  O número <strong style={{ color: 'var(--adm-text-title)' }}>{phone}</strong> é de um contrato, mas também tem{' '}
                  {looseCount === 1 ? 'uma ficha antiga separada' : `${looseCount} fichas antigas separadas`}. Vincule para ver tudo dentro do contrato.
                </p>
              </div>
              <button type="button" onClick={() => setIsOpen(false)} aria-label="Fechar" style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: '4px', display: 'flex' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ overflowY: 'auto', padding: '0 18px 18px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {[...groups.values()].map(group => {
                const { contract } = group[0];
                const selected = group.filter(p => !unchecked.has(p.loose.id));
                return (
                  <div key={contract.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={sectionTitle}>Contrato (é aqui que tudo vai ficar)</span>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '12px', borderRadius: '10px', background: 'var(--adm-accent-bg)', border: '1.5px solid var(--adm-accent)' }}>
                      <FileText size={18} color="var(--adm-accent)" style={{ flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{contract.contractTitle || contract.payerName || contract.name}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
                          {[contract.code, contract.partyDate || contract.eventDate ? `festa em ${day(`${(contract.partyDate || contract.eventDate).slice(0, 10)}T12:00:00`)}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </div>

                    <span style={{ ...sectionTitle, marginTop: '6px' }}>Fichas separadas (marque as que são desta pessoa)</span>
                    {group.map(pair => {
                      const info = describe(pair);
                      const checked = !unchecked.has(pair.loose.id);
                      const toggle = () => setUnchecked(prev => { const next = new Set(prev); if (!next.delete(pair.loose.id)) next.add(pair.loose.id); return next; });
                      return (
                        <div key={pair.loose.id} onClick={toggle} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px 12px', borderRadius: '10px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', cursor: 'pointer', opacity: checked ? 1 : 0.55 }}>
                          <span onClick={(e) => e.stopPropagation()} style={{ display: 'flex', marginTop: '2px' }}>
                            <Checkbox checked={checked} onChange={toggle} aria-label={`Vincular ${pair.loose.name}`} />
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{pair.loose.name}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-title)' }}>{info.where}</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{info.last}</div>
                          </div>
                        </div>
                      );
                    })}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '6px', fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>
                      <span style={sectionTitle}>O que acontece ao vincular</span>
                      {[
                        'As conversas das fichas marcadas aparecem dentro do contrato.',
                        'Essas fichas deixam de aparecer separadas nas listas. Nada é apagado.',
                        'Mensagens novas desse número também aparecem no contrato.',
                      ].map(text => (
                        <div key={text} style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
                          <Check size={13} color="#10B981" style={{ flexShrink: 0, marginTop: '2px' }} />
                          <span>{text}</span>
                        </div>
                      ))}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                      <button type="button" onClick={() => setIsOpen(false)} style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                        Agora não
                      </button>
                      <button
                        type="button"
                        disabled={selected.length === 0}
                        onClick={() => link(selected)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 16px', borderRadius: '8px', border: 'none', background: 'var(--adm-accent)', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 800, cursor: selected.length ? 'pointer' : 'not-allowed', opacity: selected.length ? 1 : 0.5 }}
                      >
                        <Link2 size={13} /> {selected.length === 1 ? 'Vincular 1 ficha' : `Vincular ${selected.length} fichas`} ao contrato
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
