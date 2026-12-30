import { isUserDirector, collaboratorsOfVenues } from '../../utils/accessPermissions';
import { Select } from '../ui';
import { useJobRoleCatalog } from '../../hooks/useJobRoleCatalog';
import { animateList } from '../../utils/animateList';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Users, Crown, ShieldCheck, PhoneCall, Handshake,
  Building2, Sparkles, Compass, KeyRound, MessageSquare
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { canTeamChatReach, teamChatStore } from '../../services/teamChatStore';
import { AdminCollabInviteModal } from './AdminCollabInviteModal';
import type { Collaborator } from '../../types/admin';


const HIERARCHY_ORDER: Record<string, number> = {
  master: 1,
  dev: 1,
  admin: 2,
  closer: 3,
  sdr: 4,
  pos_venda: 5,
  crm: 6,
};

export const AdminTeamView: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { collaborators, venues, currentUser, activeVenueId } = useAdminState();
  const meCollab = useMemo(() => collaborators.find(c => c.id === currentUser?.id), [collaborators, currentUser?.id]);
  const { titleOf: roleTitleOf } = useJobRoleCatalog(currentUser?.masterId || currentUser?.id);
  const [selectedVenueFilter, setSelectedVenueFilter] = useState<string>(activeVenueId || 'all');
  // trocar o negócio no topo vale na hora para a lista
  useEffect(() => { setSelectedVenueFilter(activeVenueId || 'all'); }, [activeVenueId]);
  const [collabForInviteModal, setCollabForInviteModal] = useState<Collaborator | null>(null);

  const isMasterOrManager = isUserDirector(currentUser) || currentUser?.role === 'admin' || currentUser?.role === 'gerencia';

  // Filter and sort collaborators by strict hierarchy
  const sortedCollaborators = useMemo(() => {
    return collaborators
      .filter(c => {
        if (!c.active) return false;
        // Colaboradores sem primeiro acesso realizado não devem aparecer no diretório de Equipe
        const isPendingFirstAccess = c.role !== 'master' && (Boolean(c.isFirstAccess) || (!c.activatedAt && !c.lastLoginAt));
        if (isPendingFirstAccess) return false;

        if (selectedVenueFilter === 'all') return true;
        if (c.role === 'master') return true;
        return collaboratorsOfVenues([c], selectedVenueFilter).length > 0;
      })
      .sort((a, b) => {
        const rankA = HIERARCHY_ORDER[a.role] ?? 99;
        const rankB = HIERARCHY_ORDER[b.role] ?? 99;
        if (rankA !== rankB) return rankA - rankB;
        return a.name.localeCompare(b.name);
      });
  }, [collaborators, selectedVenueFilter]);

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'master':
      case 'dev':
        return { label: 'Diretoria / Master', bg: 'rgba(212, 175, 55, 0.15)', color: '#D4AF37', border: 'rgba(212, 175, 55, 0.35)', icon: Crown };
      case 'admin':
        return { label: 'Gerente Geral', bg: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)', color: 'var(--brand-light, #60A5FA)', border: 'rgba(var(--brand-rgb, 59, 130, 246), 0.35)', icon: ShieldCheck };
      case 'closer':
        return { label: 'Closer (Fechamento)', bg: 'rgba(16, 185, 129, 0.15)', color: '#10B981', border: 'rgba(16, 185, 129, 0.35)', icon: Handshake };
      case 'sdr':
        return { label: 'SDR (Qualificação)', bg: 'rgba(139, 92, 246, 0.15)', color: '#A78BFA', border: 'rgba(139, 92, 246, 0.35)', icon: PhoneCall };
      case 'pos_venda':
        return { label: 'Pós-Venda & Sucesso', bg: 'rgba(6, 182, 212, 0.15)', color: '#22D3EE', border: 'rgba(6, 182, 212, 0.35)', icon: Sparkles };
      case 'crm':
        return { label: 'Gestor de CRM', bg: 'rgba(245, 158, 11, 0.15)', color: '#FBBF24', border: 'rgba(245, 158, 11, 0.35)', icon: Compass };
      default:
        return { label: 'Colaborador', bg: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)', border: 'var(--adm-border)', icon: Users };
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '20px',
      padding: '24px 32px 60px 32px',
      width: '100%',
      boxSizing: 'border-box',
      animation: 'fadeIn 0.25s ease-out',
      fontFamily: "'Inter', sans-serif",
    }}>
      {/* Cabeçalho interno da seção de Equipe */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {!embedded && <h1 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Equipe</h1>}
          <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--brand, #14A9D7)', background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)', border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)', padding: '3px 10px', borderRadius: '20px', whiteSpace: 'nowrap' }}>
            {sortedCollaborators.length} membros
          </span>
        </div>
        {venues.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Building2 size={15} color="var(--adm-text-muted)" />
            <Select
              value={selectedVenueFilter}
              onChange={(e) => setSelectedVenueFilter(e.target.value)}
              style={{
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                color: 'var(--adm-text-title)',
                borderRadius: '10px',
                padding: '7px 12px',
                fontSize: '0.8rem',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="all">{'Todos os negócios'}</option>
              {venues.map(v => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Grid of Clean Cards (5 per row on desktop) */}
      <div ref={animateList} style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
        gap: '16px',
      }}>
        {sortedCollaborators.length === 0 && (
          <div style={{ gridColumn: '1 / -1', padding: '40px 16px', textAlign: 'center', color: 'var(--adm-text-muted)', border: '1px dashed var(--adm-border)', borderRadius: '14px', fontSize: '0.84rem', fontWeight: 600 }}>
            Nenhum membro da equipe encontrado para este filtro.
          </div>
        )}
        {sortedCollaborators.map(collab => {
          const isMe = Boolean(currentUser && (collab.id === currentUser.id || collab.email === currentUser.email));
          const roleConfig = getRoleBadge(collab.role);

          const assignedVenues = (collab.venueIds || [])
            .map(id => venues.find(v => v.id === id)?.name)
            .filter(Boolean);
          // Quem está em todas as unidades da conta (ou é Master) aparece com uma etiqueta só
          const hasAllVenues = collab.role === 'master'
            || (venues.length > 1 && venues.every(v => (collab.venueIds || []).includes(v.id)));
          const venueTags = hasAllVenues ? ['Todos os negócios'] : assignedVenues;

          return (
            <div
              key={collab.id}
              style={{
                background: isMe ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)',
                border: isMe ? '1.5px solid var(--adm-accent)' : '1px solid var(--adm-border)',
                borderRadius: '16px',
                padding: '20px 16px 16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                justifyContent: 'center',
                gap: '10px',
                minHeight: '250px',
                boxSizing: 'border-box',
                position: 'relative',
                boxShadow: isMe ? '0 4px 16px rgba(var(--brand-rgb, 20, 169, 215), 0.15)' : '0 2px 8px rgba(0,0,0,0.06)',
                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,0.12)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = isMe ? '0 4px 16px rgba(var(--brand-rgb, 20, 169, 215), 0.15)' : '0 2px 8px rgba(0,0,0,0.06)';
              }}
            >
              {/* Conversar no chat da equipe */}
              {!isMe && canTeamChatReach(meCollab, collab) && (
                <button
                  type="button"
                  onClick={() => teamChatStore.requestOpen({ collaboratorId: collab.id })}
                  title={`Enviar mensagem para ${collab.name}`}
                  aria-label={`Enviar mensagem para ${collab.name}`}
                  style={{
                    position: 'absolute',
                    top: '10px',
                    right: '10px',
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--adm-accent-bg)',
                    border: '1px solid var(--adm-accent)',
                    color: 'var(--adm-accent)',
                    cursor: 'pointer',
                    transition: 'transform 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.08)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
                >
                  <MessageSquare size={15} />
                </button>
              )}

              {/* "Você" Indicator */}
              {isMe && (
                <div style={{
                  position: 'absolute',
                  top: '8px',
                  right: '8px',
                  background: 'var(--adm-accent)',
                  color: 'var(--brand-on, #fff)',
                  fontSize: '0.58rem',
                  fontWeight: 800,
                  padding: '2px 6px',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}>
                  <Sparkles size={9} />
                  <span>Você</span>
                </div>
              )}

              {/* Photo / Avatar */}
              <div style={{ position: 'relative' }}>
                {collab.avatarUrl ? (
                  <img loading="lazy" decoding="async"
                    src={collab.avatarUrl}
                    alt={collab.name}
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '50%',
                      objectFit: 'cover',
                      border: isMe ? '2.5px solid var(--adm-accent)' : '2px solid var(--adm-border)',
                      display: 'block',
                    }}
                  />
                ) : (
                  <div style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 20, 169, 215), 0.2) 0%, rgba(var(--brand-rgb, 20, 169, 215), 0.05) 100%)',
                    border: isMe ? '2.5px solid var(--adm-accent)' : '2px solid var(--adm-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--adm-accent)',
                    fontWeight: 900,
                    fontSize: '1.2rem',
                    fontFamily: "'Cinzel', serif",
                  }}>
                    {collab.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>

              {/* Name & Custom Job */}
              <div style={{ width: '100%', minWidth: 0 }}>
                <div style={{
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  color: 'var(--adm-text-title)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}>
                  {collab.name}
                </div>

                <div style={{
                  fontSize: '0.74rem',
                  color: roleTitleOf(collab) ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  marginTop: '2px',
                }} title={roleTitleOf(collab) ? undefined : 'Cargo não cadastrado. Exibindo nível de acesso.'}>
                  {roleTitleOf(collab) || roleConfig.label}
                </div>
              </div>

              {/* Negócios: uma etiqueta por linha (rola se passar do card) */}
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
                width: '100%',
              }}>
                {venueTags.map(name => (
                  <span key={name} style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    maxWidth: '100%',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    color: 'var(--adm-text-muted)',
                    fontSize: '0.66rem',
                    fontWeight: 600,
                    boxSizing: 'border-box',
                  }}>
                    <Building2 size={10} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
                  </span>
                ))}
              </div>

              {/* Link de entrada (primeiro acesso); sem conteúdo não ocupa espaço no card */}
              <div style={{ display: 'contents' }}>
                {isMasterOrManager && collab.role !== 'master' && Boolean(collab.isFirstAccess) && !collab.activatedAt && !collab.lastLoginAt && (
                  <button
                    type="button"
                    onClick={() => setCollabForInviteModal(collab)}
                    title="Gerar / Copiar Link de Entrada (Primeiro Acesso) do colaborador"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      width: '100%',
                      padding: '5px 8px',
                      borderRadius: '8px',
                      background: 'rgba(212, 175, 55, 0.12)',
                      border: '1px solid rgba(212, 175, 55, 0.35)',
                      color: 'var(--adm-gold, #D4AF37)',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      boxSizing: 'border-box',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'rgba(212, 175, 55, 0.22)';
                      e.currentTarget.style.borderColor = 'var(--adm-gold, #D4AF37)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'rgba(212, 175, 55, 0.12)';
                      e.currentTarget.style.borderColor = 'rgba(212, 175, 55, 0.35)';
                    }}
                  >
                    <KeyRound size={11} />
                    <span>Link de Entrada</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {
        collabForInviteModal && (
          <AdminCollabInviteModal
            isOpen={Boolean(collabForInviteModal)}
            collaborator={collabForInviteModal}
            isNewUser={Boolean(collabForInviteModal.isFirstAccess)}
            onClose={() => setCollabForInviteModal(null)}
          />
        )
      }
    </div >
  );
};
