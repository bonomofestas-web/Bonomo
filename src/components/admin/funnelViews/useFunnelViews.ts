import { useCallback, useEffect, useMemo, useState } from 'react';
import { funnelViewService, type FunnelView } from '../../../services/funnelViewService';
import { viewPeopleOf } from './viewFilters';

const activeKey = (userId: string, funnelId: string) => `f5_funnel_view_${userId}_${funnelId}`;
export const ALL_STAGES_VIEW = '__all__';

/**
 * Visualizações do Kanban de um funil: lista (próprias + da equipe), a ativa (última usada → padrão do funil → todas)
 * e salvar/excluir. Só filtra e ordena colunas já permitidas para a pessoa.
 */
export const useFunnelViews = (funnelId: string | undefined | null, userId: string | undefined, masterId: string | undefined, canShare: boolean) => {
  const [views, setViews] = useState<FunnelView[]>([]);
  const [activeId, setActiveIdState] = useState<string>(ALL_STAGES_VIEW);

  useEffect(() => {
    setViews([]);
    if (!funnelId || !userId) { setActiveIdState(ALL_STAGES_VIEW); return; }
    let alive = true;
    const saved = (() => { try { return localStorage.getItem(activeKey(userId, funnelId)); } catch { return null; } })();
    void funnelViewService.list(funnelId).then(all => {
      if (!alive) return;
      // Visualização com pessoas anexadas só aparece para elas, para quem criou e para quem gerencia
      const list = all.filter(v => v.ownerId === userId || canShare || !viewPeopleOf(v).length || viewPeopleOf(v).includes(userId));
      setViews(list);
      const assigned = list.find(v => v.filters?.peopleDefault === true && viewPeopleOf(v).includes(userId))?.id;
      const fallback = list.find(v => v.isDefault)?.id || ALL_STAGES_VIEW;
      setActiveIdState(assigned || (saved && (saved === ALL_STAGES_VIEW || list.some(v => v.id === saved)) ? saved : fallback));
    });
    return () => { alive = false; };
  }, [funnelId, userId, canShare]);

  const setActive = useCallback((id: string) => {
    setActiveIdState(id);
    if (userId && funnelId) try { localStorage.setItem(activeKey(userId, funnelId), id); } catch { /* ignore */ }
  }, [userId, funnelId]);

  const save = useCallback(async (v: { id?: string; name: string; stageIds: string[]; visibility: 'private' | 'shared'; isDefault?: boolean; filters?: Record<string, unknown> }) => {
    if (!funnelId || !userId || !masterId) throw new Error('Funil ou usuário não identificado.');
    const saved = await funnelViewService.save(masterId, userId, { ...v, funnelId, visibility: canShare ? v.visibility : 'private', isDefault: canShare && v.isDefault, position: v.id ? undefined : views.length });
    setViews(prev => {
      const base = saved.isDefault ? prev.map(x => ({ ...x, isDefault: false })) : prev;
      return base.some(x => x.id === saved.id) ? base.map(x => (x.id === saved.id ? saved : x)) : [...base, saved];
    });
    setActive(saved.id);
    return saved;
  }, [funnelId, userId, masterId, canShare, views.length, setActive]);

  const remove = useCallback(async (id: string) => {
    await funnelViewService.remove(id);
    setViews(prev => prev.filter(v => v.id !== id));
    if (activeId === id) setActive(ALL_STAGES_VIEW);
  }, [activeId, setActive]);

  const active = useMemo(() => views.find(v => v.id === activeId) || null, [views, activeId]);
  return { views, active, activeId, setActive, save, remove, canShare, userId };
};

/** Aplica a visualização: mantém só as etapas escolhidas, na ordem escolhida. Etapas novas/apagadas são toleradas. */
export function applyFunnelView<T extends { id: string }>(columns: T[], view: FunnelView | null): T[] {
  // Aba de subfunil mostra as etapas do próprio subfunil: nada de lista escolhida à parte
  if (!view || viewSubFunnelId(view) || !view.stageIds.length) return columns;
  const byId = new Map(columns.map(c => [String(c.id), c]));
  const ordered = view.stageIds.map(id => byId.get(String(id))).filter((c): c is T => Boolean(c));
  return ordered.length ? ordered : columns;
}

export type FunnelViewsState = ReturnType<typeof useFunnelViews>;

/** Subfunil que a visualização abre (as visualizações ficam guardadas no funil principal). */
export const viewSubFunnelId = (view: FunnelView | null | undefined): string | undefined =>
  (view?.filters?.subFunnelId as string | undefined) || undefined;

/** A visualização ativa só vale no quadro a que ela se refere: o principal ou o subfunil dela. */
export const viewForBoard = (view: FunnelView | null, rootId: string | undefined, currentId: string | undefined): FunnelView | null => {
  if (!view) return null;
  const sub = viewSubFunnelId(view);
  return (currentId === rootId ? !sub : sub === currentId) ? view : null;
};
