import { LiveCallDot } from './calls/CallUI';
import { formatPhone } from '../../utils/phoneFormatter';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Zap, Search, X, MessageSquare, GitBranch, Trash2 } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { pinnedLeadService, type PinnedEntityType, type UserPinnedLead } from '../../services/pinnedLeadService';
import { isCollaboratorAssignedToLead, isManagerLike } from '../../utils/funnelResponsibility';
import { getLeadPendingWaitingTime } from '../../utils/leadSorting';
import type { Client, Lead } from '../../types/admin';
import { toast } from 'sonner';
import { QuickLeadChat } from './QuickLeadChat';
import { useColdLeadSearch } from '../../hooks/useColdLeadSearch';

interface PinnedChatsBarProps {
  onOpenLead: (leadId: string, funnelId?: string) => void;
}

interface PinnedDisplayItem {
  pin?: UserPinnedLead;
  entityType: PinnedEntityType;
  id: string;
  name: string;
  code?: string;
  phone?: string;
  avatarUrl?: string;
  funnelId?: string;
  funnelName?: string;
  lastMessageText?: string;
  unreadCount: number;
  pendingUnread: boolean;
  assignedLabel?: string;
  sourceLead?: Lead;
  sourceClient?: Client;
}

const MAX_VISIBLE_CIRCLES = 8;

const normalizeText = (value?: string | null) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

const canUserPinClient = (client: Client, user: any): boolean => {
  if (!user) return false;
  const uid = user.id;
  if (uid && (client.assignedToId === uid || client.assignedSuccessManagerId === uid)) {
    return true;
  }
  const uname = normalizeText(user.name);
  if (uname) {
    if (
      normalizeText(client.assignedTo) === uname ||
      normalizeText(client.assignedSuccessManagerName) === uname
    ) {
      return true;
    }
  }
  return false;
};

