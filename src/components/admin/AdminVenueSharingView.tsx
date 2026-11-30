import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeftRight, History, Link2, Loader2, Lock, X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { HeaderActions } from './HeaderActions';
import { Select } from '../ui';
import {
  SHARE_RESOURCES,
  SHARE_RESOURCE_DEPS,
  SHARE_RESOURCE_LABELS,
  venueSharingService,
  type VenueSharingResult,
} from '../../services/venueSharingService';
import type { ShareResource, VenueShareChange } from '../../types/admin';

interface AdminVenueSharingViewProps {
  headerSwitcher?: React.ReactNode;
  /** Embutida em outra tela (Minha conta): sem cabeçalho próprio e sem margem externa. */
  embedded?: boolean;
}

interface PendingChange {
  venueId: string;
  resource: ShareResource;
  targetVenueId: string | null;
  preview: VenueSharingResult;
}

const ISOLATED = 'isolated';

/**
 * Integração entre unidades (exclusivo do Master).
 * Cada unidade é independente por padrão; aqui o Master libera, por tipo de dado, o que cada unidade compartilha
 * com as outras do MESMO Master. A validação (permissão, dependências, mesmo Master) é feita no banco (set_venue_sharing).
 */
export const AdminVenueSharingView: React.FC<AdminVenueSharingViewProps> = ({ headerSwitcher, embedded = false }) => {
  const { currentUser, venues, scopedMasterId, venueShareMembership, refreshVenueSharing } = useAdminState();
  const canManage = Boolean(currentUser?.isDev || currentUser?.role === 'master');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [applying, setApplying] = useState(false);
  const [changes, setChanges] = useState<VenueShareChange[]>([]);

  const venueName = useCallback((id: string) => venues.find(v => v.id === id)?.name || 'Unidade', [venues]);

  const groupOf = useCallback(
    (venueId: string, resource: ShareResource) =>
      venueShareMembership.find(m => m.venueId === venueId && m.resource === resource)?.groupId || null,
    [venueShareMembership]
  );

  const groupVenues = useCallback(
    (groupId: string | null, resource: ShareResource) =>
      groupId ? venueShareMembership.filter(m => m.groupId === groupId && m.resource === resource).map(m => m.venueId) : [],
    [venueShareMembership]
  );

  const loadChanges = useCallback(async () => {
    if (!scopedMasterId || !canManage) return;
    setChanges(await venueSharingService.getChanges(scopedMasterId, 15));
  }, [scopedMasterId, canManage]);

  useEffect(() => { void loadChanges(); }, [loadChanges]);

  // Grupos de cada recurso, para montar as opções "Compartilhar com ..."
  const groupsByResource = useMemo(() => {
    const out = {} as Record<ShareResource, Array<{ groupId: string; venueIds: string[] }>>;
    for (const r of SHARE_RESOURCES) {
      const ids = Array.from(new Set(venueShareMembership.filter(m => m.resource === r).map(m => m.groupId)));
      out[r] = ids.map(gid => ({ groupId: gid, venueIds: groupVenues(gid, r) }));
    }
    return out;
  }, [venueShareMembership, groupVenues]);

  /** Dependências faltando para a unidade entrar no grupo informado. */
  const missingDeps = useCallback((venueId: string, resource: ShareResource, targetGroupVenues: string[]): ShareResource[] => {
    const target = targetGroupVenues[0];
    if (!target) return [];
    return SHARE_RESOURCE_DEPS[resource].filter(dep => groupOf(venueId, dep) !== groupOf(target, dep));
  }, [groupOf]);

  const requestChange = async (venueId: string, resource: ShareResource, value: string) => {
    const currentGroup = groupOf(venueId, resource);
    const isIsolatedNow = groupVenues(currentGroup, resource).length <= 1;
    if (value === ISOLATED && isIsolatedNow) return;
    const targetGroup = value.startsWith('group:') ? value.slice(6) : null;
    if (targetGroup && targetGroup === currentGroup) return;
    const targetVenueId = targetGroup ? groupVenues(targetGroup, resource)[0] || null : null;

    const key = `${venueId}:${resource}`;
    setBusyKey(key);
    try {
      const preview = await venueSharingService.setSharing(venueId, resource, targetVenueId, true);
      if (preview.blocked_by) {
        toast.warning(`Libere ${SHARE_RESOURCE_LABELS[preview.blocked_by].label} entre estas unidades primeiro.`);
        return;
      }
      if (preview.noop) return;
      setPending({ venueId, resource, targetVenueId, preview });
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível calcular a mudança.');
    } finally {
      setBusyKey(null);
    }
  };

  const confirmChange = async () => {
    if (!pending) return;
    setApplying(true);
    try {
      const res = await venueSharingService.setSharing(pending.venueId, pending.resource, pending.targetVenueId, false);
      if (res.blocked_by) {
        toast.warning(`Libere ${SHARE_RESOURCE_LABELS[res.blocked_by].label} entre estas unidades primeiro.`);
      } else {
        toast.success(pending.targetVenueId ? 'Integração liberada.' : 'Unidade isolada.');
      }
      setPending(null);
      await refreshVenueSharing();
      await loadChanges();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível aplicar a mudança.');
    } finally {
      setApplying(false);
    }
  };

  const cardStyle: React.CSSProperties = {
    background: 'var(--adm-bg-card)',
    border: '1px solid var(--adm-border)',
    borderRadius: '14px',
    padding: '18px',
  };

  const header = embedded || !headerSwitcher ? null : (
    <HeaderActions>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>{headerSwitcher}</div>
    </HeaderActions>
  );
  const outerPadding = embedded ? 0 : '24px';

  if (!canManage) {
    return (
      <div style={{ padding: outerPadding }}>
        {header}
        <div style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--adm-text-muted)' }}>
          <Lock size={18} />
          <span>Somente o Master pode definir a integração entre unidades.</span>
        </div>
      </div>
    );
  }

  const summaryLines = (p: PendingChange): string[] => {
    const lines: string[] = [];
    const r = p.preview;
    const label = SHARE_RESOURCE_LABELS[p.resource].label;
    if (p.targetVenueId) {
      const together = groupVenues(groupOf(p.targetVenueId, p.resource), p.resource).map(venueName);
      lines.push(`${venueName(p.venueId)} passa a integrar ${label} com: ${together.join(', ')}.`);
      if (p.resource === 'contacts') {
        if (r.merge) lines.push(`${r.merge} contato(s) com o mesmo telefone ou CPF serão unificados (os campos vazios são completados).`);
        if (r.move) lines.push(`${r.move} contato(s) passam a ser vistos pelas unidades do grupo.`);
      }
    } else {
      lines.push(`${venueName(p.venueId)} deixa de integrar ${label}.`);
      if (p.resource === 'contacts' && r.split) {
        lines.push(`${r.split} contato(s) usados por esta unidade serão separados. Quem já tinha o contato antes fica com a ficha completa; a outra unidade recebe só nome e telefone.`);
      }
      if (r.cascade && r.cascade.length > 0) {
        lines.push(`Também deixam de ser integrados (dependem de ${label}): ${r.cascade.map(c => SHARE_RESOURCE_LABELS[c].label).join(', ')}.`);
      }
    }
    return lines;
  };

  return (
    <div style={{ padding: outerPadding, display: 'flex', flexDirection: 'column', gap: '18px', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      {header}

      {!embedded && <div style={{ ...cardStyle, display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
        <ArrowLeftRight size={20} color="var(--adm-accent)" style={{ flexShrink: 0, marginTop: '2px' }} />
        <div>
          <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '4px' }}>Integração entre unidades</div>
          <div style={{ fontSize: '0.84rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>
            Por padrão cada unidade é independente: contatos, clientes, fornecedores, contratos e conexões ficam só nela.
            Libere aqui o que cada unidade integra com as outras. Alguns itens dependem de outros
            (por exemplo, Conexões só podem ser integradas entre unidades que já integram Contatos).
            Toda mudança fica registrada no histórico abaixo.
          </div>
        </div>
      </div>}

      {venueShareMembership.length === 0 && (
        <div style={{ ...cardStyle, fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>
          A integração ainda não foi ativada neste banco de dados.
        </div>
      )}

      {/* Um cartão por tipo de dado, na ordem em que precisam ser liberados */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {SHARE_RESOURCES.map((r, idx) => {
          const deps = SHARE_RESOURCE_DEPS[r];
          const rows = venues.map(v => {
            const myGroup = groupOf(v.id, r);
            const together = groupVenues(myGroup, r).filter(id => id !== v.id);
            const isShared = together.length > 0 && Boolean(myGroup);
            const candidates = groupsByResource[r]
              .filter(g => g.venueIds.some(id => id !== v.id))
              .map(g => {
                const others = g.venueIds.filter(id => id !== v.id);
                return { groupId: g.groupId, others, missing: g.groupId === myGroup ? [] : missingDeps(v.id, r, others) };
              });
            const available = candidates.filter(c => c.missing.length === 0);
            const missingAll = Array.from(new Set(candidates.flatMap(c => c.missing)));
            return { v, myGroup, together, isShared, available, missingAll, locked: !isShared && available.length === 0 };
          });
          const allLocked = rows.length > 0 && rows.every(x => x.locked);
          const lockedDeps = Array.from(new Set(rows.flatMap(x => x.missingAll)));
          const integratedGroups = Array.from(new Set(rows.filter(x => x.isShared).map(x => x.myGroup as string)));
          const groupColor = (gid: string | null) => {
            const palette = ['#14A9D7', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899'];
            const i = gid ? integratedGroups.indexOf(gid) : -1;
            return i >= 0 ? palette[i % palette.length] : 'var(--adm-text-muted)';
          };
          return (
            <div key={r} style={{ ...cardStyle, padding: 0, opacity: allLocked ? 0.75 : 1, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', padding: '16px 18px', borderBottom: '1px solid var(--adm-border)' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', minWidth: 0 }}>
                  <div style={{ width: 30, height: 30, borderRadius: '9px', background: allLocked ? 'var(--adm-bg-input)' : 'var(--adm-accent-bg)', color: allLocked ? 'var(--adm-text-muted)' : 'var(--adm-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.8rem', flexShrink: 0 }}>
                    {allLocked ? <Lock size={14} /> : idx + 1}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{SHARE_RESOURCE_LABELS[r].label}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', marginTop: '2px', lineHeight: 1.45 }}>{SHARE_RESOURCE_LABELS[r].description}</div>
                    {deps.length > 0 && (
                      <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginTop: '4px', fontWeight: 600 }}>
                        Depende de {deps.map(d => SHARE_RESOURCE_LABELS[d].label).join(', ')}
                      </div>
                    )}
                  </div>
                </div>
                <span style={{
                  flexShrink: 0, fontSize: '0.7rem', fontWeight: 800, padding: '4px 10px', borderRadius: 999, whiteSpace: 'nowrap',
                  background: allLocked ? 'var(--adm-bg-input)' : integratedGroups.length > 0 ? 'rgba(16,185,129,0.12)' : 'var(--adm-bg-input)',
                  color: allLocked ? 'var(--adm-text-muted)' : integratedGroups.length > 0 ? '#059669' : 'var(--adm-text-muted)',
                  display: 'inline-flex', alignItems: 'center', gap: '5px',
                }}>
                  {allLocked
                    ? <><Lock size={11} /> {lockedDeps.length > 0 ? `Libere ${lockedDeps.map(d => SHARE_RESOURCE_LABELS[d].label).join(', ')} primeiro` : 'Precisa de 2 ou mais unidades'}</>
                    : integratedGroups.length > 0
                      ? <><Link2 size={11} /> {integratedGroups.length === 1 ? '1 integração ativa' : `${integratedGroups.length} integrações ativas`}</>
                      : 'Todas isoladas'}
                </span>
              </div>

              {!allLocked && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px', padding: '14px 18px' }}>
                  {rows.map(({ v, myGroup, together, isShared, available, missingAll, locked }) => {
                    const key = `${v.id}:${r}`;
                    const color = groupColor(isShared ? myGroup : null);
                    return (
                      <div key={v.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', borderRadius: '12px', border: `1px solid ${isShared ? color : 'var(--adm-border)'}`, background: 'var(--adm-bg-input)', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <span style={{ width: 8, height: 8, borderRadius: '50%', background: isShared ? color : 'var(--adm-border)', flexShrink: 0 }} />
                          <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={v.name}>{v.name}</span>
                          {busyKey === key && <Loader2 size={13} className="animate-spin" color="var(--adm-accent)" style={{ marginLeft: 'auto', flexShrink: 0 }} />}
                        </div>
                        {locked ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                            <Lock size={12} /> {missingAll.length > 0 ? `Libere ${missingAll.map(d => SHARE_RESOURCE_LABELS[d].label).join(', ')} primeiro` : 'Sem outra unidade disponível'}
                          </div>
                        ) : (
                          <Select
                            className="adm-input"
                            value={isShared ? `group:${myGroup}` : ISOLATED}
                            disabled={Boolean(busyKey) || venueShareMembership.length === 0}
                            onChange={e => void requestChange(v.id, r, e.target.value)}
                            style={{ width: '100%' }}
                            aria-label={`${SHARE_RESOURCE_LABELS[r].label} de ${v.name}`}
                          >
                            <option value={ISOLATED}>Isolada (só esta unidade)</option>
                            {available.map(c => (
                              <option key={c.groupId} value={`group:${c.groupId}`}>{`Integrar com ${c.others.map(venueName).join(', ')}`}</option>
                            ))}
                          </Select>
                        )}
                        {isShared && (
                          <div style={{ fontSize: '0.7rem', color, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={together.map(venueName).join(', ')}>
                            Integrada com {together.map(venueName).join(', ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '10px' }}>
          <History size={16} color="var(--adm-accent)" />
          <span>Histórico</span>
        </div>
        {changes.length === 0 ? (
          <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Nenhuma mudança registrada.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {changes.map(c => (
              <div key={c.id} style={{ display: 'flex', gap: '10px', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>
                <span style={{ minWidth: '128px' }}>{new Date(c.changedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                <span style={{ color: 'var(--adm-text-title)', fontWeight: 700 }}>{venueName(c.venueId)}</span>
                <span>
                  {c.action === 'share' ? 'passou a integrar' : c.action === 'isolate_cascade' ? 'deixou de integrar (em cascata)' : 'deixou de integrar'}{' '}
                  {SHARE_RESOURCE_LABELS[c.resource as ShareResource]?.label || c.resource}
                  {c.affectedCount > 0 ? ` (${c.affectedCount} contato(s) afetado(s))` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {pending && createPortal(
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={() => { if (!applying) setPending(null); }}
        >
          <div style={{ ...cardStyle, maxWidth: '520px', width: '100%' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                <AlertTriangle size={18} color="var(--adm-accent)" />
                <span>Confirmar mudança</span>
              </div>
              <button type="button" onClick={() => setPending(null)} disabled={applying} style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }} aria-label="Fechar">
                <X size={18} />
              </button>
            </div>
            <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.84rem', color: 'var(--adm-text-title)', lineHeight: 1.5 }}>
              {summaryLines(pending).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '18px' }}>
              <button type="button" className="adm-btn-secondary" onClick={() => setPending(null)} disabled={applying} style={{ height: '36px', padding: '0 16px', borderRadius: '10px', fontWeight: 700 }}>
                Cancelar
              </button>
              <button type="button" className="adm-btn-primary" onClick={() => void confirmChange()} disabled={applying} style={{ height: '36px', padding: '0 16px', borderRadius: '10px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                {applying && <Loader2 size={14} className="animate-spin" />}
                <span>Confirmar</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
