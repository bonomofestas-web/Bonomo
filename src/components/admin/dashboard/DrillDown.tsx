import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Search, X } from 'lucide-react';
import type { DrillFn, DrillItem, DrillResult } from '../../../utils/dashboardDrill';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import { AiTag } from './AiTag';

/** Onde o pop-up nasce: o retangulo do numero clicado (ou o ponto do clique, nos graficos). */
export interface DrillAnchor { x: number; y: number; w: number; h: number }
export const anchorOf = (e: { currentTarget?: unknown; clientX?: number; clientY?: number } | null | undefined): DrillAnchor | undefined => {
  const el = e?.currentTarget as { getBoundingClientRect?: () => DOMRect } | undefined;
  if (el?.getBoundingClientRect) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number') return { x: e.clientX, y: e.clientY, w: 0, h: 0 };
  return undefined;
};

interface DrillCtx { open: (key: string, anchor?: DrillAnchor) => void; enabled: boolean }
const Ctx = createContext<DrillCtx>({ open: () => undefined, enabled: false });

export const useDrill = () => useContext(Ctx);

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const dateText = (v?: string) => {
  if (!v) return '';
  const d = new Date(v.length <= 10 ? `${v}T12:00:00` : v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
};

/** Torna qualquer número clicável: abre o detalhe do que foi contado. */
export const DrillTarget: React.FC<{ k?: string; children: React.ReactNode; style?: React.CSSProperties; block?: boolean }> = ({ k, children, style, block }) => {
  const { open, enabled } = useDrill();
  if (!k || !enabled) return <>{children}</>;
  return (
    <span
      role="button" tabIndex={0} title="Ver de onde vem este número"
      onClick={e => { e.stopPropagation(); open(k, anchorOf(e)); }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(k, anchorOf(e as unknown as React.SyntheticEvent)); } }}
      style={{ cursor: 'pointer', display: block ? 'block' : 'inline-block', borderRadius: '6px', ...style }}
      className="adm-drill-target"
    >
      {children}
    </span>
  );
};

