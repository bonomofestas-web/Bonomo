// Abas de visualização do Kanban + editor (criar, editar, excluir, duplicar). Mesmo componente no comercial e no pós-venda.
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, CornerDownRight, Eye, Loader2, Pencil, Plus, Star, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select, DateRangeField, Checkbox } from '../../ui';
import { MultiSelect } from '../../ui/MultiSelect';
import { ALL_STAGES_VIEW, viewSubFunnelId, type FunnelViewsState } from './useFunnelViews';
import { COMMITMENT_FILTER_OPTIONS, VIEW_PERIOD_OPTIONS, VIEW_SORT_OPTIONS, cleanViewFilters, viewFiltersOf, viewPeopleOf, type ViewFilters } from './viewFilters';

export interface ViewStageOption { id: string; title: string; color?: string }

type Audience = 'private' | 'team' | 'people';
interface Draft { id?: string; name: string; stageIds: string[]; audience: Audience; people: string[]; isDefault: boolean; filters: ViewFilters; target: string }

/** Subfunis que podem virar visualização. `rootName` é o funil principal, `currentId` o quadro aberto. */
export interface ViewSubFunnels {
  rootId: string;
  rootName: string;
  currentId: string;
  funnels: { id: string; name: string; stages: ViewStageOption[] }[];
  onOpen: (funnelId: string) => void;
}

const DEFAULT_ALL_LABEL = 'Todas as etapas';
const AUDIENCES: [Audience, string][] = [['private', 'Só para mim'], ['people', 'Pessoas escolhidas'], ['team', 'Toda a equipe']];
const sectionTitle: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' };

