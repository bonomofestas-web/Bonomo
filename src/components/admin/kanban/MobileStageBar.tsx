import React, { useEffect, useRef } from 'react';

export interface MobileStage {
  id: string;
  title: string;
  color: string;
  count: string;
}

interface MobileStageBarProps {
  stages: MobileStage[];
  activeId: string | null;
  onSelect: (id: string) => void;
}

/** Kanban no celular: uma etapa por vez, escolhida pelos chips do topo. */
export const MobileStageBar: React.FC<MobileStageBarProps> = ({ stages, activeId, onSelect }) => {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    const chip = bar?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (bar && chip) bar.scrollTo({ left: chip.offsetLeft - (bar.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
  }, [activeId]);

  return (
    <div ref={barRef} role="tablist" data-no-swipe className="hide-scrollbar" style={{ position: 'relative', display: 'flex', gap: '6px', overflowX: 'auto', padding: '8px 12px', flexShrink: 0, borderBottom: '1px solid var(--adm-border)' }}>
      {stages.map(stage => {
        const active = stage.id === activeId;
        return (
          <button
            key={stage.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(stage.id)}
            style={{ display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0, height: '40px', padding: '0 14px', borderRadius: '20px', border: `1.5px solid ${active ? stage.color : 'var(--adm-border)'}`, background: active ? 'var(--adm-bg-card)' : 'transparent', color: active ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', fontSize: '0.84rem', fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer' }}
          >
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: stage.color }} />
            {stage.title}
            <span style={{ fontSize: '0.74rem', fontWeight: 800, color: active ? stage.color : 'var(--adm-text-muted)' }}>{stage.count}</span>
          </button>
        );
      })}
    </div>
  );
};

/** Arrastar o dedo de lado na coluna troca para a etapa vizinha. */
export const useStageSwipe = (ids: string[], activeId: string | null, onSelect: (id: string) => void) => {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      start.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const from = start.current;
      start.current = null;
      if (!from || !activeId) return;
      const dx = e.changedTouches[0].clientX - from.x;
      const dy = e.changedTouches[0].clientY - from.y;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      const next = ids[ids.indexOf(activeId) + (dx < 0 ? 1 : -1)];
      if (next) onSelect(next);
    },
  };
};
