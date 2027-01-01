import { markFirstStep } from '../../utils/firstSteps';
import { Select } from '../ui';
import { canViewContractDocument, collaboratorsOfVenues, canAccessPartners } from '../../utils/accessPermissions';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search, X, Users, Briefcase, FileText,
  ChevronRight, Building2, ExternalLink, Tag, UserCheck, SlidersHorizontal, ShieldCheck
} from 'lucide-react';

// ── Chip inline do input ────────────────────────────────────────────────────
interface FilterChipProps {
  label: string;
  onRemove: () => void;
  isLight: boolean;
  /** Engrenagem: abre as opcoes (unidade, atendente, tag) que a tag aplica na tela */
  onConfigure?: () => void;
}
const FilterChip: React.FC<FilterChipProps> = ({ label, onRemove, isLight, onConfigure }) => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      padding: '2px 7px 2px 8px',
      borderRadius: '5px',
      backgroundColor: isLight ? '#F1F5F9' : 'rgba(255,255,255,0.1)',
      border: `1px solid ${isLight ? '#CBD5E1' : 'rgba(255,255,255,0.18)'}`,
      color: isLight ? '#334155' : '#CBD5E1',
      fontSize: '0.72rem',
      fontWeight: 600,
      whiteSpace: 'nowrap',
      flexShrink: 0,
      lineHeight: 1,
    }}
  >
    {label}
    {onConfigure && (
      <button type="button" onClick={onConfigure} title="Configurar o filtro (negócio, atendente, tag)"
        style={{ display: 'flex', alignItems: 'center', background: 'none', border: 'none', padding: '1px', cursor: 'pointer', color: 'var(--brand, #14A9D7)', lineHeight: 0 }}>
        <SlidersHorizontal size={12} />
      </button>
    )}
    <button
      type="button"
      onClick={onRemove}
      title={`Remover filtro ${label}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        background: 'none',
        border: 'none',
        padding: '1px',
        cursor: 'pointer',
        color: isLight ? '#64748B' : '#94A3B8',
        lineHeight: 0,
      }}
    >
      <X size={12} />
    </button>
  </span>
);
import { useAdminState } from '../../context/AdminStateContext';
import { useColdLeadSearch } from '../../hooks/useColdLeadSearch';
import { contactService } from '../../services/contactService';
import { contractService } from '../../services/contractService';
import { formatPhone } from '../../utils/phoneFormatter';
import { setScreenSearch, clearScreenSearch } from '../../utils/screenSearch';
import type { Contact, Lead, Contract, ContractFunnelPlacement, AdminTabType } from '../../types/admin';

interface AdminGlobalSearchProps {
  activeTab: AdminTabType;
  activeFunnelId?: string | null;
  onNavigateTab: (tab: AdminTabType, funnelId?: string | null, params?: any) => void;
  onOpenLead: (leadId: string, funnelId?: string) => void;
  onOpenContact: (contactId: string) => void;
  onFilterFunnelLeads?: (query: string) => void;
}

export type SearchCategoryFilter = 'all' | 'contacts' | 'clients' | 'leads' | 'contracts';

export const AdminGlobalSearch: React.FC<AdminGlobalSearchProps> = ({
  activeTab,
  activeFunnelId,
  onNavigateTab,
  onOpenLead,
  onOpenContact,
  onFilterFunnelLeads,
}) => {
  const {
    currentUser,
    venues,
    funnels,
    leads,
    collaborators,
    theme,
    scopedVenueIdsFor,
    viewingAsCollaborator,
  } = useAdminState();

  const isLight = theme === 'light';
  // Master vê a rede toda; colaborador só as unidades dele + as compartilhadas pelo Master
  const me = viewingAsCollaborator || currentUser;
  const isNetworkViewer = !viewingAsCollaborator && Boolean(currentUser?.isDev || currentUser?.role === 'master');
  // Vendedor só encontra contrato aprovado em que está marcado
  const ownApprovedFor = canViewContractDocument(me) ? undefined : me?.id;
  const canPartners = canAccessPartners(me as any);
  const searchContactVenueIds = isNetworkViewer ? undefined : scopedVenueIdsFor('contacts');
  const searchSupplierVenueIds = isNetworkViewer ? undefined : scopedVenueIdsFor('suppliers');
  const searchContractVenueIds = isNetworkViewer ? undefined : scopedVenueIdsFor('contracts');

  const [searchQuery, setSearchQuery] = useState('');
  useColdLeadSearch(searchQuery);
  // A lista de leads só é filtrada depois que a pessoa para de digitar (filtrar a cada letra travava a tela)
  const [settledQuery, setSettledQuery] = useState('');
  useEffect(() => {
    if (!searchQuery.trim()) { setSettledQuery(''); return; }
    const timer = setTimeout(() => setSettledQuery(searchQuery), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  // Enter confirma o texto: ele vira uma tag (com engrenagem) que continua filtrando a tela
  const [committed, setCommitted] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<SearchCategoryFilter>('all');
  const [selectedVenueFilter, setSelectedVenueFilter] = useState<string>('all');
  const [selectedCollaboratorFilter, setSelectedCollaboratorFilter] = useState<string>('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('all');

  // Resultados assíncronos de contatos e contratos
  const [contactsResults, setContactsResults] = useState<Contact[]>([]);
  const [contractsResults, setContractsResults] = useState<Contract[]>([]);
  // Atendimentos de pos-venda (placements) dos contratos encontrados
  const [placementsResults, setPlacementsResults] = useState<ContractFunnelPlacement[]>([]);
  const [loadingAsync, setLoadingAsync] = useState(false);
  const [dbTotals, setDbTotals] = useState<{ contacts: number; contracts: number }>({ contacts: 0, contracts: 0 });

  const inputRef = useRef<HTMLInputElement>(null);
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    // Ao entrar/sair do WhatsApp a busca central recomeça vazia (ela filtra conversas ali)
    if (prevTabRef.current !== activeTab && (prevTabRef.current === 'whatsapp' || activeTab === 'whatsapp')) {
      setSearchQuery('');
      window.dispatchEvent(new CustomEvent('f5_whatsapp_filter_query', { detail: { query: '' } }));
    }
    prevTabRef.current = activeTab;
  }, [activeTab]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  const scopedMasterId = currentUser?.masterId || currentUser?.id || '00000000-0000-0000-0000-000000000001';

  // Extrai todas as tags únicas dos leads cadastrados para o filtro
  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    leads.forEach(l => {
      if (Array.isArray(l.tags)) {
        l.tags.forEach(t => {
          if (t && t.trim()) tagSet.add(t.trim());
        });
      }
    });
    return Array.from(tagSet).sort();
  }, [leads]);

  // Leads por contato e por telefone, montado uma vez: antes cada contato encontrado percorria a base inteira
  const leadIndex = useMemo(() => {
    const byContact = new Map<string, Lead[]>();
    const byPhone = new Map<string, Lead[]>();
    if (!isOpen) return { byContact, byPhone };
    const push = (map: Map<string, Lead[]>, key: string, l: Lead) => { const list = map.get(key); if (list) list.push(l); else map.set(key, [l]); };
    leads.forEach(l => {
      if (l.contactId) push(byContact, l.contactId, l);
      const digits = l.phone ? l.phone.replace(/\D/g, '') : '';
      if (digits) push(byPhone, digits, l);
    });
    return { byContact, byPhone };
  }, [leads, isOpen]);

  // Atalho de teclado global Ctrl+K ou Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        markFirstStep('search');
        setIsOpen(prev => {
          const next = !prev;
          if (next) setTimeout(() => inputRef.current?.focus(), 60);
          return next;
        });
      } else if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Ctrl+K é estritamente universal: não injeta filtro local em funis/WhatsApp/Contatos.
  // Cada módulo (Mensagens, Caixa de Entrada do Funil e Contatos) possui sua própria busca local restritiva.
  useEffect(() => {
    setScreenSearch({ query: '', venueId: 'all', collaboratorId: 'all', tag: 'all' });
  }, []);

  // Fechar o painel nao apaga o filtro: ele continua valendo na tela
  const handleClose = () => {
    setIsOpen(false);
  };

  // Busca assíncrona de Contatos e Contratos no Supabase quando digita
  useEffect(() => {
    if (!isOpen || !searchQuery.trim() || searchQuery.trim().length < 2) {
      setContactsResults([]);
      setContractsResults([]);
      setPlacementsResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLoadingAsync(true);
      try {
        const [cList, ctrList, cTotal, ctrTotal] = await Promise.all([
          contactService.getContacts({
            masterId: scopedMasterId,
            search: searchQuery.trim(),
            venueIds: searchContactVenueIds,
            supplierVenueIds: searchSupplierVenueIds,
            // colaboradores e fornecedores aparecem para quem tem pos-venda
            filter: canPartners ? 'any' : 'all',
            limit: 20,
          }),
          contractService.getContracts({
            masterId: scopedMasterId,
            search: searchQuery.trim(),
            venueIds: searchContractVenueIds,
            ownApprovedFor,
            limit: 20,
          }),
          // Totais REAIS no banco (a lista do painel mostra só as primeiras 20)
          contactService.countContacts({ masterId: scopedMasterId, search: searchQuery.trim(), filter: canPartners ? 'any' : 'all', venueIds: searchContactVenueIds, supplierVenueIds: searchSupplierVenueIds }),
          contractService.countContracts({ masterId: scopedMasterId, search: searchQuery.trim(), venueIds: searchContractVenueIds, ownApprovedFor }),
        ]);

        setContactsResults(cList);
        setContractsResults(ctrList);
        setDbTotals({ contacts: cTotal, contracts: ctrTotal });
        const approvedIds = ctrList.filter(c => c.approvalStatus === 'approved' || c.approvalStatus === 'completed').map(c => c.id);
        setPlacementsResults(await contractService.getPlacementsByContracts(approvedIds, scopedMasterId));
      } catch (err) {
        console.error('[Kommo Search] Erro na busca remota:', err);
      } finally {
        setLoadingAsync(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery, isOpen, scopedMasterId]);

  // Filtragem local de Leads do CRM em tempo real com suporte a Negócio, Colaborador e Tag
  const filteredLeads = useMemo(() => {
    // lista fechada não precisa ser calculada
    if (!isOpen || (!settledQuery.trim() && selectedTagFilter === 'all' && selectedCollaboratorFilter === 'all' && selectedVenueFilter === 'all')) {
      return [];
    }

    const q = settledQuery.toLowerCase().trim();
    const qDigits = q.replace(/\D/g, '');

    const partnerHomes = canPartners ? null : new Set(funnels.filter(f => f.name === 'Colaboradores e Fornecedores').map(f => f.id));
    return leads.filter(l => {
      if (partnerHomes && l.funnelId && partnerHomes.has(l.funnelId)) return false;
      // Filtro de Negócio
      if (selectedVenueFilter !== 'all' && l.venueId !== selectedVenueFilter) return false;

      // Filtro de Colaborador (SDR ou Closer atribuído)
      if (selectedCollaboratorFilter !== 'all') {
        const matchCollab =
          l.sdrId === selectedCollaboratorFilter ||
          l.closerId === selectedCollaboratorFilter ||
          l.createdBy === selectedCollaboratorFilter ||
          (l as any).assignedTo === selectedCollaboratorFilter;
        if (!matchCollab) return false;
      }

      // Filtro de Tag / Etiqueta
      if (selectedTagFilter !== 'all') {
        if (!Array.isArray(l.tags) || !l.tags.includes(selectedTagFilter)) return false;
      }

      // Se não digitou query textual mas selecionou filtro, lista os leads correspondentes
      if (!q) return true;

      const matchName = l.name?.toLowerCase().includes(q);
      const matchPhone = qDigits.length >= 3 && l.phone?.includes(qDigits);
      const matchCode = (l.commercialCode || l.code)?.toLowerCase().includes(q);
      const matchMsg = l.activities?.some(a => a.text?.toLowerCase().includes(q));
      const matchTag = l.tags?.some(t => t.toLowerCase().includes(q));

      return matchName || matchPhone || matchCode || matchMsg || matchTag;
    }).slice(0, 30);
  }, [leads, isOpen, settledQuery, selectedVenueFilter, selectedCollaboratorFilter, selectedTagFilter, canPartners, funnels]);

  // Separação estrita: Leads Comerciais vs Clientes no Pós-Venda
  const { filteredCommercialLeads, filteredPostSaleClients } = useMemo(() => {
    const commercial: typeof filteredLeads = [];
    const postSale: typeof filteredLeads = [];
    filteredLeads.forEach(l => {
      const funnel = funnels.find(f => f.id === l.funnelId);
      const isPostSale = Boolean(
        funnel?.isPostSale ||
        funnel?.category === 'Pós-Venda' ||
        l.isClient ||
        l.group === 'Pós-Venda' ||
        (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente'))
      );
      if (isPostSale) {
        postSale.push(l);
      } else {
        commercial.push(l);
      }
    });
    return { filteredCommercialLeads: commercial, filteredPostSaleClients: postSale };
  }, [filteredLeads, funnels]);

  // Contatos filtrados por unidade
  const displayContacts = useMemo(() => {
    return contactsResults.filter(c => {
      if (selectedVenueFilter === 'all') return true;
      return c.venueIds?.includes(selectedVenueFilter);
    });
  }, [contactsResults, selectedVenueFilter]);

  // Contratos filtrados por unidade e colaborador
  const displayContracts = useMemo(() => {
    return contractsResults.filter(ctr => {
      if (selectedVenueFilter !== 'all' && ctr.venueId !== selectedVenueFilter) return false;
      if (selectedCollaboratorFilter !== 'all') {
        const matchCollab =
          ctr.closerId === selectedCollaboratorFilter ||
          ctr.sdrId === selectedCollaboratorFilter;
        if (!matchCollab) return false;
      }
      return true;
    });
  }, [contractsResults, selectedVenueFilter, selectedCollaboratorFilter]);

  // Total de correspondências
  const totalMatches = displayContacts.length + filteredCommercialLeads.length + filteredPostSaleClients.length + displayContracts.length;
  // Sem filtro de unidade/colaborador/tag, os totais de contatos e contratos vêm do banco (não das 20 linhas exibidas)
  const noExtraFilters = selectedVenueFilter === 'all' && selectedCollaboratorFilter === 'all' && selectedTagFilter === 'all';
  const allLabelTotal = totalMatches
    + (noExtraFilters ? Math.max(0, dbTotals.contacts - displayContacts.length) + Math.max(0, dbTotals.contracts - displayContracts.length) : 0);

  // Nome do funil atual se estiver no CRM
  const currentActiveFunnel = useMemo(() => {
    if (activeTab === 'crm' && activeFunnelId) {
      return funnels.find(f => f.id === activeFunnelId);
    }
    return null;
  }, [activeTab, activeFunnelId, funnels]);

  // Helper para nome real da etapa do lead
  const getStageRealName = (lead: Lead) => {
    const funnel = funnels.find(f => f.id === lead.funnelId);
    if (funnel?.stages) {
      const st = funnel.stages.find(s => s.id === lead.stage);
      if (st) return st.name || (st as any).title;
    }
    const stageMap: Record<string, string> = {
      new_lead: 'Novo Lead',
      contact_made: 'Contato Feito',
      presentation_scheduled: 'Visita Agendada',
      proposal_sent: 'Proposta Enviada',
      negotiation: 'Negociação',
      won: 'Fechado',
      lost: 'Perdido',
    };
    return stageMap[lead.stage as string] || lead.stage || 'Entrada';
  };

  const hasActiveFilters = selectedVenueFilter !== 'all' || selectedCollaboratorFilter !== 'all' || selectedTagFilter !== 'all';

  // Dentro de um funil (CRM ou pós-venda), o que é digitado (ou a tag confirmada) filtra os cards do próprio funil.
  const isFunnelScreen = activeTab === 'crm' || activeTab === 'post-sale-crm';
  useEffect(() => {
    if (!isFunnelScreen || !onFilterFunnelLeads) return;
    const q = searchQuery.trim() || committed.trim();
    const timer = setTimeout(() => onFilterFunnelLeads(q.length >= 2 ? q : ''), q.length >= 2 ? 350 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, committed, isFunnelScreen, activeFunnelId]);

  const clearAllFilters = () => {
    setSelectedVenueFilter('all');
    setSelectedCollaboratorFilter('all');
    setSelectedTagFilter('all');
  };


  // Resultados em blocos por unidade: a mesma pessoa em unidades diferentes aparece em blocos separados.
  const unitBlocks = (() => {
    const order = new Map<string, number>();
    venues.forEach((v, i) => order.set(v.id, i));
    const blocks = new Map<string, { key: string; name: string; contacts: Contact[]; postSale: Lead[]; commercial: Lead[]; contracts: Contract[]; placements: ContractFunnelPlacement[]; count: number }>();
    const get = (venueId?: string | null) => {
      const key = venueId && venues.some(v => v.id === venueId) ? venueId : 'none';
      if (!blocks.has(key)) blocks.set(key, { key, name: key === 'none' ? 'Sem negócio' : (venues.find(v => v.id === key)?.name || 'Negócio'), contacts: [], postSale: [], commercial: [], contracts: [], placements: [], count: 0 });
      const b = blocks.get(key)!; b.count += 1; return b;
    };
    displayContacts.forEach(c => get(c.ownerVenueId || c.venueIds?.[0]).contacts.push(c));
    filteredPostSaleClients.forEach(l => get(l.venueId).postSale.push(l));
    filteredCommercialLeads.forEach(l => get(l.venueId).commercial.push(l));
    displayContracts.forEach(ctr => get(ctr.venueId).contracts.push(ctr));
    placementsResults.forEach(p => {
      const venueId = p.contract?.venueId || contractsResults.find(ct => ct.id === p.contractId)?.venueId || funnels.find(f => f.id === p.funnelId)?.venueId;
      get(venueId).placements.push(p);
    });
    return Array.from(blocks.values()).sort((a, b) => (order.get(a.key) ?? 9999) - (order.get(b.key) ?? 9999));
  })();

  const renderResultSections = (
    displayContacts: Contact[],
    filteredPostSaleClients: Lead[],
    filteredCommercialLeads: Lead[],
    displayContracts: Contract[],
    placementsResults: ContractFunnelPlacement[],
  ) => (
    <>
                {/* 1. SEÇÃO DE CONTATOS */}
                {(activeCategory === 'all' || activeCategory === 'contacts') && displayContacts.length > 0 && (
                  <div>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '10px',
                      color: 'var(--brand-light, #60A5FA)',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                    }}>
                      <Users size={14} />
                      Contatos ({displayContacts.length})
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '8px' }}>
                      {displayContacts.map(c => {
                        const initials = (c.name || 'C')
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map(n => n[0].toUpperCase())
                          .join('');

                        // Leads/funis relacionados: só os da unidade responsável por este contato
                        const contactUnit = c.ownerVenueId || null;
                        const phoneDigits = (c.primaryPhone || '').replace(/\D/g, '');
                        const matchedLeads = [...new Set([...(leadIndex.byContact.get(c.id) || []), ...(phoneDigits ? leadIndex.byPhone.get(phoneDigits) || [] : [])])]
                          .filter(l => !contactUnit || l.venueId === contactUnit);

                        return (
                          <div
                            key={c.id}
                            onClick={() => {
                              onOpenContact(c.id);
                              handleClose();
                            }}
                            style={{
                              padding: '12px 14px',
                              borderRadius: '8px',
                              backgroundColor: isLight ? '#F8FAFC' : '#162238',
                              border: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={e => {
                              e.currentTarget.style.backgroundColor = isLight ? '#EDF2F7' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)';
                              e.currentTarget.style.borderColor = 'var(--brand, #3B82F6)';
                            }}
                            onMouseLeave={e => {
                              e.currentTarget.style.backgroundColor = isLight ? '#F8FAFC' : '#162238';
                              e.currentTarget.style.borderColor = isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)';
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                              <div style={{
                                width: '38px',
                                height: '38px',
                                borderRadius: '50%',
                                backgroundColor: 'var(--brand, #3B82F6)',
                                color: 'var(--brand-on, #fff)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.85rem',
                                fontWeight: 700,
                                flexShrink: 0,
                              }}>
                                {initials}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <strong style={{ color: isLight ? '#0F172A' : '#FFFFFF', fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {c.name}
                                  </strong>
                                  {c.code && (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      backgroundColor: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                                      color: isLight ? 'var(--brand-dark, #1D4ED8)' : 'var(--brand-light, #60A5FA)',
                                      fontWeight: 700,
                                    }}>
                                      {c.code}
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.74rem', color: isLight ? '#64748B' : '#94A3B8', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span>{formatPhone(c.primaryPhone) || c.primaryPhone}</span>
                                  {c.cpf && <span>• CPF: {c.cpf}</span>}
                                </div>
                                {matchedLeads.length > 0 && (
                                  <div style={{ marginTop: '4px', display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                    {matchedLeads.map(l => (
                                      <span key={l.id}
                                        role="button"
                                        title="Abrir a conversa"
                                        onClick={(e) => {
                                          // O chip abre a CONVERSA; o restante do card abre o contato
                                          e.stopPropagation();
                                          onOpenLead(l.id, l.funnelId);
                                          handleClose();
                                        }}
                                        style={{
                                          fontSize: '0.66rem',
                                          padding: '1px 6px',
                                          borderRadius: '4px',
                                          backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                          color: '#34D399',
                                          fontWeight: 600,
                                          cursor: 'pointer',
                                        }}>
                                        Lead: {funnels.find(f => f.id === l.funnelId)?.name || 'Comercial'} ({getStageRealName(l)})
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            <ChevronRight size={16} color="#94A3B8" style={{ flexShrink: 0 }} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2A. SEÇÃO DE CLIENTES NO PÓS-VENDA */}
                {(activeCategory === 'all' || activeCategory === 'clients') && filteredPostSaleClients.length > 0 && (
                  <div>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '10px',
                      color: '#10B981',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                    }}>
                      <ShieldCheck size={14} />
                      Clientes no Pós-Venda ({filteredPostSaleClients.length})
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '8px' }}>
                      {filteredPostSaleClients.map(l => {
                        const funnel = funnels.find(f => f.id === l.funnelId);
                        const venue = venues.find(v => v.id === l.venueId);

                        return (
                          <div
                            key={l.id}
                            onClick={() => {
                              onOpenLead(l.id, l.funnelId);
                              handleClose();
                            }}
                            style={{
                              padding: '12px 14px',
                              borderRadius: '8px',
                              backgroundColor: isLight ? '#F8FAFC' : '#162238',
                              border: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={e => {
                              e.currentTarget.style.backgroundColor = isLight ? '#EDF2F7' : 'rgba(16, 185, 129, 0.12)';
                              e.currentTarget.style.borderColor = '#10B981';
                            }}
                            onMouseLeave={e => {
                              e.currentTarget.style.backgroundColor = isLight ? '#F8FAFC' : '#162238';
                              e.currentTarget.style.borderColor = isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)';
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <strong style={{ color: isLight ? '#0F172A' : '#FFFFFF', fontSize: '0.86rem' }}>
                                  {l.name}
                                </strong>
                                <span style={{
                                  fontSize: '0.66rem',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: 'rgba(16, 185, 129, 0.2)',
                                  color: '#059669',
                                  fontWeight: 700,
                                  letterSpacing: '0.5px',
                                }}>
                                  CLIENTE
                                </span>
                                {l.code && (
                                  <span style={{
                                    fontSize: '0.66rem',
                                    padding: '1px 5px',
                                    borderRadius: '4px',
                                    backgroundColor: 'rgba(212, 175, 55, 0.15)',
                                    color: isLight ? '#B45309' : '#D4AF37',
                                    fontWeight: 700,
                                  }}>
                                    {l.code}
                                  </span>
                                )}
                                <span style={{
                                  fontSize: '0.68rem',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                  color: isLight ? '#047857' : '#34D399',
                                  fontWeight: 600,
                                }}>
                                  {getStageRealName(l)}
                                </span>
                                {Array.isArray(l.tags) && l.tags.map(tag => (
                                  <span
                                    key={tag}
                                    style={{
                                      fontSize: '0.64rem',
                                      padding: '1px 5px',
                                      borderRadius: '3px',
                                      backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                      color: '#34D399',
                                      fontWeight: 600,
                                    }}
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>

                              <div style={{ fontSize: '0.74rem', color: isLight ? '#64748B' : '#94A3B8', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span>Funil: {funnel?.name || 'Pós-Venda'}</span>
                                {venue && <span>• {venue.name}</span>}
                                {l.phone && <span>• {formatPhone(l.phone)}</span>}
                                {l.partyDate && <span>• Festa: {new Date(l.partyDate + 'T12:00:00').toLocaleDateString('pt-BR')}</span>}
                                {l.dealValue ? <span>• R$ {l.dealValue.toLocaleString('pt-BR')}</span> : null}
                              </div>
                            </div>

                            <ExternalLink size={14} color={isLight ? '#64748B' : '#94A3B8'} style={{ flexShrink: 0 }} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2B. SEÇÃO DE LEADS COMERCIAIS */}
                {(activeCategory === 'all' || activeCategory === 'leads') && filteredCommercialLeads.length > 0 && (
                  <div>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '10px',
                      color: isLight ? 'var(--brand, #2563EB)' : 'var(--brand, #3B82F6)',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                    }}>
                      <Briefcase size={14} />
                      Leads Comerciais ({filteredCommercialLeads.length})
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '8px' }}>
                      {filteredCommercialLeads.map(l => {
                        const funnel = funnels.find(f => f.id === l.funnelId);
                        const venue = venues.find(v => v.id === l.venueId);

                        return (
                          <div
                            key={l.id}
                            onClick={() => {
                              onOpenLead(l.id, l.funnelId);
                              handleClose();
                            }}
                            style={{
                              padding: '12px 14px',
                              borderRadius: '8px',
                              backgroundColor: isLight ? '#F8FAFC' : '#162238',
                              border: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={e => {
                              e.currentTarget.style.backgroundColor = isLight ? '#EDF2F7' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)';
                              e.currentTarget.style.borderColor = 'var(--brand, #3B82F6)';
                            }}
                            onMouseLeave={e => {
                              e.currentTarget.style.backgroundColor = isLight ? '#F8FAFC' : '#162238';
                              e.currentTarget.style.borderColor = isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)';
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <strong style={{ color: isLight ? '#0F172A' : '#FFFFFF', fontSize: '0.86rem' }}>
                                  {l.name}
                                </strong>
                                <span style={{
                                  fontSize: '0.66rem',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: 'rgba(var(--brand-rgb, 59, 130, 246), 0.2)',
                                  color: 'var(--brand, #2563EB)',
                                  fontWeight: 700,
                                  letterSpacing: '0.5px',
                                }}>
                                  LEAD
                                </span>
                                {l.commercialCode && (
                                  <span style={{
                                    fontSize: '0.66rem',
                                    padding: '1px 5px',
                                    borderRadius: '4px',
                                    backgroundColor: 'rgba(212, 175, 55, 0.15)',
                                    color: isLight ? '#B45309' : '#D4AF37',
                                    fontWeight: 700,
                                  }}>
                                    {l.commercialCode}
                                  </span>
                                )}
                                <span style={{
                                  fontSize: '0.68rem',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                                  color: isLight ? 'var(--brand-dark, #1D4ED8)' : 'var(--brand-light, #60A5FA)',
                                  fontWeight: 600,
                                }}>
                                  {getStageRealName(l)}
                                </span>
                                {Array.isArray(l.tags) && l.tags.map(tag => (
                                  <span
                                    key={tag}
                                    style={{
                                      fontSize: '0.64rem',
                                      padding: '1px 5px',
                                      borderRadius: '3px',
                                      backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                      color: '#34D399',
                                      fontWeight: 600,
                                    }}
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>

                              <div style={{ fontSize: '0.74rem', color: isLight ? '#64748B' : '#94A3B8', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span>Funil: {funnel?.name || 'Comercial'}</span>
                                {venue && <span>• {venue.name}</span>}
                                {l.phone && <span>• {formatPhone(l.phone)}</span>}
                                {l.dealValue ? <span>• R$ {l.dealValue.toLocaleString('pt-BR')}</span> : null}
                              </div>
                            </div>

                            <ExternalLink size={14} color={isLight ? '#64748B' : '#94A3B8'} style={{ flexShrink: 0 }} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 3. SEÇÃO DE CONTRATOS */}
                {(activeCategory === 'all' || activeCategory === 'contracts') && displayContracts.length > 0 && (
                  <div>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '10px',
                      color: '#D4AF37',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                    }}>
                      <FileText size={14} />
                      Contratos - documento ({displayContracts.length})
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '8px' }}>
                      {displayContracts.map(ctr => (
                        <div
                          key={ctr.id}
                          onClick={() => {
                            // Contrato (documento): abre o drawer do contrato na tela de Contratos
                            onNavigateTab('contracts', undefined, { contractId: ctr.id });
                            handleClose();
                          }}
                          style={{
                            padding: '12px 14px',
                            borderRadius: '8px',
                            backgroundColor: isLight ? '#F8FAFC' : '#162238',
                            border: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          }}
                          onMouseEnter={e => {
                            e.currentTarget.style.backgroundColor = isLight ? '#EDF2F7' : 'rgba(212, 175, 55, 0.12)';
                            e.currentTarget.style.borderColor = '#D4AF37';
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.backgroundColor = isLight ? '#F8FAFC' : '#162238';
                            e.currentTarget.style.borderColor = isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)';
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <strong style={{ color: isLight ? '#B45309' : '#D4AF37', fontSize: '0.86rem', fontFamily: 'monospace' }}>
                                {ctr.contractCode}
                              </strong>
                              <span style={{ color: isLight ? '#0F172A' : '#FFFFFF', fontSize: '0.84rem', fontWeight: 600 }}>
                                {ctr.clientSnapshot?.name || ctr.contact?.name || 'Cliente'}
                              </span>
                              <span style={{
                                fontSize: '0.68rem',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backgroundColor: ['approved', 'completed'].includes(ctr.approvalStatus) ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                                color: ['approved', 'completed'].includes(ctr.approvalStatus) ? (isLight ? '#059669' : '#34D399') : (isLight ? '#D97706' : '#FBBF24'),
                                fontWeight: 600,
                              }}>
                                {ctr.approvalStatus === 'completed' ? 'Finalizado' : ctr.approvalStatus === 'approved' ? 'Aprovado' : 'Aguardando Aprovação'}
                              </span>
                            </div>

                            <div style={{ fontSize: '0.74rem', color: isLight ? '#64748B' : '#94A3B8', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span>{ctr.venueName}</span>
                              {ctr.eventDate && <span>• Festa: {new Date(ctr.eventDate + 'T12:00:00').toLocaleDateString('pt-BR')}</span>}
                              {(ctr.totalAmount || ctr.contractValue) ? <span>• R$ {(ctr.totalAmount || ctr.contractValue || 0).toLocaleString('pt-BR')}</span> : null}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                            {ctr.clientId && ['approved', 'completed'].includes(ctr.approvalStatus) && (
                              <button
                                type="button"
                                title="Abrir este contrato na esteira do funil de pós-venda"
                                onClick={e => {
                                  e.stopPropagation();
                                  const fid = (ctr.targetPosSaleFunnelIds || ctr.targetPostSaleFunnelIds || [])[0];
                                  onNavigateTab('post-sale-crm', fid, { clientId: ctr.clientId });
                                  handleClose();
                                }}
                                style={{
                                  padding: '3px 8px', borderRadius: '5px', cursor: 'pointer',
                                  border: '1px solid #D4AF37', background: 'transparent',
                                  color: isLight ? '#B45309' : '#D4AF37', fontSize: '0.68rem', fontWeight: 700,
                                }}
                              >
                                Ver na esteira
                              </button>
                            )}
                            <ExternalLink size={14} color="#D4AF37" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. ATENDIMENTO PÓS-VENDA (placements: funil, etapa e responsável) */}
                {(activeCategory === 'all' || activeCategory === 'contracts') && placementsResults.length > 0 && (
                  <div>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px',
                      color: '#06B6D4', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px',
                    }}>
                      <Briefcase size={14} />
                      Atendimento pós-venda ({placementsResults.length})
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '8px' }}>
                      {placementsResults.map(p => {
                        const ctr = contractsResults.find(c => c.id === p.contractId);
                        const funnel = funnels.find(f => f.id === p.funnelId);
                        const stageName = funnel?.stages?.find(s => s.id === p.stageId)?.name || p.stageId;
                        const owner = collaborators?.find(c => c.id === p.assignedTo)?.name;
                        return (
                          <div
                            key={p.id}
                            onClick={() => {
                              if (ctr?.clientId) onOpenLead(ctr.clientId);
                              else onNavigateTab('contracts', undefined, { contractId: p.contractId });
                              handleClose();
                            }}
                            style={{
                              padding: '12px 14px', borderRadius: '8px', cursor: 'pointer',
                              backgroundColor: isLight ? '#F8FAFC' : '#162238',
                              border: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
                              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <strong style={{ color: isLight ? '#0F172A' : '#FFFFFF', fontSize: '0.84rem' }}>
                                  {ctr?.clientSnapshot?.name || ctr?.contact?.name || 'Cliente'}
                                </strong>
                                {ctr?.contractCode && (
                                  <span style={{ fontFamily: 'monospace', fontSize: '0.7rem', color: isLight ? '#B45309' : '#D4AF37' }}>{ctr.contractCode}</span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.74rem', color: isLight ? '#64748B' : '#94A3B8', marginTop: '3px' }}>
                                {p.funnelName} • Etapa: {stageName}
                              </div>
                              <div style={{ fontSize: '0.72rem', marginTop: '2px', color: owner ? '#06B6D4' : '#F59E0B', fontWeight: 600 }}>
                                Responsável: {owner || 'Sem responsável'}
                              </div>
                            </div>
                            <ChevronRight size={16} color="#06B6D4" style={{ flexShrink: 0 }} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
    </>
  );

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        minWidth: 0,
        maxWidth: '340px',
        boxSizing: 'border-box',
      }}
    >
      {/* ── 1. BARRA DE BUSCA OFICIAL NO CABEÇALHO (CHIPS INLINE + LARGURA FIXA) ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          backgroundColor: isLight ? '#FFFFFF' : '#141E30',
          border: `1.5px solid ${isOpen ? 'var(--brand, #14A9D7)' : isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.12)'}`,
          borderRadius: '8px',
          padding: '5px 10px',
          width: '100%',
          boxSizing: 'border-box',
          boxShadow: isOpen ? '0 0 12px rgba(var(--brand-rgb, 20, 169, 215), 0.25)' : 'none',
          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
          flexWrap: 'nowrap',
          overflow: 'hidden',
        }}
      >
        <Search size={15} color="var(--brand, #14A9D7)" style={{ flexShrink: 0 }} />

        {committed && (
          <FilterChip key="chip-query" label={`“${committed}”`} isLight={isLight}
            onConfigure={() => setOptionsOpen(o => !o)}
            onRemove={() => { setCommitted(''); setOptionsOpen(false); }} />
        )}

        {/* ── Chips de filtros ativos DENTRO do input ── */}
        {selectedVenueFilter !== 'all' && (() => {
          const v = venues.find(v => v.id === selectedVenueFilter);
          return v ? (
            <FilterChip
              key="chip-venue"
              label={v.name}
              onRemove={() => setSelectedVenueFilter('all')}
              isLight={isLight}
            />
          ) : null;
        })()}
        {selectedCollaboratorFilter !== 'all' && (() => {
          const c = collaborators?.find(c => c.id === selectedCollaboratorFilter);
          return c ? (
            <FilterChip
              key="chip-collab"
              label={c.name.split(' ').slice(0, 2).join(' ')}
              onRemove={() => setSelectedCollaboratorFilter('all')}
              isLight={isLight}
            />
          ) : null;
        })()}
        {selectedTagFilter !== 'all' && (
          <FilterChip
            key="chip-tag"
            label={`#${selectedTagFilter}`}
            onRemove={() => setSelectedTagFilter('all')}
            isLight={isLight}
          />
        )}

        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onChange={e => {
            setSearchQuery(e.target.value);
            if (activeTab !== 'whatsapp' && !isOpen) setIsOpen(true);
          }}
          onFocus={() => { if (activeTab !== 'whatsapp') setIsOpen(true); }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              // Confirma: o texto vira uma tag com engrenagem e segue filtrando a tela
              if (searchQuery.trim()) { setCommitted(searchQuery.trim()); setSearchQuery(''); }
              setIsOpen(false);
            } else if (e.key === 'Backspace' && !searchQuery && committed) {
              setCommitted('');
            } else if (e.key === 'Escape') {
              handleClose();
            }
          }}
          placeholder={
            committed
              ? 'Adicionar ao filtro...'
              : hasActiveFilters
                ? ''
                : activeTab === 'whatsapp'
                  ? 'Buscar conversas...'
                  : currentActiveFunnel
                    ? `Buscar em ${currentActiveFunnel.name}...`
                    : 'Buscar contatos, leads, contratos...'
          }
          style={{
            flex: 1,
            minWidth: 0,
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: isLight ? '#0F172A' : '#FFFFFF',
            fontSize: '0.80rem',
            fontWeight: 600,
            fontFamily: 'inherit',
            cursor: 'text',
          }}
        />
        {(searchQuery || committed || hasActiveFilters) ? (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCommitted('');
              setOptionsOpen(false);
              clearScreenSearch();
              clearAllFilters();
              if (onFilterFunnelLeads) onFilterFunnelLeads('');
              if (activeTab === 'whatsapp') window.dispatchEvent(new CustomEvent('f5_whatsapp_filter_query', { detail: { query: '' } }));
            }}
            title="Limpar busca e filtros"
            style={{
              background: 'none',
              border: 'none',
              color: isLight ? '#64748B' : '#94A3B8',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center',
              flexShrink: 0,
            }}
          >
            <X size={14} />
          </button>
        ) : (
          <span style={{
            fontSize: '0.64rem',
            fontWeight: 700,
            padding: '1px 5px',
            borderRadius: '4px',
            backgroundColor: isLight ? '#F1F5F9' : 'rgba(255, 255, 255, 0.08)',
            color: isLight ? '#475569' : '#94A3B8',
            fontFamily: 'monospace',
            border: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.1)'}`,
            flexShrink: 0,
            pointerEvents: 'none',
          }}>
            Ctrl K
          </span>
        )}
      </div>

      {/* Opcoes da tag: o que ela aplica na tela */}
      {optionsOpen && committed && (
        <div onClick={e => e.stopPropagation()} style={{
          position: 'absolute', top: 'calc(100% + 8px)', left: 0, width: '340px', zIndex: 100000, padding: 14, borderRadius: 12,
          backgroundColor: isLight ? '#FFFFFF' : '#0F172A', border: `1.5px solid ${isLight ? '#CBD5E1' : 'rgba(var(--brand-rgb, 20, 169, 215),0.35)'}`,
          boxShadow: '0 20px 40px -10px rgba(0,0,0,0.35)', display: 'flex', flexDirection: 'column', gap: 10,
        }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 800, color: isLight ? '#0F172A' : '#FFFFFF' }}>Configurar filtro “{committed}”</div>
          <div style={{ fontSize: '0.68rem', color: isLight ? '#64748B' : '#94A3B8' }}>Vale para tudo o que você está vendo nesta tela.</div>
          <Select value={selectedVenueFilter} onChange={e => setSelectedVenueFilter(e.target.value)} title="Negócio" style={{ height: 34, fontSize: '0.76rem' }}>
            <option value="all">Todos os negócios</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
          <Select value={selectedCollaboratorFilter} onChange={e => setSelectedCollaboratorFilter(e.target.value)} title="Atendente" style={{ height: 34, fontSize: '0.76rem' }}>
            <option value="all">Todos os atendentes</option>
            {(collaborators || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          {availableTags.length > 0 && (
            <Select value={selectedTagFilter} onChange={e => setSelectedTagFilter(e.target.value)} title="Tag" style={{ height: 34, fontSize: '0.76rem' }}>
              <option value="all">Todas as tags</option>
              {availableTags.map(t => <option key={t} value={t}>#{t}</option>)}
            </Select>
          )}
          <button type="button" onClick={() => setOptionsOpen(false)} style={{ alignSelf: 'flex-end', padding: '6px 14px', borderRadius: 8, border: 'none', background: 'var(--brand, #14A9D7)', color: 'var(--brand-on, #fff)', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}>Pronto</button>
        </div>
      )}

      {/* ── 2. POPOVER DE RESULTADOS: CENTRALIZADO E ALINHADO LOGO ABAIXO DA BUSCA ── */}
      {isOpen && (
        <div
          onClick={e => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: '760px',
            maxWidth: '92vw',
            maxHeight: '75vh',
            backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
            border: `1.5px solid ${isLight ? '#CBD5E1' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.35)'}`,
            borderRadius: '14px',
            boxShadow: isLight
              ? '0 20px 40px -10px rgba(0, 0, 0, 0.25)'
              : '0 25px 50px -12px rgba(0, 0, 0, 0.95), 0 0 25px rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            zIndex: 99999,
            animation: 'fadeIn 0.12s ease-out',
          }}
        >
          {/* Header da Busca no Popover: Dica de Enter & Fechar */}
          <div style={{
            padding: '10px 16px',
            borderBottom: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
            backgroundColor: isLight ? '#F8FAFC' : '#141E30',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.74rem', color: isLight ? '#475569' : '#94A3B8', fontWeight: 600 }}>
                A tela já está sendo filtrada enquanto você digita. <strong style={{ color: 'var(--brand, #14A9D7)' }}>Enter</strong> guarda o texto como filtro (com opções); ou selecione um resultado:
              </span>
            </div>
            <button
              type="button"
              onClick={handleClose}
              title="Fechar (Esc)"
              style={{
                background: isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.06)',
                border: `1px solid ${isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.1)'}`,
                borderRadius: '6px',
                padding: '3px 8px',
                color: isLight ? '#475569' : '#94A3B8',
                fontSize: '0.70rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Esc
            </button>
          </div>

          {/* Barra de Filtros Avançados: Categorias, Negócios, Colaboradores e Tags */}
          <div style={{
            padding: '10px 18px',
            borderBottom: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.06)'}`,
            backgroundColor: isLight ? '#FFFFFF' : '#0B111E',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}>
            {/* Chips de Categoria */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { id: 'all', label: `Todos (${allLabelTotal})` },
                { id: 'contacts', label: `Contatos (${noExtraFilters ? Math.max(displayContacts.length, dbTotals.contacts) : displayContacts.length})`, icon: <Users size={12} /> },
                { id: 'clients', label: `Clientes Pós-Venda (${filteredPostSaleClients.length})`, icon: <ShieldCheck size={12} /> },
                { id: 'leads', label: `Leads Comerciais (${filteredCommercialLeads.length})`, icon: <Briefcase size={12} /> },
                { id: 'contracts', label: `Contratos (${noExtraFilters ? Math.max(displayContracts.length, dbTotals.contracts) : displayContracts.length})`, icon: <FileText size={12} /> },
              ].map(cat => {
                const isSelected = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id as SearchCategoryFilter)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: `1px solid ${isSelected ? 'var(--brand, #14A9D7)' : isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
                      backgroundColor: isSelected
                        ? (isLight ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.22)')
                        : (isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.02)'),
                      color: isSelected ? 'var(--brand, #14A9D7)' : (isLight ? '#475569' : '#94A3B8'),
                      fontSize: '0.76rem',
                      fontWeight: isSelected ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {cat.icon}
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {/* Filtros em Dropdowns (Negócio, Colaborador, Etiqueta) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {/* 1. Negócio */}
              {venues.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Building2 size={13} color={isLight ? '#64748B' : '#94A3B8'} />
                  <Select
                    value={selectedVenueFilter}
                    onChange={e => setSelectedVenueFilter(e.target.value)}
                    style={{
                      backgroundColor: isLight ? '#F8FAFC' : '#162238',
                      border: `1px solid ${selectedVenueFilter !== 'all' ? 'var(--brand, #14A9D7)' : isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.1)'}`,
                      borderRadius: '6px',
                      color: isLight ? '#0F172A' : '#E2E8F0',
                      fontSize: '0.74rem',
                      padding: '4px 6px',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="all">Todos os negócios</option>
                    {venues.map(v => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </Select>
                </div>
              )}

              {/* 2. Colaborador */}
              {collaborators && collaborators.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <UserCheck size={13} color={isLight ? '#64748B' : '#94A3B8'} />
                  <Select
                    value={selectedCollaboratorFilter}
                    onChange={e => setSelectedCollaboratorFilter(e.target.value)}
                    style={{
                      backgroundColor: isLight ? '#F8FAFC' : '#162238',
                      border: `1px solid ${selectedCollaboratorFilter !== 'all' ? 'var(--brand, #14A9D7)' : isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.1)'}`,
                      borderRadius: '6px',
                      color: isLight ? '#0F172A' : '#E2E8F0',
                      fontSize: '0.74rem',
                      padding: '4px 6px',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="all">Todos Colaboradores</option>
                    {collaboratorsOfVenues(collaborators, selectedVenueFilter).map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                </div>
              )}

              {/* 3. Etiqueta / Tag */}
              {availableTags.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Tag size={13} color={isLight ? '#64748B' : '#94A3B8'} />
                  <Select
                    value={selectedTagFilter}
                    onChange={e => setSelectedTagFilter(e.target.value)}
                    style={{
                      backgroundColor: isLight ? '#F8FAFC' : '#162238',
                      border: `1px solid ${selectedTagFilter !== 'all' ? '#10B981' : isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.1)'}`,
                      borderRadius: '6px',
                      color: isLight ? '#0F172A' : '#E2E8F0',
                      fontSize: '0.74rem',
                      padding: '4px 6px',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="all">Todas as Tags</option>
                    {availableTags.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </Select>
                </div>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  title="Limpar todos os filtros"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#EF4444',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: '2px 6px',
                  }}
                >
                  Limpar
                </button>
              )}
            </div>
          </div>

          {/* Contexto do Funil Atual */}
          {currentActiveFunnel && (
            <div style={{
              padding: '7px 20px',
              backgroundColor: isLight ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
              borderBottom: `1px solid ${isLight ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.2)'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.75rem',
              color: isLight ? 'var(--brand, #0284C7)' : 'var(--brand-light, #38BDF8)',
            }}>
              <span>
                Buscando em todo o sistema. Ao fechar, o filtro será mantido no funil <strong>{currentActiveFunnel.name}</strong>.
              </span>
              <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>Pressione Enter para filtrar o Kanban</span>
            </div>
          )}

          {/* Área de Resultados com Scroll */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {!searchQuery.trim() && !hasActiveFilters ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', color: isLight ? '#64748B' : '#94A3B8' }}>
                <Search size={32} style={{ margin: '0 auto 10px auto', opacity: 0.3 }} color="var(--brand, #14A9D7)" />
                <p style={{ margin: '0 0 6px 0', fontWeight: 700, color: isLight ? '#0F172A' : '#FFFFFF' }}>
                  Central de Busca Integrada do F5 System
                </p>
                <p style={{ margin: 0, fontSize: '0.8rem' }}>
                  Digite um nome, telefone, CPF, código CONT/LEAD/CTR ou utilize os filtros de Etiquetas e Colaboradores acima.
                </p>
              </div>
            ) : totalMatches === 0 && !loadingAsync ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', color: isLight ? '#64748B' : '#94A3B8' }}>
                <p style={{ margin: '0 0 6px 0', fontWeight: 700, color: isLight ? '#0F172A' : '#FFFFFF' }}>
                  Nenhum resultado encontrado
                </p>
                <p style={{ margin: 0, fontSize: '0.8rem' }}>
                  Tente buscar por outro termo ou limpe os filtros aplicados.
                </p>
              </div>
            ) : (
              <>
                {unitBlocks.map((blk, bi) => (
                  <div key={blk.key} style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: bi > 0 ? '14px' : 0, borderTop: bi > 0 ? `1px dashed ${isLight ? '#CBD5E1' : 'rgba(255,255,255,0.14)'}` : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Building2 size={14} color="var(--brand, #14A9D7)" />
                      <span style={{ fontSize: '0.78rem', fontWeight: 800, color: isLight ? '#0F172A' : '#FFFFFF' }}>{blk.name}</span>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 8px', borderRadius: '999px', background: isLight ? '#E0F2FE' : 'rgba(var(--brand-rgb, 20, 169, 215),0.16)', color: isLight ? 'var(--brand-dark, #0369A1)' : 'var(--brand-light, #7DD3FC)' }}>
                        {blk.count} {blk.count === 1 ? 'resultado' : 'resultados'}
                      </span>
                    </div>
                    {renderResultSections(blk.contacts, blk.postSale, blk.commercial, blk.contracts, blk.placements)}
                  </div>
                ))}
              </>
            )}
          </div>

          {/* Footer do Command Palette */}
          <div style={{
            padding: '8px 20px',
            borderTop: `1px solid ${isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)'}`,
            backgroundColor: isLight ? '#F8FAFC' : '#0B111E',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.72rem',
            color: isLight ? '#64748B' : '#94A3B8',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <span>Pressione <strong>Esc</strong> para fechar</span>
              <span>Filtros instantâneos por <strong>Negócio</strong>, <strong>Colaborador</strong> e <strong>Etiqueta</strong></span>
            </div>
            <span style={{ color: 'var(--brand, #14A9D7)', fontWeight: 600 }}>F5 Command Palette</span>
          </div>
        </div>
      )}
    </div>
  );
};
