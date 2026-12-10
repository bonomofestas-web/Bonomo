// Abas de visualização do Kanban + editor (criar, editar, excluir, duplicar). Mesmo componente no comercial e no pós-venda.
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Copy, Eye, Loader2, Pencil, Plus, Star, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select, DateRangeField } from '../../ui';
import { ALL_STAGES_VIEW, type FunnelViewsState } from './useFunnelViews';
import { COMMITMENT_FILTER_OPTIONS, VIEW_PERIOD_OPTIONS, VIEW_SORT_OPTIONS, cleanViewFilters, viewFiltersOf, type ViewFilters } from './viewFilters';

export interface ViewStageOption { id: string; title: string; color?: string }

interface Draft { id?: string; name: string; stageIds: string[]; visibility: 'private' | 'shared'; isDefault: boolean; filters: ViewFilters }

export const FunnelViewTabs: React.FC<{ state: FunnelViewsState; stages: ViewStageOption[]; right?: React.ReactNode; collaborators?: { id: string; name: string }[]; withFilters?: boolean }> = ({ state, stages, right, collaborators = [], withFilters = false }) => {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const { views, activeId, setActive, canShare, userId } = state;

  const openNew = () => setDraft({ name: '', stageIds: stages.map(s => s.id), visibility: 'private', isDefault: false, filters: {} });
  const openEdit = (id: string, duplicate = false) => {
    const v = views.find(x => x.id === id);
    if (!v) return;
    const ids = v.stageIds.filter(s => stages.some(st => st.id === s));
    setDraft({ id: duplicate ? undefined : v.id, name: duplicate ? `${v.name} (cópia)` : v.name, stageIds: ids.length ? ids : stages.map(s => s.id), visibility: duplicate ? 'private' : v.visibility, isDefault: duplicate ? false : v.isDefault , filters: viewFiltersOf(v)});
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) { toast.error('Dê um nome à visualização.'); return; }
    if (!draft.stageIds.length) { toast.error('Escolha pelo menos uma etapa.'); return; }
    setSaving(true);
    try { await state.save({ ...draft, filters: cleanViewFilters(draft.filters) }); toast.success('Visualização salva.'); setDraft(null); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
    finally { setSaving(false); }
  };

  const tab = (id: string, label: React.ReactNode, extra?: React.ReactNode) => {
    const sel = activeId === id;
    return (
      <button key={id} type="button" onClick={() => setActive(id)} style={{
        display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 16px', borderRadius: 10, cursor: 'pointer', whiteSpace: 'nowrap',
        fontSize: '0.8rem', fontWeight: sel ? 800 : 600, border: `1px solid ${sel ? 'var(--adm-accent)' : 'transparent'}`,
        background: sel ? 'var(--adm-accent-bg)' : 'transparent', color: sel ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
      }}>{label}{extra}</button>
    );
  };
  const btn: React.CSSProperties = { width: 26, height: 26, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer' };
  const setFilter = (patch: Partial<ViewFilters>) => setDraft(d => (d ? { ...d, filters: { ...d.filters, ...patch } } : d));
  const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-text-muted)' };
  const list = draft ? [...draft.stageIds.map(id => stages.find(s => s.id === id)).filter(Boolean) as ViewStageOption[], ...stages.filter(s => !draft.stageIds.includes(s.id))] : [];
  const active = views.find(v => v.id === activeId);
  const isMine = active && active.ownerId === userId;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', flexShrink: 0, borderBottom: '1px solid var(--adm-border)', overflowX: 'auto' }}>
      <Eye size={13} color="var(--adm-text-muted)" style={{ flexShrink: 0, marginRight: 2 }} />
      {tab(ALL_STAGES_VIEW, 'Todas as etapas')}
      {views.map(v => tab(v.id, v.name, (
        <>
          {v.isDefault && <Star size={10} />}
          {v.visibility === 'shared'
            ? <span title="Visível para a equipe do funil" style={{ display: 'inline-flex' }}><Users size={10} /></span>
            : <span style={{ fontSize: '0.6rem', fontWeight: 700, opacity: 0.7 }}>só eu</span>}
        </>
      )))}
      <button type="button" onClick={openNew} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 10, border: '1px dashed var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <Plus size={12} /> Nova visualização
      </button>
      {right && <div style={{ marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 14 }}>{right}</div>}
      {active && (
        <div style={{ marginLeft: right ? 8 : 'auto', display: 'flex', gap: 4, flexShrink: 0 }}>
          <button type="button" title="Duplicar como minha" onClick={() => openEdit(active.id, true)} style={btn}><Copy size={12} /></button>
          {isMine && <button type="button" title="Editar visualização" onClick={() => openEdit(active.id)} style={btn}><Pencil size={12} /></button>}
        </div>
      )}

      {draft && (
        <div onClick={() => setDraft(null)} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 440, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{draft.id ? 'Editar visualização' : 'Nova visualização'}</span>
              <button type="button" aria-label="Fechar" onClick={() => setDraft(null)} style={btn}><X size={14} /></button>
            </div>
            <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Nome (ex.: Só negociação)" maxLength={40}
              style={{ padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.88rem', fontFamily: 'inherit', outline: 'none' }} />

            <div>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', marginBottom: 6 }}>Etapas visíveis e ordem</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {list.map(st => {
                  const on = draft.stageIds.includes(st.id);
                  const idx = draft.stageIds.indexOf(st.id);
                  const toggle = () => setDraft({ ...draft, stageIds: on ? draft.stageIds.filter(x => x !== st.id) : [...draft.stageIds, st.id] });
                  const move = (dir: -1 | 1) => { const n = [...draft.stageIds]; const j = idx + dir; if (j < 0 || j >= n.length) return; [n[idx], n[j]] = [n[j], n[idx]]; setDraft({ ...draft, stageIds: n }); };
                  return (
                    <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 10, border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)' }}>
                      <button type="button" onClick={toggle} aria-label={on ? 'Esconder etapa' : 'Mostrar etapa'} style={{ ...btn, background: on ? 'var(--adm-accent)' : 'var(--adm-bg-card)', borderColor: on ? 'var(--adm-accent)' : 'var(--adm-border)', color: '#fff' }}>{on && <Check size={13} />}</button>
                      <span style={{ width: 8, height: 8, borderRadius: 999, background: st.color || 'var(--adm-text-muted)', flexShrink: 0 }} />
                      <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 600, color: on ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>{st.title}</span>
                      {on && <>
                        <button type="button" aria-label="Subir" disabled={idx === 0} onClick={() => move(-1)} style={{ ...btn, opacity: idx === 0 ? 0.35 : 1 }}><ArrowUp size={12} /></button>
                        <button type="button" aria-label="Descer" disabled={idx === draft.stageIds.length - 1} onClick={() => move(1)} style={{ ...btn, opacity: idx === draft.stageIds.length - 1 ? 0.35 : 1 }}><ArrowDown size={12} /></button>
                      </>}
                    </div>
                  );
                })}
              </div>
            </div>


            {withFilters && <div>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', marginBottom: 6 }}>Filtros fixos da visualização</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {([
                  ['Período dos leads', <Select key="p" value={draft.filters.period || 'all'} onChange={e => setFilter({ period: e.target.value === 'all' ? undefined : e.target.value as ViewFilters['period'] })}>{VIEW_PERIOD_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</Select>],
                ] as [string, React.ReactNode][]).map(([l, n]) => <label key={l} style={lbl}>{l}{n}</label>)}
                {draft.filters.period === 'custom' && (
                  <DateRangeField start={draft.filters.customStartDate} end={draft.filters.customEndDate} onChange={(a, b) => setFilter({ customStartDate: a, customEndDate: b })} />
                )}
                <label style={lbl}>Ordem fixa
                  <Select value={draft.filters.sortBy || 'default'} onChange={e => setFilter({ sortBy: e.target.value === 'default' ? undefined : e.target.value })}>
                    {VIEW_SORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </Select>
                </label>
                {collaborators.length > 0 && (
                  <label style={lbl}>Responsável (SDR, closer ou participante)
                    <Select value={draft.filters.collaboratorId || 'all'} onChange={e => setFilter({ collaboratorId: e.target.value === 'all' ? undefined : e.target.value })}>
                      <option value="all">Todos</option>
                      {collaborators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                  </label>
                )}
                <label style={lbl}>Degustação
                  <Select value={draft.filters.tasting || 'all'} onChange={e => setFilter({ tasting: e.target.value === 'all' ? undefined : e.target.value as ViewFilters['tasting'] })}>
                    {COMMITMENT_FILTER_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </Select>
                </label>
                <label style={lbl}>Visita
                  <Select value={draft.filters.visit || 'all'} onChange={e => setFilter({ visit: e.target.value === 'all' ? undefined : e.target.value as ViewFilters['visit'] })}>
                    {COMMITMENT_FILTER_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </Select>
                </label>
                <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Esses filtros valem sempre que a visualização estiver aberta. Períodos como "últimos 7 dias" e "esta semana" andam sozinhos com o calendário.</div>
              </div>
            </div>}

            {canShare ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>Quem vê</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {(['private', 'shared'] as const).map(v => (
                    <button key={v} type="button" onClick={() => setDraft({ ...draft, visibility: v, isDefault: v === 'private' ? false : draft.isDefault })} style={{ flex: 1, padding: '8px 10px', borderRadius: 10, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, border: `1px solid ${draft.visibility === v ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: draft.visibility === v ? 'var(--adm-accent-bg)' : 'transparent', color: draft.visibility === v ? 'var(--adm-accent)' : 'var(--adm-text-body)' }}>
                      {v === 'private' ? 'Só para mim' : 'Para toda a equipe do funil'}
                    </button>
                  ))}
                </div>
                {draft.visibility === 'shared' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', color: 'var(--adm-text-body)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={draft.isDefault} onChange={e => setDraft({ ...draft, isDefault: e.target.checked })} style={{ accentColor: 'var(--adm-accent)' }} />
                    Abrir esta visualização por padrão para quem entra no funil
                  </label>
                )}
              </div>
            ) : (
              <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Esta visualização fica só para você. Visualizações da equipe são criadas pela diretoria ou gerência.</div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {draft.id && (
                <button type="button" onClick={() => { void state.remove(draft.id!).then(() => { setDraft(null); toast.success('Visualização excluída.'); }).catch(e => toast.error(e.message)); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 10, border: '1px solid rgba(239,68,68,0.4)', background: 'transparent', color: '#EF4444', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                  <Trash2 size={13} /> Excluir
                </button>
              )}
              <button type="button" onClick={() => void save()} disabled={saving} style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
