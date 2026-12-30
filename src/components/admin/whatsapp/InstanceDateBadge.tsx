// Selo fixo no topo da conversa: o dia que está sendo lido, a foto e o WhatsApp. O número aparece ao passar o mouse.
import React, { useEffect, useState } from 'react';

const label = (iso: string) => {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  return days === 0 ? 'Hoje' : days === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export const InstanceDateBadge: React.FC<{
  containerRef: React.RefObject<HTMLDivElement | null>; name: string; phone?: string; online: boolean; icon: React.ReactNode; isDarkMode: boolean;
}> = ({ containerRef, name, phone, online, icon, isDarkMode }) => {
  const [day, setDay] = useState('');
  const [open, setOpen] = useState(false);

  // o dia lido é o do último separador de data que já passou pelo topo da conversa
  const update = () => {
    const box = containerRef.current;
    if (!box) return;
    const marks = [...box.querySelectorAll<HTMLElement>('[data-day]')];
    const limit = box.getBoundingClientRect().top + 48;
    let current = marks[0];
    for (const mark of marks) { if (mark.getBoundingClientRect().top > limit) break; current = mark; }
    setDay(current?.dataset.day ? label(current.dataset.day) : '');
  };
  useEffect(() => { update(); });
  useEffect(() => {
    const box = containerRef.current;
    box?.addEventListener('scroll', update, { passive: true });
    return () => box?.removeEventListener('scroll', update);
  }, [containerRef]);

  return (
    <div className="f5-date-badge" style={{ position: 'sticky', top: 0, zIndex: 8, display: 'flex', justifyContent: 'center', marginBottom: 8, pointerEvents: 'none' }}>
      <div
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onClick={() => setOpen(v => !v)}
        style={{
          pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, padding: '4px 12px', borderRadius: 20, maxWidth: '92%', userSelect: 'none',
          background: isDarkMode ? 'rgba(30, 41, 59, 0.94)' : 'rgba(255, 255, 255, 0.96)', fontSize: '0.7rem', color: 'var(--adm-text-title)',
          border: isDarkMode ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.08)', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontVariantNumeric: 'tabular-nums',
        }}
      >
        {day && <><span style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{day}</span><span style={{ width: 1, height: 12, background: 'var(--adm-border)' }} /></>}
        <span style={{ display: 'inline-flex', flexShrink: 0 }}>{icon}</span>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: online ? '#10B981' : '#EF4444', flexShrink: 0 }} />
        <span style={{ fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
        {phone && (
          <span style={{ color: 'var(--adm-text-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', maxWidth: open ? 180 : 0, marginLeft: open ? 0 : -7, opacity: open ? 1 : 0, transition: 'max-width 0.25s ease, opacity 0.2s ease' }}>
            • {phone}
          </span>
        )}
      </div>
    </div>
  );
};