export const PinnedChatsBar: React.FC<PinnedChatsBarProps> = ({ onOpenLead }) => {
  const {
    leads,
    clients,
    collaborators,
    funnels,
    currentUser,
    viewingAsCollaborator,
    scopedMasterId,
    prefetchLeadConversations,
    markLeadAsRead,
  } = useAdminState();
  const { ensureLeads } = useAdminState();
  const effectiveUser = viewingAsCollaborator || currentUser;
  const isManagerOrMaster = Boolean(effectiveUser && isManagerLike(effectiveUser));
  const [pins, setPins] = useState<UserPinnedLead[]>([]);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isGroupOpen, setIsGroupOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  useColdLeadSearch(searchQuery);
  const [activeAlertItemId, setActiveAlertItemId] = useState<string | null>(null);
  const [prefetchedIds, setPrefetchedIds] = useState<Set<string>>(new Set());
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ itemId: string; x: number; y: number } | null>(null);
  // Resposta rápida: pop-up da conversa do lead ancorado no círculo; fecha ao tirar o mouse
  const [quick, setQuick] = useState<{ item: PinnedDisplayItem; leadId: string; anchor: DOMRect } | null>(null);
  const quickCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelQuickClose = () => { if (quickCloseTimer.current) { clearTimeout(quickCloseTimer.current); quickCloseTimer.current = null; } };
  const scheduleQuickClose = () => {
    cancelQuickClose();
    quickCloseTimer.current = setTimeout(() => setQuick(null), 450);
  };
  useEffect(() => () => cancelQuickClose(), []);
  const requestedPrefetchRef = useRef<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  const mId = scopedMasterId || currentUser?.masterId || currentUser?.id || '';
  const uId = currentUser?.id || '';

  const collaboratorIdSet = useMemo(() => {
    const ids = new Set<string>();
    (collaborators || []).forEach(c => {
      if (c?.id) ids.add(c.id);
    });
    if (currentUser?.id) ids.add(currentUser.id);
    if (currentUser?.masterId) ids.add(currentUser.masterId);
    if (effectiveUser?.id) ids.add(effectiveUser.id);
    return ids;
  }, [collaborators, currentUser, effectiveUser]);

  useEffect(() => {
    if (!mId || !uId) return;
    let alive = true;
    const load = () => {
      void pinnedLeadService.listPinned(mId, uId).then(rows => {
        if (alive) setPins(rows);
      });
    };
    load();
    window.addEventListener('f5:pinned-leads-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('f5:pinned-leads-changed', load);
    };
  }, [mId, uId]);

  // fixados que não vieram na carga inicial
  useEffect(() => { void ensureLeads(pins.map(p => p.leadId)); }, [pins, ensureLeads]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsAddOpen(false);
        setIsGroupOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Fecha context menu ao clicar em qualquer lugar
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [ctxMenu]);

  // Pré-carrega atividades recentes das conversas no Acesso Rápido para validar pendência real
  useEffect(() => {
    const leadIdsToFetch = pins
      .filter(p => p.entityType === 'lead' && p.targetId && !requestedPrefetchRef.current.has(p.targetId))
      .map(p => p.targetId);
    if (leadIdsToFetch.length === 0) return;

    leadIdsToFetch.forEach(id => requestedPrefetchRef.current.add(id));
    let cancelled = false;
    void prefetchLeadConversations(leadIdsToFetch, 10).finally(() => {
      if (cancelled) return;
      setPrefetchedIds(prev => {
        const next = new Set(prev);
        leadIdsToFetch.forEach(id => next.add(id));
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [pins, prefetchLeadConversations]);

  const funnelsById = useMemo(() => {
    return new Map((funnels || []).map(f => [f.id, f]));
  }, [funnels]);

  const pinnedItems = useMemo<PinnedDisplayItem[]>(() => {
    const leadsById = new Map((leads || []).map(l => [l.id, l]));
    const clientsById = new Map((clients || []).map(c => [c.id, c]));
    const result: PinnedDisplayItem[] = [];

    for (const pin of pins) {
      if (pin.entityType === 'client' || pin.clientId) {
        const c = clientsById.get(pin.clientId || pin.targetId);
        if (!c) continue;
        if (mId && c.masterId && c.masterId !== mId) continue;
        const linkedLead = c.commercialLeadId ? leadsById.get(c.commercialLeadId) : undefined;
        const unread = linkedLead?.unreadCount || 0;
        const actsLoaded = Boolean(linkedLead && ((linkedLead.activities?.length || 0) > 0 || prefetchedIds.has(linkedLead.id)));
        const hasPending = Boolean(
          linkedLead &&
          unread > 0 &&
          actsLoaded &&
          getLeadPendingWaitingTime(linkedLead, collaboratorIdSet) > 0
        );
        const resolvedFunnelId = c.funnelId || linkedLead?.funnelId;
        result.push({
          pin,
          entityType: 'client',
          id: c.id,
          name: c.payerName || c.name || c.code,
          code: c.code,
          phone: c.payerPhone,
          avatarUrl: c.avatarUrl,
          funnelId: resolvedFunnelId,
          funnelName: resolvedFunnelId ? funnelsById.get(resolvedFunnelId)?.name : undefined,
          lastMessageText: linkedLead?.lastMessageText,
          unreadCount: hasPending ? unread : 0,
          pendingUnread: hasPending,
          assignedLabel: c.assignedSuccessManagerName || c.assignedTo,
          sourceClient: c,
          sourceLead: linkedLead,
        });
        continue;
      }

      const l = leadsById.get(pin.leadId || pin.targetId);
      if (!l) continue;
      if (mId && l.masterId && l.masterId !== mId) continue;
      const unread = l.unreadCount || 0;
      const actsLoaded = Boolean((l.activities?.length || 0) > 0 || prefetchedIds.has(l.id));
      const hasPending = Boolean(
        !l.isRemovedFromFunnel &&
        unread > 0 &&
        actsLoaded &&
        getLeadPendingWaitingTime(l, collaboratorIdSet) > 0
      );
      result.push({
        pin,
        entityType: 'lead',
        id: l.id,
        name: l.name || l.code || l.phone || 'Lead',
        code: l.code,
        phone: l.phone,
        avatarUrl: l.avatarUrl,
        funnelId: l.funnelId,
        funnelName: l.funnelId ? funnelsById.get(l.funnelId)?.name : undefined,
        lastMessageText: l.lastMessageText,
        unreadCount: hasPending ? unread : 0,
        pendingUnread: hasPending,
        assignedLabel: l.assignedTo || l.sdrName,
        sourceLead: l,
      });
    }
    // Conversa com mensagem mais recente primeiro (a ordem acompanha as mensagens que chegam)
    const lastAt = (i: PinnedDisplayItem) => {
      const l = i.sourceLead as any;
      return new Date(l?.lastMessageAt || l?.lastInteractionAt || 0).getTime() || 0;
    };
    return result
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => (lastAt(b.item) - lastAt(a.item)) || (a.idx - b.idx))
      .map(x => x.item);
  }, [pins, leads, clients, mId, prefetchedIds, collaboratorIdSet, funnelsById]);

  // Exibe popup discreto apenas quando algum item do Acesso Rápido tiver mensagem realmente pendente
  useEffect(() => {
    const unreadPinned = pinnedItems.find(item => item.pendingUnread);
    setActiveAlertItemId(unreadPinned ? unreadPinned.id : null);
  }, [pinnedItems]);

  const visiblePinned = pinnedItems.slice(0, MAX_VISIBLE_CIRCLES);
  const overflowPinned = pinnedItems.slice(MAX_VISIBLE_CIRCLES);
  const overflowCount = overflowPinned.length;
  const overflowHasPending = overflowPinned.some(item => item.pendingUnread);

  const selectableItems = useMemo<PinnedDisplayItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const pinnedLeadIds = new Set(pins.filter(p => p.entityType === 'lead' && p.leadId).map(p => p.leadId as string));
    const pinnedClientIds = new Set(pins.filter(p => p.entityType === 'client' && p.clientId).map(p => p.clientId as string));
    const user = effectiveUser || currentUser;

    const leadCandidates: PinnedDisplayItem[] = (leads || [])
      .filter(l => {
        if (!l || !l.id || pinnedLeadIds.has(l.id) || pinnedClientIds.has(l.id)) return false;
        if (l.isRemovedFromFunnel) return false;
        if (mId && l.masterId && l.masterId !== mId) return false;
        if (!isManagerOrMaster && !isCollaboratorAssignedToLead(l, user)) return false;
        if (!q) return true;
        const fName = (l.funnelId ? funnelsById.get(l.funnelId)?.name : '') || '';
        return (
          (l.name || '').toLowerCase().includes(q) ||
          (l.phone || '').includes(q) ||
          (l.code || '').toLowerCase().includes(q) ||
          (l.assignedTo || l.sdrName || '').toLowerCase().includes(q) ||
          fName.toLowerCase().includes(q)
        );
      })
      .map(l => ({
        entityType: 'lead' as const,
        id: l.id,
        name: l.name || l.code || l.phone || 'Lead',
        code: l.code,
        phone: l.phone,
        avatarUrl: l.avatarUrl,
        funnelId: l.funnelId,
        funnelName: l.funnelId ? funnelsById.get(l.funnelId)?.name : undefined,
        lastMessageText: l.lastMessageText,
        unreadCount: 0,
        pendingUnread: false,
        assignedLabel: l.assignedTo || l.sdrName,
        sourceLead: l,
      }));

    const seenLeadClientIds = new Set(leadCandidates.map(i => i.id));
    const clientCandidates: PinnedDisplayItem[] = (clients || [])
      .filter(c => {
        if (!c || !c.id || pinnedClientIds.has(c.id) || pinnedLeadIds.has(c.id)) return false;
        if (seenLeadClientIds.has(c.id)) return false;
        if (mId && c.masterId && c.masterId !== mId) return false;
        if (!isManagerOrMaster && !canUserPinClient(c, user)) return false;
        if (!q) return true;
        const fName = (c.funnelId ? funnelsById.get(c.funnelId)?.name : '') || '';
        return (
          (c.payerName || '').toLowerCase().includes(q) ||
          (c.name || '').toLowerCase().includes(q) ||
          (c.payerPhone || '').includes(q) ||
          (c.code || '').toLowerCase().includes(q) ||
          (c.assignedSuccessManagerName || c.assignedTo || '').toLowerCase().includes(q) ||
          fName.toLowerCase().includes(q)
        );
      })
      .map(c => ({
        entityType: 'client' as const,
        id: c.id,
        name: c.payerName || c.name || c.code,
        code: c.code,
        phone: c.payerPhone,
        avatarUrl: c.avatarUrl,
        funnelId: c.funnelId,
        funnelName: c.funnelId ? funnelsById.get(c.funnelId)?.name : undefined,
        unreadCount: 0,
        pendingUnread: false,
        assignedLabel: c.assignedSuccessManagerName || c.assignedTo,
        sourceClient: c,
      }));

    return [...leadCandidates, ...clientCandidates].slice(0, 24);
  }, [leads, clients, pins, searchQuery, mId, isManagerOrMaster, effectiveUser, currentUser, funnelsById]);

  /** Clique no círculo: abre a resposta rápida (lead com conversa); sem lead vinculado, abre a tela completa */
  const handleQuickOpen = (item: PinnedDisplayItem, el: HTMLElement) => {
    const leadId = item.sourceLead?.id || (item.entityType === 'lead' ? item.id : undefined);
    if (!leadId) { handleOpen(item); return; }
    cancelQuickClose();
    setIsGroupOpen(false);
    setIsAddOpen(false);
    setActiveAlertItemId(null);
    setHoveredItemId(null);
    setQuick(prev => (prev && prev.leadId === leadId ? null : { item, leadId, anchor: el.getBoundingClientRect() }));
  };

  const handleOpen = (item: PinnedDisplayItem) => {
    setQuick(null);
    setIsGroupOpen(false);
    setIsAddOpen(false);
    setActiveAlertItemId(null);

    const targetLeadId = item.sourceLead?.id || (item.entityType === 'lead' ? item.id : undefined);
    if (targetLeadId && (item.sourceLead?.unreadCount || 0) > 0) {
      void markLeadAsRead(targetLeadId);
    }

    onOpenLead(item.id, item.funnelId);
    window.dispatchEvent(new CustomEvent('f5:open-lead-in-workspace', { detail: { leadId: item.id } }));
  };

  const handlePin = async (item: PinnedDisplayItem) => {
    if (!mId || !uId) return;
    const user = effectiveUser || currentUser;
    const allowed = isManagerOrMaster || (
      item.entityType === 'client'
        ? (item.sourceClient ? canUserPinClient(item.sourceClient, user) : false)
        : (item.sourceLead ? isCollaboratorAssignedToLead(item.sourceLead, user) : false)
    );

    if (!allowed) {
      toast.error('Você só pode adicionar ao Acesso Rápido conversas sob sua responsabilidade.');
      return;
    }

    try {
      await pinnedLeadService.pinItem(mId, uId, item.id, item.entityType, pins.length);
      window.dispatchEvent(new CustomEvent('f5:pinned-leads-changed'));
      setIsAddOpen(false);
      setSearchQuery('');
      toast.success(`${item.name || item.code} adicionado ao Acesso Rápido.`);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível adicionar ao Acesso Rápido.');
    }
  };

  const handleUnpin = async (e: React.MouseEvent, item: PinnedDisplayItem) => {
    e.stopPropagation();
    if (!mId || !uId) return;
    await pinnedLeadService.unpinItem(mId, uId, item.id, item.entityType);
    window.dispatchEvent(new CustomEvent('f5:pinned-leads-changed'));
  };

  const getInitials = (name?: string) => {
    const parts = (name || 'C').trim().split(/\s+/).filter(Boolean);
    return parts.slice(0, 2).map(p => p[0].toUpperCase()).join('') || 'C';
  };

  const alertItem = activeAlertItemId ? pinnedItems.find(i => i.id === activeAlertItemId && i.pendingUnread) : null;

  return (
    <div ref={containerRef} style={{ display: 'flex', alignItems: 'center', gap: '6px', position: 'relative' }}>
      {/* Até 8 círculos visíveis no Acesso Rápido */}
      {visiblePinned.map(item => {
        const funnelName = funnels.find(f => f.id === item.funnelId)?.name;
        const isHovered = hoveredItemId === item.id;
        const circleKey = `${item.entityType}:${item.id}`;
        return (
          <div key={circleKey} style={{ position: 'relative' }}>
            <LiveCallDot leadId={item.id} />
            <button
              type="button"
              onClick={(e) => handleQuickOpen(item, e.currentTarget)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({ itemId: item.id, x: e.clientX, y: e.clientY });
                setHoveredItemId(null);
              }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = 'scale(1.08)';
                setHoveredItemId(item.id);
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = 'scale(1)';
                setHoveredItemId(null);
                if (quick) scheduleQuickClose();
              }}
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '50%',
                padding: 0,
                border: item.pendingUnread ? '2px solid #10B981' : '1.5px solid rgba(255,255,255,0.22)',
                background: 'rgba(255,255,255,0.08)',
                color: '#FFFFFF',
                fontSize: '0.68rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                transition: 'transform 0.15s ease',
              }}
            >
              {item.avatarUrl ? (
                <img src={item.avatarUrl} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span>{getInitials(item.name)}</span>
              )}
            </button>
            {item.pendingUnread && (
              <span style={{
                position: 'absolute',
                top: '-3px',
                right: '-3px',
                minWidth: '15px',
                height: '15px',
                borderRadius: '999px',
                background: '#10B981',
                color: '#FFFFFF',
                fontSize: '0.58rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 3px',
                border: '1.5px solid #0B1120',
                pointerEvents: 'none',
              }}>
                {item.unreadCount > 9 ? '9+' : item.unreadCount}
              </span>
            )}
            {/* Tooltip no hover */}
            {isHovered && !isAddOpen && !isGroupOpen && !ctxMenu && !quick && (
              <div
                style={{
                  position: 'absolute',
                  top: '36px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 300,
                  background: 'rgba(15, 23, 42, 0.97)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '8px',
                  padding: '7px 10px',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                  minWidth: '140px',
                }}
              >
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#F8FAFC' }}>{item.name}</span>
                {item.phone && (
                  <span style={{ fontSize: '0.63rem', color: 'rgba(226,232,240,0.7)' }}>{formatPhone(item.phone)}</span>
                )}
                {funnelName && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.60rem', color: '#6366F1', fontWeight: 700 }}>
                    <GitBranch size={9} style={{ flexShrink: 0 }} /> {funnelName}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* A partir do 9º item: dois círculos sobrepostos com contador (+N) em vez de botão Agrupado */}
      {overflowCount > 0 && (
        <button
          type="button"
          onClick={() => { setIsGroupOpen(prev => !prev); setIsAddOpen(false); }}
          title={`Acesso Rápido (${pinnedItems.length} conversas) — clique para ver todas`}
          aria-label={`Ver mais ${overflowCount} conversas no Acesso Rápido`}
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            padding: 0,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            transition: 'transform 0.15s ease',
          }}
          onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.06)'; }}
          onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
        >
          <span style={{
            width: '26px',
            height: '26px',
            borderRadius: '50%',
            background: 'rgba(148, 163, 184, 0.2)',
            border: overflowHasPending ? '1.5px solid #10B981' : '1.5px solid rgba(255,255,255,0.28)',
            color: '#E2E8F0',
            fontSize: '0.58rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            zIndex: 1,
          }}>
            {overflowPinned[0]?.avatarUrl ? (
              <img src={overflowPinned[0].avatarUrl} alt={overflowPinned[0].name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              getInitials(overflowPinned[0]?.name)
            )}
          </span>
          <span style={{
            width: '26px',
            height: '26px',
            borderRadius: '50%',
            marginLeft: '-12px',
            background: '#1E293B',
            border: overflowHasPending ? '2px solid #10B981' : '2px solid #0B1120',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.2)',
            color: '#FFFFFF',
            fontSize: '0.58rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            zIndex: 2,
          }}>
            {overflowPinned[1]?.avatarUrl ? (
              <img src={overflowPinned[1].avatarUrl} alt={overflowPinned[1].name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : overflowPinned[1] ? (
              getInitials(overflowPinned[1].name)
            ) : (
              `+${overflowCount}`
            )}
          </span>
          <span style={{
            position: 'absolute',
            top: '-4px',
            right: '-5px',
            minWidth: '17px',
            height: '15px',
            padding: '0 4px',
            borderRadius: '999px',
            background: overflowHasPending ? '#10B981' : 'var(--brand, #14A9D7)',
            color: '#FFFFFF',
            fontSize: '0.56rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '1.5px solid #0B1120',
            zIndex: 3,
            pointerEvents: 'none',
          }}>
            +{overflowCount}
          </span>
        </button>
      )}

      {/* Botão + discreto para adicionar ao Acesso Rápido */}
      <button
        type="button"
        onClick={() => { setIsAddOpen(prev => !prev); setIsGroupOpen(false); }}
        title={isManagerOrMaster ? 'Acesso Rápido: adicionar lead ou cliente' : 'Acesso Rápido: adicionar conversa sua'}
        style={{
          width: '28px',
          height: '28px',
          borderRadius: '50%',
          border: '1px dashed rgba(255,255,255,0.28)',
          background: isAddOpen ? 'rgba(var(--brand-rgb, 20, 169, 215),0.18)' : 'transparent',
          color: 'rgba(255,255,255,0.75)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
        }}
      >
        <Plus size={13} />
      </button>

      {/* Pop-up discreto de prévia quando há mensagem realmente pendente */}
      {alertItem && !isAddOpen && !isGroupOpen && !quick && (
        <button
          type="button"
          title="Responder aqui"
          onClick={(e) => handleQuickOpen(alertItem, e.currentTarget)}
          style={{
            position: 'absolute',
            top: '38px',
            right: 0,
            zIndex: 90,
            maxWidth: '250px',
            padding: '6px 10px',
            borderRadius: '10px',
            border: '1px solid rgba(16, 185, 129, 0.45)',
            background: 'rgba(15, 23, 42, 0.94)',
            color: '#F8FAFC',
            fontSize: '0.70rem',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <MessageSquare size={12} color="#10B981" style={{ flexShrink: 0 }} />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <strong>{alertItem.name?.split(' ')[0]}:</strong> {alertItem.lastMessageText || 'Nova mensagem'}
          </span>
        </button>
      )}

      {quick && (() => {
        const qLead = (leads || []).find(l => l.id === quick.leadId);
        if (!qLead) return null;
        return (
          <QuickLeadChat
            key={qLead.id}
            lead={qLead}
            anchor={quick.anchor}
            onClose={() => setQuick(null)}
            onOpenFull={() => handleOpen(quick.item)}
            onMouseEnter={cancelQuickClose}
            onMouseLeave={scheduleQuickClose}
          />
        );
      })()}

      {/* Popover + : Buscar e adicionar ao Acesso Rápido */}
      {isAddOpen && (
        <div style={{
          position: 'absolute',
          top: '38px',
          right: 0,
          zIndex: 120,
          width: '330px',
          background: 'var(--adm-bg-card, #0F172A)',
          border: '1px solid var(--adm-border)',
          borderRadius: '12px',
          padding: '10px',
          boxShadow: '0 16px 40px rgba(0,0,0,0.4)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <Zap size={12} color="var(--brand, #14A9D7)" /> Acesso Rápido
            </span>
            <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>
              {isManagerOrMaster ? 'Leads e clientes' : 'Apenas suas conversas'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 8px', height: '32px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
            <Search size={13} color="var(--adm-text-muted)" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar por nome, telefone ou funil..."
              style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--adm-text-title)', fontSize: '0.74rem' }}
            />
          </div>
          <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {selectableItems.length === 0 ? (
              <div style={{ padding: '14px 8px', textAlign: 'center', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                Nenhum lead ou cliente disponível para Acesso Rápido.
              </div>
            ) : selectableItems.map(item => (
              <button
                key={`${item.entityType}:${item.id}`}
                type="button"
                onClick={() => void handlePin(item)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '7px 8px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--adm-text-title)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.name}
                    </span>
                    <span style={{ fontSize: '0.60rem', fontWeight: 700, color: item.entityType === 'client' ? '#10B981' : 'var(--brand, #14A9D7)', flexShrink: 0 }}>
                      {item.entityType === 'client' ? 'Cliente' : 'Lead'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                    {item.funnelName && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        background: 'rgba(99, 102, 241, 0.12)',
                        color: 'var(--adm-accent, #6366F1)',
                        fontSize: '0.60rem',
                        fontWeight: 700,
                        maxWidth: '170px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>
                        <GitBranch size={9} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.funnelName}</span>
                      </span>
                    )}
                    <span style={{ fontSize: '0.63rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {formatPhone(item.phone)}{item.assignedLabel ? ` · ${item.assignedLabel}` : ''}
                    </span>
                  </div>
                </div>
                <Plus size={13} color="var(--brand, #14A9D7)" style={{ flexShrink: 0 }} />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Popover da Pilha de Círculos: Lista completa do Acesso Rápido */}
      {isGroupOpen && (
        <div style={{
          position: 'absolute',
          top: '38px',
          right: 0,
          zIndex: 120,
          width: '320px',
          background: 'var(--adm-bg-card, #0F172A)',
          border: '1px solid var(--adm-border)',
          borderRadius: '12px',
          padding: '10px',
          boxShadow: '0 16px 40px rgba(0,0,0,0.4)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', paddingBottom: '4px', borderBottom: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Zap size={12} color="var(--brand, #14A9D7)" /> Acesso Rápido ({pinnedItems.length})
          </div>
          <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {pinnedItems.map(item => (
              <div
                key={`${item.entityType}:${item.id}`}
                onClick={() => handleOpen(item)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '6px 8px',
                  borderRadius: '8px',
                  background: 'var(--adm-bg-input)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.name}
                    </span>
                    {item.funnelName && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        background: 'rgba(99, 102, 241, 0.12)',
                        color: 'var(--adm-accent, #6366F1)',
                        fontSize: '0.58rem',
                        fontWeight: 700,
                        flexShrink: 0,
                        maxWidth: '125px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>
                        <GitBranch size={9} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.funnelName}</span>
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.lastMessageText || item.phone || (item.entityType === 'client' ? 'Cliente' : 'Lead')}
                  </span>
                </div>
                {item.pendingUnread && (
                  <span style={{ fontSize: '0.62rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#10B981', color: '#fff' }}>
                    {item.unreadCount}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => void handleUnpin(e, item)}
                  title="Remover do Acesso Rápido"
                  style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: '2px', display: 'flex' }}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mini-menu de contexto (right-click em círculo) */}
      {ctxMenu && (() => {
        const ctxItem = pinnedItems.find(i => i.id === ctxMenu.itemId);
        if (!ctxItem) return null;
        return (
          <div
            onMouseDown={e => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: ctxMenu.y,
              left: Math.min(ctxMenu.x, window.innerWidth - 200),
              zIndex: 9999,
              background: 'rgba(15, 23, 42, 0.98)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '8px',
              padding: '4px 0',
              boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
              minWidth: '190px',
            }}
          >
            <button
              type="button"
              onClick={async () => {
                setCtxMenu(null);
                if (!mId || !uId) return;
                await pinnedLeadService.unpinItem(mId, uId, ctxItem.id, ctxItem.entityType);
                window.dispatchEvent(new CustomEvent('f5:pinned-leads-changed'));
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '100%',
                padding: '8px 12px',
                background: 'transparent',
                border: 'none',
                color: '#F87171',
                fontSize: '0.74rem',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(248,113,113,0.10)'; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; }}
            >
              <Trash2 size={13} style={{ flexShrink: 0 }} />
              Remover do Acesso Rápido
            </button>
          </div>
        );
      })()}
    </div>
  );
};
