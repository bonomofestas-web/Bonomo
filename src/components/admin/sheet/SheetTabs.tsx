import React, { useState } from 'react';
import { ArrowDown, ArrowUp, SlidersHorizontal } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { isUserManager, isUserMaster } from '../../../utils/accessPermissions';
import { OverflowTabs, Switch } from '../../ui';

/**
 * Abas da ficha (comercial e pós-venda), personalizáveis por funil:
 * ordem das abas (a primeira é a que abre), "adicionais" que podem ser ligados e desligados e,
 * na ficha do cliente, a ordem dos blocos da aba Ficha. Salvo no funil (duplicate_rule_config._sheetTabs),
 * vale para toda a equipe. Só Master e Gerência personalizam.
 *
 * Adicionais novos (ex.: espaço de decoração) entram declarando a aba com data-tab e listando a chave em `addons`.
 */
export interface SheetTabsConfig { order?: string[]; off?: string[]; blocks?: string[] }

export const sheetTabsConfig = (funnel: unknown): SheetTabsConfig =>
  ((funnel as { duplicateRuleConfig?: { _sheetTabs?: SheetTabsConfig } } | null | undefined)?.duplicateRuleConfig?._sheetTabs) || {};

/** Ordena as chaves pela configuração; as que não estão nela ficam na ordem original, no fim. */
export const sortByConfig = <T,>(items: T[], keyOf: (t: T) => string, order?: string[]): T[] => {
  const rank = new Map((order || []).map((k, i) => [k, i]));
  return items.map((t, i) => ({ t, i })).sort((a, b) => (rank.get(keyOf(a.t)) ?? 1000 + a.i) - (rank.get(keyOf(b.t)) ?? 1000 + b.i)).map(x => x.t);
};

/** Aba que abre primeiro neste funil, entre as disponíveis. */
export const firstSheetTab = <K extends string>(funnel: unknown, available: K[], fallback: K): K => {
  const cfg = sheetTabsConfig(funnel);
  const list = sortByConfig(available, k => k, cfg.order).filter(k => !(cfg.off || []).includes(k));
  return cfg.order?.length ? (list[0] || fallback) : fallback;
};

