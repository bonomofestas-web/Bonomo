// Calendário compacto do planejamento da agenda: estado do dia pela cor, festas e visitas por marcadores.
import React from 'react';
import { CalendarCheck, ChevronLeft, ChevronRight, PartyPopper } from 'lucide-react';
import { MonthYearSwitcher, formatMonthYear } from '../../ui/MonthYearSwitcher';

export type DayState = 'default' | 'open' | 'closed' | 'pending' | 'outside';
export interface DayItem { id: string; kind: 'party' | 'visit'; title: string; time?: string }

const STATE: Record<DayState, { bg: string; color: string }> = {
  default: { bg: 'transparent', color: 'var(--adm-text-title)' },
  open: { bg: 'rgba(16, 185, 129, 0.16)', color: '#059669' },
  closed: { bg: 'rgba(239, 68, 68, 0.14)', color: '#DC2626' },
  pending: { bg: 'rgba(245, 158, 11, 0.16)', color: '#D97706' },
  outside: { bg: 'transparent', color: 'var(--adm-text-muted)' },
};
const PARTY = '#EC4899';
const VISIT = '#3B82F6';
const dot = (color: string): React.CSSProperties => ({ width: '6px', height: '6px', borderRadius: '50%', background: color, display: 'inline-block' });
const pad = (n: number) => String(n).padStart(2, '0');

interface Props {
  month: Date;
  onMonthChange: (m: Date) => void;
  selected?: string;
  onSelect: (date: string) => void;
  getState: (date: string) => DayState;
  getItems: (date: string) => DayItem[];
  legend: [DayState, string][];
}

export const AgendaMonthCalendar: React.FC<Props> = ({ month, onMonthChange, selected, onSelect, getState, getItems, legend }) => {
  const y = month.getFullYear();
  const m = month.getMonth();
  const leading = (new Date(y, m, 1).getDay() + 6) % 7; // semana começa na segunda
  const total = new Date(y, m + 1, 0).getDate();
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const nav: React.CSSProperties = { width: '30px', height: '30px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };

  return (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '14px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <MonthYearSwitcher year={y} month={m} label={formatMonthYear(month)} onChange={(ny, nm) => onMonthChange(new Date(ny, nm, 1))}
          style={{ fontSize: '0.95rem', fontWeight: 800, textTransform: 'capitalize', color: 'var(--adm-text-title)' }} />
        <button type="button" onClick={() => { onMonthChange(new Date()); onSelect(today); }} style={{ ...nav, width: 'auto', padding: '0 12px', marginLeft: 'auto', fontSize: '0.74rem', fontWeight: 700 }}>Hoje</button>
        <button type="button" aria-label="Mês anterior" onClick={() => onMonthChange(new Date(y, m - 1, 1))} style={nav}><ChevronLeft size={15} /></button>
        <button type="button" aria-label="Próximo mês" onClick={() => onMonthChange(new Date(y, m + 1, 1))} style={nav}><ChevronRight size={15} /></button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
        {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(w => (
          <span key={w} style={{ textAlign: 'center', fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '2px 0' }}>{w}</span>
        ))}
        {Array.from({ length: leading }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const date = `${y}-${pad(m + 1)}-${pad(i + 1)}`;
          const state = getState(date);
          const items = getItems(date);
          const parties = items.filter(x => x.kind === 'party').length;
          const visits = items.length - parties;
          const isSelected = selected === date;
          return (
            <button
              key={date}
              type="button"
              disabled={state === 'outside'}
              onClick={() => onSelect(date)}
              aria-pressed={isSelected}
              title={items.map(x => `${x.time ? `${x.time} ` : ''}${x.title}`).join('\n') || undefined}
              style={{
                height: '48px', borderRadius: '10px', cursor: state === 'outside' ? 'default' : 'pointer', opacity: state === 'outside' ? 0.3 : 1,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px', padding: 0,
                background: STATE[state].bg, color: STATE[state].color, fontSize: '0.84rem', fontWeight: isSelected || date === today ? 900 : 600,
                border: isSelected ? '2px solid var(--adm-accent)' : date === today ? '1px solid var(--adm-accent)' : '1px solid transparent',
              }}
            >
              {i + 1}
              <span style={{ display: 'flex', gap: '3px', height: '6px' }}>
                {parties > 0 && <span style={dot(PARTY)} />}
                {visits > 0 && <span style={dot(VISIT)} />}
              </span>
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '0.7rem', color: 'var(--adm-text-muted)', borderTop: '1px solid var(--adm-border)', paddingTop: '10px' }}>
        {legend.map(([state, label]) => (
          <span key={state} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: state === 'default' ? 'var(--adm-bg-input)' : STATE[state].bg, border: `1px solid ${state === 'default' ? 'var(--adm-border)' : STATE[state].color}` }} />
            {label}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><span style={dot(PARTY)} /> Festa</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><span style={dot(VISIT)} /> Visita ou degustação</span>
      </div>
    </div>
  );
};

/** O que já está marcado no dia selecionado. */
export const DayAgenda: React.FC<{ items: DayItem[] }> = ({ items }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
    <span style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>Neste dia</span>
    {items.length === 0 && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Nada marcado.</span>}
    {items.map(item => (
      <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)', borderLeft: `3px solid ${item.kind === 'party' ? PARTY : VISIT}`, fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>
        {item.kind === 'party' ? <PartyPopper size={13} color={PARTY} /> : <CalendarCheck size={13} color={VISIT} />}
        <span style={{ flex: 1, minWidth: 0, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
        {item.time && <span style={{ color: 'var(--adm-text-muted)' }}>{item.time}</span>}
      </div>
    ))}
  </div>
);
