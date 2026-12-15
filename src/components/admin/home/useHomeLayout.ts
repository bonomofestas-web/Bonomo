import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_HOME_LAYOUTS, homeKindOf, type HomeKind, type HomeLayout, type HomeMainBlock, type HomeWidgetId } from './homeLayouts';
import type { MenuSectionId } from '../../../services/menuPresetService';

/** O que a pessoa pode ver (checado antes do preset; o preset nunca libera dado novo). */
export interface HomeAccess {
  tasks: boolean; parties: boolean; team: boolean; commercial: boolean; post_sale: boolean;
  finance: boolean; network: boolean; projects: boolean; inboxes: boolean;
  tastings_week: boolean; contracts_pending: boolean;
}

const storageKey = (userId: string, kind: HomeKind) => `f5_home_layout_${userId}_${kind}`;

const readCustom = (userId: string | undefined, kind: HomeKind): HomeLayout | null => {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(storageKey(userId, kind));
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && Array.isArray(v.widgets) && typeof v.main === 'string' ? v : null;
  } catch { return null; }
};

/**
 * Layout do Início: tipo pelo preset do menu → padrão do setor → personalização da pessoa (por tipo) → filtro de acesso.
 */
/** Padrão do Início comercial por cargo (a pessoa pode personalizar por cima). */
export type HomeCommercialRole = 'sdr' | 'closer' | null;
const ROLE_LAYOUTS: Record<'sdr' | 'closer', HomeLayout> = {
  // SDR: tarefas + agenda; embaixo, degustações em faixa grande
  sdr: { main: 'tasks', widgets: ['tastings_week'] },
  // Especialista: tarefas + agenda; embaixo, contratos e degustações meio a meio
  closer: { main: 'tasks', widgets: ['contracts_pending', 'tastings_week'] },
};

export const useHomeLayout = (userId: string | undefined, presetId: string, sections: MenuSectionId[], access: HomeAccess, commercialRole: HomeCommercialRole = null) => {
  const kind = homeKindOf(presetId, sections);
  const [custom, setCustom] = useState<HomeLayout | null>(() => readCustom(userId, kind));
  useEffect(() => { setCustom(readCustom(userId, kind)); }, [userId, kind]);

  const base = custom || (kind === 'comercial' && commercialRole ? ROLE_LAYOUTS[commercialRole] : DEFAULT_HOME_LAYOUTS[kind]);
  const canMain = (m: HomeMainBlock) => (m === 'tasks' ? true : m === 'parties' ? access.parties : m === 'finance' ? access.finance : access.projects);
  const layout = useMemo<HomeLayout>(() => {
    const main: HomeMainBlock = canMain(base.main) ? base.main : 'tasks';
    const widgets = base.widgets.filter((w, i, a) => a.indexOf(w) === i && access[w] && !(w === main));
    return { main, widgets };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, JSON.stringify(access)]);

  const save = useCallback((next: HomeLayout) => {
    setCustom(next);
    if (userId) try { localStorage.setItem(storageKey(userId, kind), JSON.stringify(next)); } catch { /* ignore */ }
  }, [userId, kind]);

  const reset = useCallback(() => {
    setCustom(null);
    if (userId) try { localStorage.removeItem(storageKey(userId, kind)); } catch { /* ignore */ }
  }, [userId, kind]);

  /** Blocos que a pessoa pode ligar neste Início (para o "Personalizar") */
  const available = (Object.keys(access) as Array<keyof HomeAccess>).filter(k => k !== 'tasks' && access[k]) as HomeWidgetId[];
  const mainOptions = (['tasks', 'parties', 'finance', 'projects'] as HomeMainBlock[]).filter(canMain);

  return { kind, layout, isCustom: Boolean(custom), save, reset, available, mainOptions };
};
