import { Select } from '../ui';
import { collaboratorsOfVenues } from '../../utils/accessPermissions';
import { useScreenSearch } from '../../utils/screenSearch';
import React, { useDeferredValue, useState, useMemo, useEffect } from 'react';
import { 
  Users, 
  Target, 
  Search, 
  Building2, 
  Calendar,
  CheckCircle2,
  XCircle,
  Inbox,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  Trash2,
  X,
  CheckSquare,
  Square,
  ArrowRightLeft,
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { formatPhone } from '../../utils/phoneFormatter';
import { SafeAvatar } from './SafeAvatar';
import { WhatsAppBrandIcon } from './WhatsAppBrandIcon';
import { CreateAccountFromClient } from './platform/CreateAccountFromClient';
import type { Client, CommercialFunnel } from '../../types/admin';

interface AdminClientsListViewProps {
  onOpenLead: (clientIdOrLeadId: string) => void;
  onNavigateFunnel?: (funnelId: string) => void;
}

export const AdminClientsListView: React.FC<AdminClientsListViewProps> = ({
  onOpenLead,
  onNavigateFunnel,
}) => {
  const { 
    clients, 
    leads, 
    funnels, 
    venues, 
    collaborators, 
    activeVenueId,
    deleteMultipleClients,
    moveMultipleClientsToLead,
    isPlatformAdmin,
  } = useAdminState();

  // Seleção Múltipla
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);

  // Modal Mover para Lead (Funil Comercial)
  const [isMoveToLeadModalOpen, setIsMoveToLeadModalOpen] = useState(false);
  const [targetCommercialFunnelId, setTargetCommercialFunnelId] = useState('');
  const [targetCommercialStageId, setTargetCommercialStageId] = useState('');
  const [isMovingToLead, setIsMovingToLead] = useState(false);

  const handleBulkMoveToLead = async () => {
    if (!targetCommercialFunnelId || selectedClientIds.length === 0) return;
    setIsMovingToLead(true);
    try {
      await moveMultipleClientsToLead(selectedClientIds, targetCommercialFunnelId, targetCommercialStageId || undefined);
      setSelectedClientIds([]);
      setIsMultiSelectMode(false);
      setIsMoveToLeadModalOpen(false);
    } catch (err) {
      console.error('Erro ao mover clientes para lead:', err);
    } finally {
      setIsMovingToLead(false);
    }
  };

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  // Busca da barra do topo: filtra esta lista ao vivo
  const topSearch = useScreenSearch();
  useEffect(() => { setSearchTerm(topSearch.query); }, [topSearch.query]);
  const [selectedVenueFilter, setSelectedVenueFilter] = useState<string>(activeVenueId || 'all');
  const [selectedFunnelFilter, setSelectedFunnelFilter] = useState<string>('all');
  const [selectedCollabFilter, setSelectedCollabFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'completed' | 'lost' | 'inbox'>('all');

  // Paginação
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  // Funis de Pós-Venda
  const postSaleFunnels = useMemo(() => {
    return (funnels || []).filter(f => 
      f.isPostSale || 
      f.category === 'Pós-Venda' || 
      f.category === 'pos_venda'
    );
  }, [funnels]);

  // Mapa de funis para lookup rápido
  const funnelsMap = useMemo(() => {
    const map = new Map<string, CommercialFunnel>();
    funnels.forEach(f => map.set(f.id, f));
    return map;
  }, [funnels]);

  // Mapa de casas para lookup rápido
  const venuesMap = useMemo(() => {
    const map = new Map<string, string>();
    venues.forEach(v => map.set(v.id, v.name));
    return map;
  }, [venues]);

  // Mapa de colaboradores
  const collabsMap = useMemo(() => {
    const map = new Map<string, { name: string; avatarUrl?: string; role: string }>();
    collaborators.forEach(c => map.set(c.id, { name: c.name, avatarUrl: c.avatarUrl, role: c.role }));
    return map;
  }, [collaborators]);

  // Unificação de Clientes (tabela clients + leads do pós-venda/caixa de entrada)
  const allPostSaleClients = useMemo(() => {
    const existingClientIds = new Set(clients.map(c => c.id));
    const extraClientsFromLeads: Client[] = (leads || [])
      .filter(l => {
        if (existingClientIds.has(l.id)) return false;
        // Áudio 1: REGRA SUPREMA - LEADS NÃO PODEM APARECER EM PÓS-VENDA
        const isRealClient = Boolean(l.isClient || l.group === 'Pós-Venda' || (l.code && l.code.startsWith('CLI-')) || (l as any).won || (l as any).status === 'won');
        const isLeadCode = Boolean(l.code && l.code.startsWith('LEAD-'));
        if (!isRealClient || isLeadCode) return false;
        return true;
      })
      .map(l => ({
        id: l.id,
        code: l.code || `CLI-${l.id.slice(0, 5).toUpperCase()}`,
        name: l.name,
        payerName: (l as any).payerName || l.name,
        payerPhone: l.phone,
        stage: (l.stage || 'onboarding') as any,
        venueId: l.venueId,
        venueName: l.venueName,
        dealValue: l.dealValue || 0,
        funnelId: l.funnelId,
        assignedSuccessManagerId: l.sdrId || l.closerId,
        assignedSuccessManagerName: l.assignedTo || l.sdrName || l.closerName,
        tags: l.tags || [],
        partyDate: l.partyDate || (l as any).eventDate,
        createdAt: l.createdAt || new Date().toISOString(),
        updatedAt: l.updatedAt || new Date().toISOString(),
      } as Client));

    const validClients = clients.filter(c => !c.code || !c.code.startsWith('LEAD-'));
    return [...validClients, ...extraClientsFromLeads];
  }, [clients, leads]);

  // Filtragem completa
  // A digitação não espera o filtro da lista
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const filteredClients = useMemo(() => {
    return allPostSaleClients.filter(client => {
      // 1. Filtro de Casa / Negócio
      if (selectedVenueFilter !== 'all' && client.venueId !== selectedVenueFilter) {
        return false;
      }

      // 2. Filtro de Funil de Pós-Venda
      if (selectedFunnelFilter !== 'all') {
        const clientFunnelId = (client as any).funnelId;
        if (clientFunnelId && clientFunnelId !== selectedFunnelFilter) return false;
      }

      // 3. Filtro de Responsável Pós-Venda
      if (selectedCollabFilter !== 'all') {
        const collabId = client.assignedSuccessManagerId || (client as any).assignedToId;
        if (collabId !== selectedCollabFilter) return false;
      }

      // 4. Filtro por Status
      const stageStr = (client.stage as string || '').toLowerCase();
      if (statusFilter === 'inbox') {
        if (stageStr !== 'new_lead' && stageStr !== 'entry' && !stageStr.includes('entrada')) return false;
      } else if (statusFilter === 'completed') {
        if (stageStr !== 'completed' && stageStr !== 'finalizado' && stageStr !== 'won') return false;
      } else if (statusFilter === 'lost') {
        if (stageStr !== 'lost' && stageStr !== 'cancelado') return false;
      } else if (statusFilter === 'in_progress') {
        if (stageStr === 'completed' || stageStr === 'lost' || stageStr === 'new_lead' || stageStr === 'entry') return false;
      }

      // 5. Busca Textual
      if (deferredSearchTerm.trim()) {
        const term = deferredSearchTerm.toLowerCase();
        const matchesName = client.name?.toLowerCase().includes(term);
        const matchesCode = client.code?.toLowerCase().includes(term);
        const matchesPhone = client.payerPhone?.replace(/\D/g, '').includes(term.replace(/\D/g, ''));
        const matchesPayer = client.payerName?.toLowerCase().includes(term);
        if (!matchesName && !matchesCode && !matchesPhone && !matchesPayer) return false;
      }

      return true;
    });
  }, [allPostSaleClients, selectedVenueFilter, selectedFunnelFilter, selectedCollabFilter, statusFilter, deferredSearchTerm]);

  // Paginação
  const totalItems = filteredClients.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const paginatedClients = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredClients.slice(startIndex, startIndex + pageSize);
  }, [filteredClients, currentPage, pageSize]);

  // Contadores para os botões de status
  const counts = useMemo(() => {
    let inbox = 0;
    let inProgress = 0;
    let completed = 0;
    let lost = 0;

    allPostSaleClients.forEach(c => {
      const s = (c.stage as string || '').toLowerCase();
      if (s === 'new_lead' || s === 'entry' || s.includes('entrada')) inbox++;
      else if (s === 'completed' || s === 'finalizado' || s === 'won') completed++;
      else if (s === 'lost' || s === 'cancelado') lost++;
      else inProgress++;
    });

    return { total: allPostSaleClients.length, inbox, inProgress, completed, lost };
  }, [allPostSaleClients]);

  // Helper para obter nome legível da etapa
  const getClientStageBadge = (client: Client) => {
    const rawStage = client.stage as string;
    const clientFunnelId = (client as any).funnelId;
    const matchedFunnel = clientFunnelId ? funnelsMap.get(clientFunnelId) : postSaleFunnels[0];
    const customNames = matchedFunnel?.postSaleCustomStageNames;

    if (rawStage === 'new_lead' || rawStage === 'entry' || rawStage.toLowerCase().includes('entrada')) {
      return {
        label: (customNames?.entry || 'Caixa de Entrada').toUpperCase(),
        color: '#EF4444',
        bg: 'rgba(239, 68, 68, 0.12)',
        border: 'rgba(239, 68, 68, 0.3)',
      };
    }
    if (rawStage === 'completed' || rawStage === 'finalizado' || rawStage === 'won') {
      return {
        label: (customNames?.won || 'Festa Realizada').toUpperCase(),
        color: '#10B981',
        bg: 'rgba(16, 185, 129, 0.12)',
        border: 'rgba(16, 185, 129, 0.3)',
      };
    }
    if (rawStage === 'lost' || rawStage === 'cancelado') {
      return {
        label: (customNames?.lost || 'Cancelado').toUpperCase(),
        color: '#94A3B8',
        bg: 'rgba(148, 163, 184, 0.12)',
        border: 'rgba(148, 163, 184, 0.3)',
      };
    }

    const stageMatch = matchedFunnel?.stages?.find(s => s.id === rawStage);
    if (stageMatch) {
      return {
        label: stageMatch.name.toUpperCase(),
        color: stageMatch.color || 'var(--brand, #3B82F6)',
        bg: `${stageMatch.color || 'var(--brand, #3B82F6)'}18`,
        border: `${stageMatch.color || 'var(--brand, #3B82F6)'}44`,
      };
    }

    if (rawStage === 'onboarding') {
      return {
        label: 'ONBOARDING & BOAS-VINDAS',
        color: 'var(--brand, #3B82F6)',
        bg: 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)',
        border: 'rgba(var(--brand-rgb, 59, 130, 246), 0.3)',
      };
    }

    return {
      label: rawStage.toUpperCase(),
      color: '#06B6D4',
      bg: 'rgba(6, 182, 212, 0.12)',
      border: 'rgba(6, 182, 212, 0.3)',
    };
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      padding: '20px 24px',
      gap: '16px',
      boxSizing: 'border-box',
      background: 'var(--adm-bg-main)',
      overflowY: 'auto',
      fontFamily: "'Poppins', sans-serif",
    }}>
      {/* ── Top Header: Título, Ícone e Métricas Rápidas ── */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        paddingBottom: '14px',
        borderBottom: '1px solid var(--adm-border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.22) 0%, rgba(6, 182, 212, 0.05) 100%)',
            border: '1px solid rgba(6, 182, 212, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#06B6D4',
            boxShadow: 'none',
          }}>
            <UserCheck size={22} />
          </div>
          <div>
            <h2 style={{
              margin: 0,
              fontSize: '1.25rem',
              fontWeight: 800,
              color: 'var(--adm-text-title)',
              letterSpacing: '-0.3px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              <span>Clientes do Pós-Venda</span>
              <span style={{
                fontSize: '0.68rem',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '6px',
                background: 'rgba(6, 182, 212, 0.15)',
                color: '#06B6D4',
                border: '1px solid rgba(6, 182, 212, 0.35)',
              }}>
                {totalItems} de {allPostSaleClients.length}
              </span>
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
              Gestão centralizada de clientes ativos, festas em planejamento e pós-venda dedicado.
            </p>
          </div>
        </div>

        {/* Status Filter Chips + Seleção Múltipla */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              const next = !isMultiSelectMode;
              setIsMultiSelectMode(next);
              if (!next) setSelectedClientIds([]);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              background: isMultiSelectMode ? 'rgba(6, 182, 212, 0.15)' : 'var(--adm-bg-card)',
              border: `1px solid ${isMultiSelectMode ? '#06B6D4' : 'var(--adm-border)'}`,
              color: isMultiSelectMode ? '#06B6D4' : 'var(--adm-text-title)',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            {isMultiSelectMode ? <CheckSquare size={14} /> : <Square size={14} />}
            <span>{isMultiSelectMode ? 'Cancelar Seleção' : 'Seleção Múltipla'}</span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: statusFilter === 'all' ? '1px solid #06B6D4' : '1px solid var(--adm-border)',
              background: statusFilter === 'all' ? 'rgba(6, 182, 212, 0.18)' : 'var(--adm-bg-card)',
              color: statusFilter === 'all' ? '#06B6D4' : 'var(--adm-text-muted)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            Todos ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('inbox')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: statusFilter === 'inbox' ? '1px solid #EF4444' : '1px solid var(--adm-border)',
              background: statusFilter === 'inbox' ? 'rgba(239, 68, 68, 0.18)' : 'var(--adm-bg-card)',
              color: statusFilter === 'inbox' ? '#EF4444' : 'var(--adm-text-muted)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            <Inbox size={12} />
            <span>Caixa de Entrada ({counts.inbox})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('in_progress')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: statusFilter === 'in_progress' ? '1px solid var(--brand, #3B82F6)' : '1px solid var(--adm-border)',
              background: statusFilter === 'in_progress' ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.18)' : 'var(--adm-bg-card)',
              color: statusFilter === 'in_progress' ? 'var(--brand, #3B82F6)' : 'var(--adm-text-muted)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            Em Planejamento ({counts.inProgress})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('completed')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: statusFilter === 'completed' ? '1px solid #10B981' : '1px solid var(--adm-border)',
              background: statusFilter === 'completed' ? 'rgba(16, 185, 129, 0.18)' : 'var(--adm-bg-card)',
              color: statusFilter === 'completed' ? '#10B981' : 'var(--adm-text-muted)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            <CheckCircle2 size={12} />
            <span>Realizadas ({counts.completed})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('lost')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: statusFilter === 'lost' ? '1px solid #94A3B8' : '1px solid var(--adm-border)',
              background: statusFilter === 'lost' ? 'rgba(148, 163, 184, 0.18)' : 'var(--adm-bg-card)',
              color: statusFilter === 'lost' ? '#CBD5E1' : 'var(--adm-text-muted)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            <XCircle size={12} />
            <span>Cancelados ({counts.lost})</span>
          </button>
        </div>
      </div>

      {/* ── Filters Bar: Busca e Seletores de Negócio, Funil e Responsável ── */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        flexWrap: 'wrap',
      }}>
        {/* Campo de Busca */}
        <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
          <Search size={14} color="var(--adm-text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            placeholder="Buscar por nome, código CLI, telefone..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              width: '100%',
              padding: '8px 12px 8px 36px',
              borderRadius: '10px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-card)',
              color: 'var(--adm-text-title)',
              fontSize: '0.78rem',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Seletor de Casa / Negócio */}
        <Select
          value={selectedVenueFilter}
          onChange={(e) => {
            setSelectedVenueFilter(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '8px 12px',
            borderRadius: '10px',
            border: '1px solid var(--adm-border)',
            background: 'var(--adm-bg-card)',
            color: 'var(--adm-text-title)',
            fontSize: '0.78rem',
            outline: 'none',
            cursor: 'pointer',
          }}
        >
          <option value="all">Todas as Casas</option>
          {venues.map(v => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </Select>

        {/* Seletor de Funil de Pós-Venda */}
        {postSaleFunnels.length > 0 && (
          <Select
            value={selectedFunnelFilter}
            onChange={(e) => {
              setSelectedFunnelFilter(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              padding: '8px 12px',
              borderRadius: '10px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-card)',
              color: 'var(--adm-text-title)',
              fontSize: '0.78rem',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="all">Todos os Funis de Pós-Venda</option>
            {postSaleFunnels.map(f => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </Select>
        )}

        {/* Seletor de Responsável */}
        <Select
          value={selectedCollabFilter}
          onChange={(e) => {
            setSelectedCollabFilter(e.target.value);
            setCurrentPage(1);
          }}
          style={{
            padding: '8px 12px',
            borderRadius: '10px',
            border: '1px solid var(--adm-border)',
            background: 'var(--adm-bg-card)',
            color: 'var(--adm-text-title)',
            fontSize: '0.78rem',
            outline: 'none',
            cursor: 'pointer',
          }}
        >
          <option value="all">Todos os Responsáveis</option>
          {collaboratorsOfVenues(collaborators, selectedVenueFilter).map(c => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
      </div>

      {/* ── Table Container ── */}
      <div style={{
        borderRadius: '12px',
        overflow: 'hidden',
        border: '1px solid var(--adm-border)',
        background: 'var(--adm-bg-card)',
        display: 'flex',
        flexDirection: 'column',
      }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.78rem' }}>
            <thead>
              <tr style={{ background: 'var(--adm-bg-input)', borderBottom: '1px solid var(--adm-border)' }}>
                {isMultiSelectMode && (
                  <th style={{ padding: '10px 14px', width: '32px' }}>
                    <input
                      type="checkbox"
                      checked={paginatedClients.length > 0 && paginatedClients.every(c => selectedClientIds.includes(c.id))}
                      onChange={() => {
                        const allSelected = paginatedClients.every(c => selectedClientIds.includes(c.id));
                        if (allSelected) {
                          setSelectedClientIds(prev => prev.filter(id => !paginatedClients.some(c => c.id === id)));
                        } else {
                          const toAdd = paginatedClients.map(c => c.id).filter(id => !selectedClientIds.includes(id));
                          setSelectedClientIds(prev => [...prev, ...toAdd]);
                        }
                      }}
                      style={{ cursor: 'pointer' }}
                    />
                  </th>
                )}
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem' }}>Cliente / Código</th>
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem' }}>Telefone</th>
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem' }}>Casa de Festa</th>
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem' }}>Pós-Venda</th>
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem' }}>Etapa no Funil</th>
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem' }}>Data da Festa</th>
                <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontSize: '0.62rem', textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {paginatedClients.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: 'var(--adm-text-muted)' }}>
                    <Users size={28} style={{ opacity: 0.35, margin: '0 auto 8px auto', display: 'block' }} />
                    <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Nenhum cliente encontrado</div>
                    <div style={{ fontSize: '0.72rem', marginTop: '2px' }}>Ajuste os filtros de busca para encontrar registros.</div>
                  </td>
                </tr>
              ) : (
                paginatedClients.map(client => {
                  const stageBadge = getClientStageBadge(client);
                  const venueName = client.venueName || (client.venueId ? venuesMap.get(client.venueId) : 'Todas as Casas');
                  const collab = client.assignedSuccessManagerId ? collabsMap.get(client.assignedSuccessManagerId) : null;
                  const collabName = client.assignedSuccessManagerName || collab?.name || 'Não atribuído';

                  // Verificação de mensagens não lidas no WhatsApp
                  const clientPhoneNorm = (client.payerPhone || (client as any).phone || '').replace(/\D/g, '');
                  const matchingLead = leads.find(l => l.id === client.id || (clientPhoneNorm && (l.phone || '').replace(/\D/g, '') === clientPhoneNorm));
                  const unread = Number((client as any).unreadMessagesCount ?? (client as any).unreadCount ?? (matchingLead as any)?.unreadMessagesCount ?? matchingLead?.unreadCount ?? 0);
                  const hasUnread = unread > 0;

                  return (
                    <tr
                      key={client.id}
                      style={{
                        borderBottom: '1px solid var(--adm-border)',
                        background: selectedClientIds.includes(client.id) ? 'rgba(6, 182, 212, 0.08)' : 'transparent',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        if (!selectedClientIds.includes(client.id)) e.currentTarget.style.background = 'var(--adm-bg-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (!selectedClientIds.includes(client.id)) e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      {/* Checkbox */}
                      {isMultiSelectMode && (
                        <td style={{ padding: '10px 14px', width: '32px' }}>
                          <input
                            type="checkbox"
                            checked={selectedClientIds.includes(client.id)}
                            onChange={(e) => {
                              e.stopPropagation();
                              setSelectedClientIds(prev => 
                                prev.includes(client.id) ? prev.filter(id => id !== client.id) : [...prev, client.id]
                              );
                            }}
                            style={{ cursor: 'pointer' }}
                          />
                        </td>
                      )}
                      {/* Cliente / Código */}
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <SafeAvatar name={client.name} size={30} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '200px' }}>
                              {client.name}
                            </div>
                            <div style={{ fontSize: '0.64rem', color: '#06B6D4', fontWeight: 700 }}>
                              {client.code || `CLI-${client.id.slice(0, 5).toUpperCase()}`}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Telefone */}
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ color: 'var(--adm-text-body)', fontWeight: 600 }}>
                            {formatPhone(client.payerPhone)}
                          </span>
                          {hasUnread && (
                            <span 
                              title={`${unread} mensagem(ns) pendente(s)`}
                              style={{
                                background: '#EF4444',
                                color: '#FFFFFF',
                                fontSize: '0.55rem',
                                fontWeight: 800,
                                padding: '1px 5px',
                                borderRadius: '9999px',
                              }}
                            >
                              {unread}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Casa de Festa */}
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          background: 'rgba(99, 102, 241, 0.12)',
                          color: '#818cf8',
                          border: '1px solid rgba(99, 102, 241, 0.25)',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                        }}>
                          <Building2 size={10} />
                          <span>{venueName}</span>
                        </span>
                      </td>

                      {/* Pós-Venda (Responsável) */}
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {collab ? (
                            <SafeAvatar name={collabName} src={collab.avatarUrl} size={22} />
                          ) : (
                            <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'var(--adm-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.55rem', color: 'var(--adm-text-muted)' }}>
                              ?
                            </div>
                          )}
                          <span style={{ color: 'var(--adm-text-title)', fontWeight: 600 }}>{collabName}</span>
                        </div>
                      </td>

                      {/* Etapa no Funil */}
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          background: stageBadge.bg,
                          color: stageBadge.color,
                          border: `1px solid ${stageBadge.border}`,
                          fontSize: '0.65rem',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                        }}>
                          {stageBadge.label}
                        </span>
                      </td>

                      {/* Data da Festa */}
                      <td style={{ padding: '10px 14px' }}>
                        {client.partyDate ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--adm-text-title)', fontWeight: 600 }}>
                            <Calendar size={11} color="#06B6D4" />
                            <span>{new Date(client.partyDate + 'T12:00:00').toLocaleDateString('pt-BR')}</span>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.70rem' }}>
                            A definir
                          </span>
                        )}
                      </td>

                      {/* Ações */}
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
                          {isPlatformAdmin && (
                            <CreateAccountFromClient packageText={String((client as any).packageSold || (client as any).packageName || '')} initial={{ company: client.name, name: (client as any).payerName || client.name, email: String((client as any).payerEmail || (client as any).email || ''), phone: String(client.payerPhone || (client as any).phone || ''), document: String((client as any).payerDocument || (client as any).document || '') }} />
                          )}
                          {/* Abrir WhatsApp */}
                          <button
                            type="button"
                            onClick={() => onOpenLead(client.id)}
                            title="Abrir no WhatsApp"
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              background: hasUnread ? 'rgba(37, 211, 102, 0.18)' : 'var(--adm-bg-input)',
                              border: hasUnread ? '1px solid #25D366' : '1px solid var(--adm-border)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              color: hasUnread ? '#25D366' : 'var(--adm-text-muted)',
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                          >
                            <WhatsAppBrandIcon size={14} color={hasUnread ? '#25D366' : 'currentColor'} />
                          </button>

                          {/* Visualizar no Funil de Pós-Venda */}
                          {onNavigateFunnel && (
                            <button
                              type="button"
                              onClick={() => {
                                const targetFunnelId = (client as any).funnelId || postSaleFunnels[0]?.id;
                                if (targetFunnelId) onNavigateFunnel(targetFunnelId);
                              }}
                              title="Visualizar no Funil de Pós-Venda"
                              style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '6px',
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                color: '#06B6D4',
                                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                              }}
                            >
                              <Target size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ── Table Footer & Pagination ── */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 16px',
          borderTop: '1px solid var(--adm-border)',
          background: 'var(--adm-bg-input)',
          fontSize: '0.74rem',
        }}>
          <div style={{ color: 'var(--adm-text-muted)' }}>
            Mostrando <strong>{totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1}</strong> a <strong>{Math.min(currentPage * pageSize, totalItems)}</strong> de <strong>{totalItems}</strong> clientes
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid var(--adm-border)',
                background: 'var(--adm-bg-card)',
                color: 'var(--adm-text-title)',
                cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
                opacity: currentPage <= 1 ? 0.4 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronLeft size={14} />
            </button>

            <span style={{ fontWeight: 700, color: 'var(--adm-text-title)' }}>
              {currentPage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                border: '1px solid var(--adm-border)',
                background: 'var(--adm-bg-card)',
                color: 'var(--adm-text-title)',
                cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
                opacity: currentPage >= totalPages ? 0.4 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
      {/* ── BARRA FLUTUANTE DE AÇÕES EM MASSA ── */}
      {isMultiSelectMode && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1000,
          background: 'var(--adm-bg-card, #1E293B)',
          border: '1px solid var(--adm-border, #334155)',
          borderRadius: '8px',
          boxShadow: '0 12px 32px rgba(0,0,0,0.3)',
          padding: '10px 18px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          backdropFilter: 'blur(8px)',
        }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--adm-text-title, #FFFFFF)' }}>
            <span style={{ color: '#06B6D4' }}>{selectedClientIds.length}</span> de {filteredClients.length} selecionado(s)
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedClientIds.length === filteredClients.length) {
                setSelectedClientIds([]);
              } else {
                setSelectedClientIds(filteredClients.map(c => c.id));
              }
            }}
            style={{
              padding: '4px 8px',
              borderRadius: '5px',
              border: '1px solid var(--adm-border, #475569)',
              background: 'transparent',
              color: 'var(--adm-text-secondary, #94A3B8)',
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {selectedClientIds.length === filteredClients.length ? 'Desmarcar Todos' : 'Selecionar Todos'}
          </button>

          <div style={{ height: '18px', width: '1px', background: 'var(--adm-border, #334155)' }} />

          {/* Mover para Lead (Funil Comercial) */}
          <button
            type="button"
            disabled={selectedClientIds.length === 0}
            onClick={() => {
              const commFunnels = funnels.filter(f => !f.isPostSale && f.category !== 'Pós-Venda');
              const defaultF = commFunnels[0];
              if (defaultF) {
                setTargetCommercialFunnelId(defaultF.id);
                setTargetCommercialStageId(defaultF.stages?.[0]?.id || 'new_lead');
              }
              setIsMoveToLeadModalOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '6px',
              background: selectedClientIds.length > 0 ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
              border: '1px solid rgba(99, 102, 241, 0.3)',
              color: selectedClientIds.length > 0 ? '#6366F1' : 'var(--adm-text-muted, #64748B)',
              fontSize: '0.76rem',
              fontWeight: 700,
              cursor: selectedClientIds.length > 0 ? 'pointer' : 'not-allowed',
              opacity: selectedClientIds.length > 0 ? 1 : 0.5,
            }}
          >
            <ArrowRightLeft size={13} />
            <span>Mover para Lead</span>
          </button>

          <div style={{ height: '18px', width: '1px', background: 'var(--adm-border, #334155)' }} />

          {/* Excluir em Massa */}
          <button
            type="button"
            disabled={selectedClientIds.length === 0}
            onClick={async () => {
              if (selectedClientIds.length === 0) return;
              if (confirm(`Deseja realmente excluir os ${selectedClientIds.length} clientes selecionados? Essa ação não pode ser desfeita.`)) {
                const idsToDelete = [...selectedClientIds];
                setSelectedClientIds([]);
                setIsMultiSelectMode(false);
                await deleteMultipleClients(idsToDelete);
              }
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '6px',
              background: selectedClientIds.length > 0 ? 'rgba(239, 68, 68, 0.12)' : 'transparent',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: selectedClientIds.length > 0 ? '#EF4444' : 'var(--adm-text-muted, #64748B)',
              fontSize: '0.76rem',
              fontWeight: 700,
              cursor: selectedClientIds.length > 0 ? 'pointer' : 'not-allowed',
              opacity: selectedClientIds.length > 0 ? 1 : 0.5,
            }}
          >
            <Trash2 size={13} />
            <span>Excluir</span>
          </button>

          <div style={{ height: '18px', width: '1px', background: 'var(--adm-border, #334155)' }} />

          {/* Cancelar Seleção */}
          <button
            type="button"
            onClick={() => {
              setSelectedClientIds([]);
              setIsMultiSelectMode(false);
            }}
            title="Cancelar seleção"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--adm-text-muted, #94A3B8)',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Modal Mover Clientes para Lead (Funil Comercial) */}
      {isMoveToLeadModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '440px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            overflow: 'hidden',
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 16px',
              borderBottom: '1px solid var(--adm-border)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ArrowRightLeft size={16} color="var(--adm-accent, #6366F1)" />
                <span style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  Mover {selectedClientIds.length} Cliente(s) para Lead
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMoveToLeadModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '0.78rem', color: 'var(--adm-text-body)', margin: 0, lineHeight: 1.45 }}>
                Os contatos selecionados serão transferidos para a base de <strong>Leads Comerciais</strong> com novo código oficial <strong>LEAD-XXXXXX</strong>. Todo o histórico de WhatsApp, anotações e documentos serão preservados integralmente.
              </p>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '5px' }}>
                  Funil Comercial de Destino
                </label>
                <Select
                  value={targetCommercialFunnelId}
                  onChange={(e) => {
                    const fId = e.target.value;
                    setTargetCommercialFunnelId(fId);
                    const selF = funnels.find(f => f.id === fId);
                    setTargetCommercialStageId(selF?.stages?.[0]?.id || 'new_lead');
                  }}
                  className="adm-input"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem' }}
                >
                  {funnels.filter(f => !f.isPostSale && f.category !== 'Pós-Venda').map(f => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </Select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '5px' }}>
                  Etapa Inicial no Comercial
                </label>
                <Select
                  value={targetCommercialStageId}
                  onChange={(e) => setTargetCommercialStageId(e.target.value)}
                  className="adm-input"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem' }}
                >
                  {(funnels.find(f => f.id === targetCommercialFunnelId)?.stages || []).map(st => (
                    <option key={st.id} value={st.id}>{st.name}</option>
                  ))}
                </Select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsMoveToLeadModalOpen(false)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--adm-border)',
                    background: 'transparent',
                    color: 'var(--adm-text-muted)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!targetCommercialFunnelId || isMovingToLead}
                  onClick={handleBulkMoveToLead}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #6366F1, #4F46E5)',
                    color: '#ffffff',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: (!targetCommercialFunnelId || isMovingToLead) ? 'not-allowed' : 'pointer',
                    opacity: (!targetCommercialFunnelId || isMovingToLead) ? 0.6 : 1,
                  }}
                >
                  {isMovingToLead ? 'Transferindo...' : 'Confirmar Migração'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