interface Props {
  funnelId?: string | null;
  /** chaves (data-tab) que são adicionais: podem ser desligadas */
  addons?: string[];
  /** blocos da aba Ficha que podem ser reordenados (só ficha do cliente) */
  blocks?: Array<{ key: string; label: string }>;
  disabled?: boolean;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const SheetTabs: React.FC<Props> = ({ funnelId, addons = [], blocks, disabled, style, children }) => {
  const { funnels, updateFunnel, currentUser } = useAdminState();
  const funnel = funnels.find(f => f.id === funnelId);
  const cfg = sheetTabsConfig(funnel);
  const [open, setOpen] = useState(false);
  const canEdit = Boolean(funnel) && (isUserMaster(currentUser) || isUserManager(currentUser));

  const all = (React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<any>[])
    .filter(el => el.props?.style?.display !== 'none');
  // a aba "Tarefa" (ficha aberta a partir de uma tarefa) é sempre a primeira e não entra na personalização
  const pinned = all.filter(el => el.props['data-label'] === 'Tarefa');
  const items = all.filter(el => el.props['data-label'] !== 'Tarefa');
  const keyOf = (el: React.ReactElement<any>) => String(el.props['data-tab'] || el.props['data-label'] || '');
  const ordered = sortByConfig(items, keyOf, cfg.order);
  const visible = ordered.filter(el => !(addons.includes(keyOf(el)) && (cfg.off || []).includes(keyOf(el))));

  const save = (next: SheetTabsConfig) => {
    if (!funnel) return;
    void updateFunnel(funnel.id, { duplicateRuleConfig: { ...(funnel.duplicateRuleConfig as any), _sheetTabs: { ...cfg, ...next } } } as any);
  };
  const move = (keys: string[], i: number, delta: number) => {
    const next = [...keys];
    const j = i + delta;
    if (j < 0 || j >= next.length) return null;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };
  const tabKeys = ordered.map(keyOf);
  const blockList = blocks ? sortByConfig(blocks, b => b.key, cfg.blocks) : [];

  const arrow: React.CSSProperties = { display: 'inline-grid', placeItems: 'center', width: 24, height: 24, borderRadius: 6, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', cursor: 'pointer', flexShrink: 0 };
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0' };
  const head: React.CSSProperties = { fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--adm-text-muted)', marginTop: 8 };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, position: 'relative', minWidth: 0, ...style }}>
      <OverflowTabs disabled={disabled} style={{ flex: 1, minWidth: 0 }}>{[...pinned, ...visible]}</OverflowTabs>
      {canEdit && (
        <button type="button" aria-label="Personalizar ficha" title="Personalizar ficha" onClick={() => setOpen(v => !v)}
          style={{ display: 'grid', placeItems: 'center', width: 26, height: 24, borderRadius: 7, border: 'none', background: open ? 'rgba(var(--brand-rgb, 20, 169, 215),0.25)' : 'transparent', color: 'rgba(255,255,255,0.65)', cursor: 'pointer', flexShrink: 0 }}>
          <SlidersHorizontal size={13} />
        </button>
      )}
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 80 }} />
          <div role="dialog" aria-label="Personalizar ficha" style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', zIndex: 81, width: 270, maxHeight: '60vh', overflowY: 'auto', padding: 12, borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', boxShadow: '0 14px 34px rgba(0,0,0,.35)', textAlign: 'left' }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Personalizar ficha</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', lineHeight: 1.4 }}>Vale para este funil e para toda a equipe. A primeira aba é a que abre.</div>
            <div style={head}>Abas</div>
            {ordered.map((el, i) => {
              const key = keyOf(el);
              const addon = addons.includes(key);
              const off = (cfg.off || []).includes(key);
              return (
                <div key={key} style={row}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', fontWeight: 700, color: off && addon ? 'var(--adm-text-muted)' : 'var(--adm-text-title)' }}>
                    {el.props['data-label'] || key}
                    {addon && <span style={{ marginLeft: 6, fontSize: '0.56rem', fontWeight: 800, color: '#7C3AED', border: '1px solid rgba(124,58,237,0.4)', borderRadius: 999, padding: '0 5px', textTransform: 'uppercase' }}>Adicional</span>}
                  </span>
                  {addon && <Switch size="sm" checked={!off} onChange={() => save({ off: off ? (cfg.off || []).filter(k => k !== key) : [...(cfg.off || []), key] })} />}
                  <button type="button" aria-label="Subir" style={{ ...arrow, opacity: i === 0 ? 0.3 : 1 }} onClick={() => { const n = move(tabKeys, i, -1); if (n) save({ order: n }); }}><ArrowUp size={12} /></button>
                  <button type="button" aria-label="Descer" style={{ ...arrow, opacity: i === ordered.length - 1 ? 0.3 : 1 }} onClick={() => { const n = move(tabKeys, i, 1); if (n) save({ order: n }); }}><ArrowDown size={12} /></button>
                </div>
              );
            })}
            {blockList.length > 0 && (
              <>
                <div style={head}>Blocos da aba Ficha</div>
                {blockList.map((b, i) => (
                  <div key={b.key} style={row}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{b.label}</span>
                    <button type="button" aria-label="Subir" style={{ ...arrow, opacity: i === 0 ? 0.3 : 1 }} onClick={() => { const n = move(blockList.map(x => x.key), i, -1); if (n) save({ blocks: n }); }}><ArrowUp size={12} /></button>
                    <button type="button" aria-label="Descer" style={{ ...arrow, opacity: i === blockList.length - 1 ? 0.3 : 1 }} onClick={() => { const n = move(blockList.map(x => x.key), i, 1); if (n) save({ blocks: n }); }}><ArrowDown size={12} /></button>
                  </div>
                ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
