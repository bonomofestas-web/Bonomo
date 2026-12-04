import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_MENU_SECTIONS, BUILT_IN_MENU_PRESETS, menuPresetService, type MenuPreset, type MenuSectionId,
} from '../services/menuPresetService';

/**
 * Preset ativo do menu lateral. Só reordena/esconde seções que a pessoa já pode ver (`available`);
 * seção sem acesso nunca aparece, qualquer que seja o preset.
 */
export const useMenuPreset = (userId: string | undefined, masterId: string | undefined, available: Record<MenuSectionId, boolean>, isManagement = false) => {
  const [custom, setCustom] = useState<MenuPreset[]>(() => (userId ? menuPresetService.getCached(userId) : []));
  const [activeId, setActiveIdState] = useState<string>(() => (userId ? menuPresetService.getActiveId(userId) : 'geral'));

  useEffect(() => {
    if (!userId) return;
    setActiveIdState(menuPresetService.getActiveId(userId));
    let alive = true;
    void menuPresetService.list(userId).then(list => { if (alive) setCustom(list); });
    return () => { alive = false; };
  }, [userId]);

  const availableKey = ALL_MENU_SECTIONS.map(s => (available[s] ? '1' : '0')).join('');
  // Presets prontos só aparecem se a pessoa tem acesso ao setor deles
  const builtIns = useMemo(() => BUILT_IN_MENU_PRESETS.filter(p => {
    if (p.id === 'geral') return true;
    // "Diretoria e Gerência" só para quem é da gestão (não basta enxergar um setor)
    if (p.id === 'gerencia') return available.gerencia && isManagement;
    return available[p.id as MenuSectionId];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [availableKey, isManagement]);
  const presets = useMemo(() => [...builtIns, ...custom], [builtIns, custom]);
  const active = presets.find(p => p.id === activeId) || BUILT_IN_MENU_PRESETS[0]; // preset sem acesso cai no Geral

  const sectorCount = (['comercial', 'pos_venda', 'financeiro', 'gerencia', 'marketing'] as MenuSectionId[]).filter(s => available[s]).length;

  const setActive = useCallback((id: string) => {
    setActiveIdState(id);
    if (userId) menuPresetService.setActiveId(userId, id);
  }, [userId]);

  const save = useCallback(async (preset: { id?: string; name: string; sections: MenuSectionId[] }) => {
    if (!userId || !masterId) throw new Error('Usuário não identificado.');
    const saved = await menuPresetService.save(masterId, userId, preset);
    setCustom(prev => {
      const next = prev.some(p => p.id === saved.id) ? prev.map(p => (p.id === saved.id ? saved : p)) : [...prev, saved];
      return next;
    });
    setActive(saved.id);
    return saved;
  }, [userId, masterId, setActive]);

  const remove = useCallback(async (id: string) => {
    await menuPresetService.remove(id);
    setCustom(prev => prev.filter(p => p.id !== id));
    if (activeId === id) setActive('geral');
  }, [activeId, setActive]);

  const order = active.sections;
  return {
    presets, active, available, custom, setActive, save, remove,
    /** Pode escolher preset: quem tem 2 ou mais setores */
    canChoose: sectorCount >= 2 || custom.length > 0,
    orderOf: (id: MenuSectionId) => { const i = order.indexOf(id); return i < 0 ? 99 : i + 1; },
    isHidden: (id: MenuSectionId) => !order.includes(id),
  };
};

export type MenuPresetState = ReturnType<typeof useMenuPreset>;

/** Seções do preset ativo do menu, para outras telas se adaptarem (ex.: Início). Atualiza ao trocar o preset. */
export const useActiveMenuSections = (userId: string | undefined): MenuSectionId[] => {
  const read = () => (userId ? menuPresetService.getActiveSections(userId) : ALL_MENU_SECTIONS);
  const [sections, setSections] = useState<MenuSectionId[]>(read);
  useEffect(() => {
    setSections(read());
    const on = () => setSections(read());
    window.addEventListener('f5:menu-preset-changed', on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener('f5:menu-preset-changed', on); window.removeEventListener('storage', on); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  return sections;
};

/** Id do preset ativo do menu (prontos: geral, comercial, pos_venda, financeiro, gerencia, marketing; ou id do pessoal). */
export const useActiveMenuPresetId = (userId: string | undefined): string => {
  const read = () => (userId ? menuPresetService.getActiveId(userId) : 'geral');
  const [id, setId] = useState<string>(read);
  useEffect(() => {
    setId(read());
    const on = () => setId(read());
    window.addEventListener('f5:menu-preset-changed', on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener('f5:menu-preset-changed', on); window.removeEventListener('storage', on); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  return id;
};
