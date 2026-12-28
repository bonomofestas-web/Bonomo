import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Lightbulb } from 'lucide-react';

const KEY = 'f5.stageHints.collapsed';
const EVENT = 'f5-stage-hints';

const readCollapsed = () => localStorage.getItem(KEY) === '1';

/** Orientação da etapa no topo da coluna do quadro. Recolher vale para todas as colunas. */
export const StageHintStrip: React.FC<{ hint?: string }> = ({ hint }) => {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const sync = () => setCollapsed(readCollapsed());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);

  const text = hint?.trim();
  if (!text) return null;

  const toggleAll = () => {
    localStorage.setItem(KEY, collapsed ? '0' : '1');
    window.dispatchEvent(new Event(EVENT));
  };
  const long = text.length > 80 || text.includes('\n');
  const link: React.CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent, var(--brand, #3B82F6))', fontSize: '10px', fontWeight: 700 };

  return (
    <div style={{ flexShrink: 0, padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', display: 'flex', flexDirection: 'column', gap: '4px', whiteSpace: 'normal' }}>
      <button type="button" onClick={toggleAll} title={collapsed ? 'Mostrar orientações' : 'Recolher orientações'} style={{ ...link, display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--adm-text-muted)' }}>
        <Lightbulb size={11} />
        <span style={{ flex: 1, textAlign: 'left' }}>Orientação</span>
        {collapsed ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
      </button>
      {!collapsed && (
        <>
          <div style={{
            fontSize: '11px', lineHeight: 1.35, color: 'var(--adm-text-body)', wordBreak: 'break-word', whiteSpace: 'pre-wrap',
            ...(expanded ? { maxHeight: '180px', overflowY: 'auto' } : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }),
          }}>{text}</div>
          {long && <button type="button" onClick={() => setExpanded(v => !v)} style={{ ...link, alignSelf: 'flex-start' }}>{expanded ? 'ver menos' : 'ver mais'}</button>}
        </>
      )}
    </div>
  );
};