export const FunnelViewTabs: React.FC<{ state: FunnelViewsState; stages: ViewStageOption[]; right?: React.ReactNode; collaborators?: { id: string; name: string }[]; withFilters?: boolean; subs?: ViewSubFunnels;
  /** Nome da aba com todas as etapas (vale para o funil inteiro) e como renomeá-la. */
  allLabel?: string; onRenameAll?: (name: string) => void }> = ({ state, stages, right, collaborators = [], withFilters = false, subs, allLabel, onRenameAll }) => {
  const [allDraft, setAllDraft] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [stagesOpen, setStagesOpen] = useState(false);
  const { activeId, setActive, canShare, userId } = state;
  const subList = subs?.funnels || [];
  // visualização de um subfunil sem acesso (ou apagado) não aparece
  const views = state.views.filter(v => !viewSubFunnelId(v) || subList.some(f => f.id === viewSubFunnelId(v)));
  const stagesOf = (target: string) => subList.find(f => f.id === target)?.stages || stages;
  const onSub = Boolean(subs && subs.currentId !== subs.rootId);
  const activeView = views.find(v => v.id === activeId);
  const selectedId = onSub
    ? (viewSubFunnelId(activeView) === subs!.currentId ? activeId : views.find(v => viewSubFunnelId(v) === subs!.currentId)?.id)
    : (activeView && !viewSubFunnelId(activeView) ? activeId : ALL_STAGES_VIEW);
  const select = (id: string) => {
    setActive(id);
    if (!subs) return;
    const target = viewSubFunnelId(views.find(v => v.id === id)) || subs.rootId;
    if (target !== subs.currentId) subs.onOpen(target);
  };

  const openNew = () => { setStagesOpen(true); setDraft({ name: '', stageIds: stages.map(s => s.id), audience: 'private', people: [], isDefault: false, filters: {}, target: '' }); };
  const pickTarget = (target: string) => setDraft(d => {
    if (!d) return d;
    const previous = subList.find(f => f.id === d.target)?.name;
    const name = !d.name.trim() || d.name === previous ? (subList.find(f => f.id === target)?.name || '').slice(0, 40) : d.name;
    return { ...d, target, name, stageIds: stagesOf(target).map(s => s.id), isDefault: target ? false : d.isDefault };
  });
  const openEdit = (id: string, duplicate = false) => {
    const v = views.find(x => x.id === id);
    if (!v) return;
    const target = viewSubFunnelId(v) || '';
    const ids = v.stageIds.filter(s => stagesOf(target).some(st => st.id === s));
    const people = duplicate ? [] : viewPeopleOf(v);
    const audience: Audience = duplicate || v.visibility === 'private' ? 'private' : people.length ? 'people' : 'team';
    setStagesOpen(false);
    setDraft({ id: duplicate ? undefined : v.id, name: duplicate ? `${v.name} (cópia)` : v.name, stageIds: ids.length ? ids : stagesOf(target).map(s => s.id), target, audience, people, isDefault: duplicate ? false : audience === 'people' ? v.filters?.peopleDefault === true : v.isDefault, filters: viewFiltersOf(v) });
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) { toast.error('Dê um nome à visualização.'); return; }
    if (!draft.stageIds.length) { toast.error('Escolha pelo menos uma etapa.'); return; }
    if (canShare && draft.audience === 'people' && !draft.people.length) { toast.error('Escolha pelo menos uma pessoa.'); return; }
    setSaving(true);
    const forPeople = draft.audience === 'people';
    try {
      await state.save({
        id: draft.id, name: draft.name, stageIds: draft.stageIds,
        visibility: draft.audience === 'private' ? 'private' : 'shared',
        // com pessoas escolhidas, o "abrir por padrão" vale só para elas
        isDefault: !draft.target && draft.audience === 'team' && draft.isDefault,
        filters: { ...cleanViewFilters(draft.filters), ...(draft.target ? { subFunnelId: draft.target } : {}), ...(forPeople ? { people: draft.people, peopleDefault: !draft.target && draft.isDefault } : {}) },
      }); toast.success('Visualização salva.'); setDraft(null); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
    finally { setSaving(false); }
  };

  const tab = (id: string, label: React.ReactNode, extra?: React.ReactNode) => {
    const sel = selectedId === id;
    return (
      <button key={id} type="button" onClick={() => select(id)} style={{
        display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 16px', borderRadius: 10, cursor: 'pointer', whiteSpace: 'nowrap',
        fontSize: '0.8rem', fontWeight: sel ? 800 : 600, border: `1px solid ${sel ? 'var(--adm-accent)' : 'transparent'}`,
        background: sel ? 'var(--adm-accent-bg)' : 'transparent', color: sel ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
      }}>{label}{extra}</button>
    );
  };
  const btn: React.CSSProperties = { width: 26, height: 26, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer' };
  const setFilter = (patch: Partial<ViewFilters>) => setDraft(d => (d ? { ...d, filters: { ...d.filters, ...patch } } : d));
  const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-text-muted)' };
  const draftStages = draft ? stagesOf(draft.target) : [];
  const list = draft ? [...draft.stageIds.map(id => draftStages.find(s => s.id === id)).filter(Boolean) as ViewStageOption[], ...draftStages.filter(s => !draft.stageIds.includes(s.id))] : [];
  const active = views.find(v => v.id === selectedId);
  const isMine = active && active.ownerId === userId;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', flexShrink: 0, borderBottom: '1px solid var(--adm-border)', overflowX: 'auto' }}>
      <Eye size={13} color="var(--adm-text-muted)" style={{ flexShrink: 0, marginRight: 2 }} />
      {tab(ALL_STAGES_VIEW, allLabel || DEFAULT_ALL_LABEL)}
      {views.map(v => tab(v.id, viewSubFunnelId(v) ? <><CornerDownRight size={12} />{v.name}</> : v.name, (
        <>
          {v.isDefault && <Star size={10} />}
          {v.visibility === 'shared'
            ? <span title={viewPeopleOf(v).length ? `Visível para ${viewPeopleOf(v).length} pessoa(s)` : 'Visível para a equipe do funil'} style={{ display: 'inline-flex' }}><Users size={10} /></span>
            : <span style={{ fontSize: '0.6rem', fontWeight: 700, opacity: 0.7 }}>só eu</span>}
        </>
      )))}
      <button type="button" onClick={openNew} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 10, border: '1px dashed var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <Plus size={12} /> Nova visualização
      </button>
      {right && <div style={{ marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 14 }}>{right}</div>}
      {selectedId === ALL_STAGES_VIEW && canShare && onRenameAll && (
        <button type="button" title="Mudar o nome desta aba" onClick={() => setAllDraft(allLabel || DEFAULT_ALL_LABEL)} style={{ ...btn, marginLeft: right ? 8 : 'auto', flexShrink: 0 }}><Pencil size={12} /></button>
      )}
      {allDraft !== null && onRenameAll && (
        <div onClick={() => setAllDraft(null)} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center' }}>
          <form onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); const name = allDraft.trim(); onRenameAll(name === DEFAULT_ALL_LABEL ? '' : name); setAllDraft(null); toast.success('Nome da aba salvo.'); }}
            style={{ width: 380, maxWidth: '94vw', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Nome da aba principal</span>
            <input autoFocus value={allDraft} onChange={e => setAllDraft(e.target.value)} placeholder={DEFAULT_ALL_LABEL} maxLength={40}
              style={{ padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.88rem', fontFamily: 'inherit', outline: 'none' }} />
            <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Vale para toda a equipe neste funil. Vazio volta para "{DEFAULT_ALL_LABEL}".</span>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setAllDraft(null)} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button type="submit" style={{ padding: '8px 16px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>Salvar</button>
            </div>
          </form>
        </div>
      )}
      {active && (
        <div style={{ marginLeft: right ? 8 : 'auto', display: 'flex', gap: 4, flexShrink: 0 }}>
          <button type="button" title="Duplicar como minha" onClick={() => openEdit(active.id, true)} style={btn}><Copy size={12} /></button>
          {isMine && <button type="button" title="Editar visualização" onClick={() => openEdit(active.id)} style={btn}><Pencil size={12} /></button>}
        </div>
      )}

      {draft && (
        <div onClick={() => setDraft(null)} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 480, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{draft.id ? 'Editar visualização' : 'Nova visualização'}</span>
              <button type="button" aria-label="Fechar" onClick={() => setDraft(null)} style={btn}><X size={14} /></button>
            </div>
            <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Nome (ex.: Só negociação)" maxLength={40}
              style={{ padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.88rem', fontFamily: 'inherit', outline: 'none' }} />

            {subList.length > 0 && (
              <label style={lbl}>O que esta visualização mostra
                <Select value={draft.target} onChange={e => pickTarget(e.target.value)}>
                  <option value="">Etapas do {subs!.rootName}</option>
                  {subList.map(f => <option key={f.id} value={f.id}>Subfunil: {f.name}</option>)}
                </Select>
              </label>
            )}

            {draft.target ? <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Mostra todas as etapas do subfunil, na ordem configurada nele.</div> : <div>
              <button type="button" onClick={() => setStagesOpen(o => !o)} aria-expanded={stagesOpen} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', cursor: 'pointer' }}>
                <span style={sectionTitle}>Etapas visíveis e ordem</span>
                <span style={{ marginLeft: 'auto', fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{draft.stageIds.length} de {draftStages.length}</span>
                <ChevronDown size={14} color="var(--adm-text-muted)" style={{ transform: stagesOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
              </button>
              <div style={{ display: stagesOpen ? 'flex' : 'none', flexDirection: 'column', gap: 6, marginTop: 6 }}>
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
            </div>}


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
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={sectionTitle}>Quem vê</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {AUDIENCES.map(([v, text]) => (
                    <button key={v} type="button" onClick={() => setDraft({ ...draft, audience: v, isDefault: v === 'private' ? false : v === 'people' ? true : draft.isDefault })} style={{ flex: 1, minWidth: 120, padding: '8px 10px', borderRadius: 10, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, border: `1px solid ${draft.audience === v ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: draft.audience === v ? 'var(--adm-accent-bg)' : 'transparent', color: draft.audience === v ? 'var(--adm-accent)' : 'var(--adm-text-body)' }}>
                      {text}
                    </button>
                  ))}
                </div>
                {draft.audience === 'people' && (
                  <MultiSelect label="Pessoas" allLabel="Escolha quem vê" options={collaborators.map(c => ({ id: c.id, label: c.name }))} value={draft.people} onChange={people => setDraft({ ...draft, people })} />
                )}
                {draft.audience !== 'private' && !draft.target && (
                  <Checkbox
                    checked={draft.isDefault}
                    onChange={e => setDraft({ ...draft, isDefault: e.target.checked })}
                    label={<span style={{ fontSize: '0.78rem', color: 'var(--adm-text-body)' }}>{draft.audience === 'people' ? 'Abrir como padrão para essas pessoas' : 'Abrir esta visualização por padrão para quem entra no funil'}</span>}
                  />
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