const POP_W = 400;
const Popup: React.FC<{ result: DrillResult; anchor?: DrillAnchor; onClose: () => void; onOpenLead?: (id: string) => void; onDrill?: (key: string) => void }> = ({ result, anchor, onClose, onOpenLead, onDrill }) => {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const width = Math.min(POP_W, vw - 16);
  const maxH = Math.min(460, Math.round(vh * 0.7));
  // abaixo do numero; se nao couber, acima; se nao couber em nenhum, encosta na borda
  let left = anchor ? Math.min(Math.max(8, anchor.x + anchor.w / 2 - width / 2), vw - width - 8) : Math.round((vw - width) / 2);
  let top = anchor ? anchor.y + anchor.h + 8 : Math.round((vh - maxH) / 2);
  if (anchor && top + maxH > vh - 8) top = anchor.y - maxH - 8 >= 8 ? anchor.y - maxH - 8 : Math.max(8, vh - maxH - 8);
  left = Math.max(8, left);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (ref.current?.contains(t as Node) || t?.closest?.('.adm-drill-target')) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    const scroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('scroll', scroll, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); window.removeEventListener('scroll', scroll, true); };
  }, [onClose]);
  const items = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? result.items.filter(i => `${i.name} ${i.detail || ''} ${i.who || ''}`.toLowerCase().includes(term)) : result.items;
  }, [q, result.items]);
  const total = result.sumValue ? result.items.reduce((s, i) => s + (i.value || 0), 0) : null;
  const face = (url: string | undefined, name: string | undefined, size: number, ai?: boolean) => (url
    ? <img src={url} alt="" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', display: 'block', border: ai ? `2px solid ${BOT_COLOR}` : '1px solid var(--adm-bg-card)' }} />
    : <span style={{ width: size, height: size, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 800, background: ai ? `${BOT_COLOR}22` : 'var(--adm-bg-input)', color: ai ? BOT_COLOR : 'var(--adm-text-title)', border: ai ? `2px solid ${BOT_COLOR}` : '1px solid var(--adm-border)' }}>
      {(name || '').split(' ').filter(Boolean).slice(0, 2).map(x => x[0]?.toUpperCase()).join('')}
    </span>);
  const row = (i: DrillItem) => {
    const clickable = Boolean((i.leadId && onOpenLead) || (i.drill && onDrill));
    return (
      <button
        key={i.id} type="button" disabled={!clickable}
        onClick={() => { if (i.drill && onDrill) onDrill(i.drill); else if (i.leadId && onOpenLead) { onOpenLead(i.leadId); onClose(); } }}
        style={{
          display: 'flex', alignItems: 'center', gap: '10px', width: '100%', textAlign: 'left', padding: '10px 12px',
          background: i.ai ? `${BOT_COLOR}14` : 'transparent', border: 0, borderBottom: '1px solid var(--adm-border)', boxShadow: i.ai ? `inset 3px 0 0 ${BOT_COLOR}` : undefined, cursor: clickable ? 'pointer' : 'default',
          color: 'var(--adm-text-title)', fontFamily: 'inherit',
        }}
      >
        {(i.photo || i.photoName) && (
          <span title={i.overlayName ? `${i.photoName} com ${i.overlayName}` : i.photoName} style={{ position: 'relative', flexShrink: 0, marginRight: i.overlayName ? 8 : 0 }}>
            {face(i.photo, i.photoName, 28, i.ai)}
            {i.overlayName && <span style={{ position: 'absolute', right: -8, bottom: -5 }}>{face(i.overlay, i.overlayName, 18, i.overlayAi)}</span>}
          </span>
        )}
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}{i.ai && <AiTag />}{!i.ai && i.overlayAi && <AiTag label="com IA" />}</span>
          <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
            {[i.detail, i.who, i.hideWhen ? '' : dateText(i.when)].filter(Boolean).join(' · ')}
          </span>
        </span>
        {i.value !== undefined && <span style={{ fontSize: '0.8rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(i.value)}</span>}
        {clickable && <ExternalLink size={14} color="var(--adm-text-muted)" />}
      </button>
    );
  };
  return (
    <div
      ref={ref} role="dialog" aria-label={result.title}
      style={{
        position: 'fixed', left, top, width, maxHeight: maxH, zIndex: 9000, display: 'flex', flexDirection: 'column',
        background: 'var(--adm-bg-card)', border: `1px solid ${result.ai ? BOT_COLOR : 'var(--adm-border)'}`, borderTop: result.ai ? `3px solid ${BOT_COLOR}` : undefined, borderRadius: '12px', boxShadow: '0 14px 40px rgba(0,0,0,0.22)',
      }}
    >
      <div style={{ display: 'contents' }}>
        <header style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px 8px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: result.ai ? BOT_COLOR : 'var(--adm-text-title)' }}>{result.title}{result.ai && <AiTag />}</h3>
            <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
              {result.items.length.toLocaleString('pt-BR')} {result.items.length === 1 ? 'item' : 'itens'}
              {total !== null && <> · total <strong>{money(total)}</strong></>}
            </div>
            {result.note && <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginTop: '4px' }}>{result.note}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="adm-btn-icon" style={{ border: 0, background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}>
            <X size={18} />
          </button>
        </header>
        {result.items.length > 8 && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 14px 8px', padding: '0 10px', height: '32px', border: '1px solid var(--adm-border)', borderRadius: '8px' }}>
            <Search size={14} color="var(--adm-text-muted)" />
            <input
              value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar nesta lista"
              style={{ flex: 1, border: 0, outline: 0, background: 'transparent', fontSize: '0.8rem', color: 'var(--adm-text-title)' }}
            />
          </label>
        )}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {items.length === 0
            ? <div style={{ padding: '32px 16px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Nada para mostrar.</div>
            : items.slice(0, 500).map(row)}
          {items.length > 500 && <div style={{ padding: '10px 16px', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Mostrando 500 de {items.length}. Use a busca para filtrar.</div>}
        </div>
      </div>
    </div>
  );
};

export const DrillProvider: React.FC<{ drill: DrillFn | null; onOpenLead?: (leadId: string) => void; children: React.ReactNode }> = ({ drill, onOpenLead, children }) => {
  const [shown, setShown] = useState<{ key: string; anchor?: DrillAnchor } | null>(null);
  const open = useCallback((k: string, anchor?: DrillAnchor) => setShown({ key: k, anchor }), []);
  const close = useCallback(() => setShown(null), []);
  const value = useMemo(() => ({ open, enabled: Boolean(drill) }), [open, drill]);
  const result = shown && drill ? drill(shown.key) : null;
  return (
    <Ctx.Provider value={value}>
      {children}
      {result && shown && <Popup key={shown.key} result={result} anchor={shown.anchor} onClose={close} onOpenLead={onOpenLead} onDrill={k => setShown(cur => ({ key: k, anchor: cur?.anchor }))} />}
    </Ctx.Provider>
  );
};
