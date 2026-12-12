import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ExternalLink, Search, X } from 'lucide-react';
import type { DrillFn, DrillItem, DrillResult } from '../../../utils/dashboardDrill';

interface DrillCtx { open: (key: string) => void; enabled: boolean }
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
      onClick={e => { e.stopPropagation(); open(k); }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(k); } }}
      style={{ cursor: 'pointer', display: block ? 'block' : 'inline-block', borderRadius: '6px', ...style }}
      className="adm-drill-target"
    >
      {children}
    </span>
  );
};

const Panel: React.FC<{ result: DrillResult; onClose: () => void; onOpenLead?: (id: string) => void }> = ({ result, onClose, onOpenLead }) => {
  const [q, setQ] = useState('');
  const items = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? result.items.filter(i => `${i.name} ${i.detail || ''} ${i.who || ''}`.toLowerCase().includes(term)) : result.items;
  }, [q, result.items]);
  const total = result.sumValue ? result.items.reduce((s, i) => s + (i.value || 0), 0) : null;
  const row = (i: DrillItem) => {
    const clickable = Boolean(i.leadId && onOpenLead);
    return (
      <button
        key={i.id} type="button" disabled={!clickable}
        onClick={() => { if (i.leadId && onOpenLead) { onOpenLead(i.leadId); onClose(); } }}
        style={{
          display: 'flex', alignItems: 'center', gap: '10px', width: '100%', textAlign: 'left', padding: '10px 12px',
          background: 'transparent', border: 0, borderBottom: '1px solid var(--adm-border)', cursor: clickable ? 'pointer' : 'default',
          color: 'var(--adm-text-title)', fontFamily: 'inherit',
        }}
      >
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}</span>
          <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
            {[i.detail, i.who, dateText(i.when)].filter(Boolean).join(' · ')}
          </span>
        </span>
        {i.value !== undefined && <span style={{ fontSize: '0.8rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(i.value)}</span>}
        {clickable && <ExternalLink size={14} color="var(--adm-text-muted)" />}
      </button>
    );
  };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9000, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,42,0.35)' }} />
      <aside
        role="dialog" aria-label={result.title}
        style={{
          position: 'relative', width: 'min(460px, 100%)', height: '100%', display: 'flex', flexDirection: 'column',
          background: 'var(--adm-bg-card)', borderLeft: '1px solid var(--adm-border)', boxShadow: '-12px 0 32px rgba(0,0,0,0.18)',
        }}
      >
        <header style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '16px 16px 10px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{result.title}</h3>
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
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 16px 8px', padding: '0 10px', height: '34px', border: '1px solid var(--adm-border)', borderRadius: '8px' }}>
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
      </aside>
    </div>
  );
};

export const DrillProvider: React.FC<{ drill: DrillFn | null; onOpenLead?: (leadId: string) => void; children: React.ReactNode }> = ({ drill, onOpenLead, children }) => {
  const [key, setKey] = useState<string | null>(null);
  const open = useCallback((k: string) => setKey(k), []);
  const value = useMemo(() => ({ open, enabled: Boolean(drill) }), [open, drill]);
  const result = key && drill ? drill(key) : null;
  return (
    <Ctx.Provider value={value}>
      {children}
      {result && <Panel result={result} onClose={() => setKey(null)} onOpenLead={onOpenLead} />}
    </Ctx.Provider>
  );
};
