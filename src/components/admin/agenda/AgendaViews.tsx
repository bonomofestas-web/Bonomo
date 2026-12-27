// Visões da Agenda (Mês, grade de horas para Dia/3/4 dias/Semana, Programação e Ano). Somente leitura.
import React, { useEffect, useRef, useState } from 'react';
import { fromLocalDateStr, toLocalDateStr } from '../../../utils/dateUtils';
import { CalendarClock, CheckSquare, FileCheck, Flag, MapPin, PartyPopper, Plus, UserRound, Utensils } from 'lucide-react';
import { SafeAvatar } from '../SafeAvatar';
import type { AgendaItem, AgendaItemKind } from './agendaTypes';

export const KIND_ICON: Record<AgendaItemKind, React.ElementType> = {
  party: PartyPopper, visit: MapPin, tasting: Utensils, appointment: CalendarClock, task: CheckSquare, availability: CalendarClock, deadline: Flag, closing: FileCheck,
};
export const iconFor = (it: AgendaItem): React.ElementType => (it.personal ? UserRound : KIND_ICON[it.kind]);
const timeText = (it: AgendaItem) => (it.allDay ? '' : `${it.startTime}${it.endTime && it.kind !== 'task' ? ` - ${it.endTime}` : ''}`);

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const WEEKDAYS_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const BORDER = '1px solid var(--adm-border)';
const CARD = 'var(--adm-bg-card)';
const ACCENT = 'var(--adm-accent)';
const HOUR_H = 72;
const TITLE = 'var(--adm-text-title)';
const MUTED = 'var(--adm-text-muted)';

export const addDays = (date: string, n: number): string => {
  const d = fromLocalDateStr(date) || new Date();
  return toLocalDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
const toMin = (t?: string) => { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; };

type OnOpen = (it: AgendaItem) => void;

// Situação sempre visível (selo colorido), em vez de risco no título
const STATUS_COLOR: Record<string, string> = { scheduled: '#2563EB', confirmed: '#0D9488', completed: '#16A34A', rescheduled: '#9333EA', cancelled: '#DC2626', no_show: '#EA580C' };
const TASK_COLOR: Record<string, string> = { 'A fazer': '#2563EB', 'Em andamento': '#D97706', Atrasada: '#DC2626', 'Concluída': '#16A34A' };
const statusOf = (it: AgendaItem): { label: string; color: string } | null => {
  const key = it.statusKey || (it.done ? 'completed' : '');
  let label = it.statusLabel || (it.done ? 'Concluído' : '');
  if (!label) return null;
  // Visita e degustação: quem foi "compareceu"; quem não foi "faltou"
  if (it.kind === 'visit' || it.kind === 'tasting') { if (key === 'completed') label = 'Compareceu'; else if (key === 'no_show') label = 'Faltou'; }
  if (it.kind === 'task' && TASK_COLOR[label]) return { label, color: TASK_COLOR[label] };
  return { label, color: STATUS_COLOR[key] || (it.done ? STATUS_COLOR.completed : it.color) };
};
const StatusPill: React.FC<{ it: AgendaItem; small?: boolean }> = ({ it, small }) => {
  const st = statusOf(it);
  if (!st) return null;
  return (
    <span title={`Situação: ${st.label}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, padding: small ? '0 5px' : '1px 7px', borderRadius: '999px', fontSize: small ? '0.56rem' : '0.62rem', fontWeight: 800, lineHeight: 1.5, background: `${st.color}1F`, color: st.color, border: `1px solid ${st.color}55`, whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.color }} />{st.label}
    </span>
  );
};
/** Fotos dos responsáveis no canto inferior direito (até 3 e "+N"). */
const OwnerAvatars: React.FC<{ it: AgendaItem; size?: number; inline?: boolean }> = ({ it, size = 16, inline }) => {
  const list = it.owners || [];
  if (!list.length) return null;
  const shown = list.slice(0, 3);
  return (
    <div title={list.map(o => o.name).join(', ')} style={{ display: 'flex', alignItems: 'center', justifyContent: inline ? 'flex-start' : 'flex-end', marginTop: inline ? 0 : '1px', flexShrink: 0 }}>
      {shown.map((o, i) => <span key={o.id} style={{ marginLeft: i ? -5 : 0, display: 'inline-flex' }}><SafeAvatar src={o.avatarUrl} name={o.name} size={size} border="1.5px solid var(--adm-bg-card)" /></span>)}
      {list.length > 3 && <span style={{ fontSize: '0.56rem', fontWeight: 800, marginLeft: '3px', color: 'var(--adm-text-muted)' }}>+{list.length - 3}</span>}
    </div>
  );
};
const Chip: React.FC<{ it: AgendaItem; onOpen: OnOpen; compact?: boolean }> = ({ it, onOpen, compact }) => {
  if (it.blockOf) {
    return (
      <div title={it.title} style={{ fontSize: '0.68rem', padding: '2px 6px', marginBottom: '2px', borderRadius: '5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', background: `${it.color}14`, color: it.color, borderLeft: `3px solid ${it.color}`, fontWeight: 600 }}>
        {it.title}{it.occupancy ? ` ${it.occupancy}` : ''}
      </div>
    );
  }
  const bar = it.venueColor || it.color;
  const t = timeText(it);
  return (
    <div role="button" tabIndex={0} onClick={e => { e.stopPropagation(); onOpen(it); }} title={[it.venueName, it.title].filter(Boolean).join(' · ')}
      style={{ cursor: 'pointer', marginBottom: '3px', padding: compact ? '3px 6px' : '3px 6px', borderRadius: '6px', fontSize: '0.7rem', lineHeight: 1.2, display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0,
        background: `${it.color}1F`, border: `1px solid ${it.color}40`, borderLeft: `4px solid ${bar}`, opacity: it.inactive ? 0.78 : 1, color: 'var(--adm-text-title)' }}>
      {!compact && it.venueName && (
        <div style={{ fontSize: '0.6rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.3px', color: bar, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.venueName}</div>
      )}
      <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px' }}>
        <OwnerAvatars it={it} size={compact ? 14 : 16} inline />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{it.title}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
        <StatusPill it={it} small={compact} />
        {!compact && (t || it.subtitle) && (
          <span style={{ fontSize: '0.62rem', fontWeight: 700, color: it.color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{[t, it.inactive ? '' : it.subtitle].filter(Boolean).join(' • ')}</span>
        )}
      </div>
    </div>
  );
};

// ── Mês ──────────────────────────────────────────────────────────────────────
export const MonthView: React.FC<{ cursor: string; byDate: Map<string, AgendaItem[]>; showWeekends: boolean; mobile: boolean; onOpen: OnOpen; onPickDay: (d: string) => void; onCreate?: (date: string) => void }> = ({ cursor, byDate, showWeekends, mobile, onOpen, onPickDay, onCreate }) => {
  const c = fromLocalDateStr(cursor) || new Date();
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const cols = showWeekends ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)).filter(d => cols.includes(d.getDay()));
  const today = toLocalDateStr();
  const max = 2; // mostra 2 itens; os demais viram "+N mais" (abre o dia)
  // Celular: calendário compacto com pontos; o dia escolhido aparece em lista logo abaixo
  if (mobile) {
    const dayItems = new Map([[cursor, byDate.get(cursor) || []]]);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))`, border: BORDER, borderRadius: '12px', overflow: 'hidden', background: CARD, padding: '2px', flexShrink: 0 }}>
          {cols.map(w => <div key={w} style={{ padding: '4px 0', fontSize: '0.66rem', fontWeight: 700, textAlign: 'center', color: MUTED }}>{WEEKDAYS_SHORT[w]}</div>)}
          {cells.map(d => {
            const key = toLocalDateStr(d);
            const list = (byDate.get(key) || []).filter(i => !i.blockOf);
            const selected = key === cursor;
            return (
              <button key={key} type="button" aria-pressed={selected} onClick={() => onPickDay(key)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px', height: '44px', padding: 0, border: 'none', borderRadius: '10px', background: selected ? 'var(--adm-accent-bg)' : 'transparent', opacity: d.getMonth() === c.getMonth() ? 1 : 0.4, cursor: 'pointer' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '50%', fontSize: '0.86rem', fontWeight: 600, background: key === today ? ACCENT : 'transparent', color: key === today ? '#fff' : TITLE }}>{d.getDate()}</span>
                <span style={{ display: 'flex', gap: '3px', height: '5px' }}>
                  {list.slice(0, 4).map(it => <span key={it.id} style={{ width: '5px', height: '5px', borderRadius: '50%', background: it.color }} />)}
                </span>
              </button>
            );
          })}
        </div>
        <ScheduleView dates={[cursor]} byDate={dayItems} mobile onOpen={onOpen} emptyText="Nada agendado neste dia." />
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))`, gridTemplateRows: mobile ? 'auto repeat(6, minmax(0, 1fr))' : 'auto repeat(6, minmax(158px, auto))', border: BORDER, borderRadius: '12px', overflow: 'hidden', background: CARD, flexShrink: 0, minHeight: mobile ? '420px' : undefined }}>
      {cols.map(w => <div key={w} style={{ padding: '6px', fontSize: '0.68rem', fontWeight: 700, textAlign: 'center', color: MUTED, borderBottom: BORDER }}>{WEEKDAYS_SHORT[w]}</div>)}
      {cells.map(d => {
        const key = toLocalDateStr(d);
        const list = (byDate.get(key) || []).filter(i => !(i.blockOf === 'blocked'));
        const inMonth = d.getMonth() === c.getMonth();
        return (
          <div key={key} onClick={() => onPickDay(key)} style={{ padding: '3px', minWidth: 0, overflow: mobile ? 'hidden' : 'visible', borderRight: BORDER, borderBottom: BORDER, opacity: inMonth ? 1 : 0.45, cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '2px', position: 'relative' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px', borderRadius: '50%', fontSize: '0.75rem', fontWeight: 600, background: key === today ? ACCENT : 'transparent', color: key === today ? '#fff' : TITLE }}>{d.getDate()}</span>
              {onCreate && !mobile && <button type="button" aria-label="Nova tarefa pessoal neste dia" title="Nova tarefa pessoal" onClick={e => { e.stopPropagation(); onCreate(key); }} style={{ position: 'absolute', right: 0, top: 0, background: 'transparent', border: 'none', color: MUTED, cursor: 'pointer', padding: '2px', display: 'inline-flex' }}><Plus size={13} /></button>}
            </div>
            {list.slice(0, max).map(it => <Chip key={it.id} it={it} onOpen={onOpen} compact={mobile} />)}
            {list.length > max && <div role="button" tabIndex={0} onClick={e => { e.stopPropagation(); onPickDay(key); }} style={{ fontSize: '0.72rem', fontWeight: 700, color: ACCENT, padding: '3px 6px', borderRadius: '6px', background: 'var(--adm-accent-bg)', cursor: 'pointer', textAlign: 'center' }}>+{list.length - max} mais</div>}
          </div>
        );
      })}
    </div>
  );
};

// ── Grade de horas (Dia, 3 dias, 4 dias, Semana) ─────────────────────────────
export const TimeGridView: React.FC<{ days: string[]; byDate: Map<string, AgendaItem[]>; mobile: boolean; onOpen: OnOpen; onPickDay: (d: string) => void; onCreate?: (date: string, time?: string) => void; onQuickCreate?: (date: string, time: string, title: string) => void }> = ({ days, byDate, mobile, onOpen, onPickDay, onCreate, onQuickCreate }) => {
  const scroller = useRef<HTMLDivElement>(null);
  // Marcação rápida: clicar num horário abre um campo no próprio quadrado; Enter cria a tarefa sem abrir a janela
  const [draft, setDraft] = useState<{ date: string; time: string } | null>(null);
  const [draftText, setDraftText] = useState('');
  const today = toLocalDateStr();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const firstDay = days[0];
  const hasToday = days.includes(today);
  // Abre perto de agora (ou 07:00); depois a tela rola livre até 23:00
  useEffect(() => { scroller.current?.scrollIntoView({ block: 'start' }); }, [firstDay, hasToday, days.length]);
  const gutter = mobile ? 38 : 52;

  const layout = (list: AgendaItem[]) => {
    const lanes: number[] = [];
    return list.map(it => {
      const s = toMin(it.startTime);
      let e = it.endTime ? toMin(it.endTime) : s + 60;
      if (e <= s) e = s + 30;
      let lane = lanes.findIndex(end => end <= s);
      if (lane < 0) { lane = lanes.length; lanes.push(e); } else lanes[lane] = e;
      return { it, s, e, lane };
    }).map((x, _i, arr) => ({ ...x, lanes: Math.max(...arr.map(a => a.lane)) + 1 }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', border: BORDER, borderRadius: '12px', background: CARD }}>
      <div style={{ display: 'grid', gridTemplateColumns: `${gutter}px repeat(${days.length}, minmax(0, 1fr))`, borderBottom: BORDER, position: 'sticky', top: 0, zIndex: 30, background: CARD, borderRadius: '12px 12px 0 0' }}>
        <div />
        {days.map(d => {
          const dt = fromLocalDateStr(d)!;
          const allDay = (byDate.get(d) || []).filter(i => i.allDay);
          return (
            <div key={d} style={{ borderLeft: BORDER, padding: '4px', minWidth: 0 }}>
              <div onClick={() => onPickDay(d)} style={{ textAlign: 'center', cursor: 'pointer' }}>
                <div style={{ fontSize: '0.65rem', fontWeight: 700, color: d === today ? ACCENT : MUTED }}>{WEEKDAYS_SHORT[dt.getDay()]}</div>
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '50%', fontSize: '0.95rem', fontWeight: 600, background: d === today ? ACCENT : 'transparent', color: d === today ? '#fff' : TITLE }}>{dt.getDate()}</span>
              </div>
              {allDay.slice(0, 3).map(it => <Chip key={it.id} it={it} onOpen={onOpen} compact={mobile} />)}
              {allDay.length > 3 && <div style={{ fontSize: '0.64rem', color: MUTED }}>+{allDay.length - 3}</div>}
            </div>
          );
        })}
      </div>
      <div style={{ position: 'relative', zIndex: 0, isolation: 'isolate' }}>
        <div ref={scroller} aria-hidden="true" style={{ position: 'absolute', top: Math.max(0, (hasToday ? Math.max(0, nowMin - 60) : 7 * 60) / 60 * HOUR_H), height: 1, width: 1, scrollMarginTop: '150px', pointerEvents: 'none' }} />
        <div style={{ display: 'grid', gridTemplateColumns: `${gutter}px repeat(${days.length}, minmax(0, 1fr))`, height: HOUR_H * 24, position: 'relative' }}>
          <div>
            {Array.from({ length: 24 }, (_, h) => <div key={h} style={{ height: HOUR_H, fontSize: '0.62rem', color: MUTED, textAlign: 'right', paddingRight: '6px', transform: 'translateY(-6px)' }}>{h ? `${String(h).padStart(2, '0')}:00` : ''}</div>)}
          </div>
          {days.map(d => {
            const timed = (byDate.get(d) || []).filter(i => !i.allDay && i.startTime);
            const blocks = timed.filter(i => i.blockOf);
            const items = layout(timed.filter(i => !i.blockOf));
            return (
              <div key={d} onClick={onCreate ? e => { const r = e.currentTarget.getBoundingClientRect(); const h = Math.min(23, Math.max(0, Math.floor((e.clientY - r.top) / HOUR_H))); const t = `${String(h).padStart(2, '0')}:00`; if (onQuickCreate) { setDraft({ date: d, time: t }); setDraftText(''); } else onCreate(d, t); } : undefined} style={{ position: 'relative', borderLeft: BORDER, cursor: onCreate ? 'cell' : undefined, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_H - 1}px, var(--adm-border, #334155) ${HOUR_H - 1}px, var(--adm-border, #334155) ${HOUR_H}px)` }}>
                {blocks.map(b => {
                  const top = toMin(b.startTime) / 60 * HOUR_H;
                  const h = Math.max(24, (toMin(b.endTime) - toMin(b.startTime)) / 60 * HOUR_H);
                  return <div key={b.id} style={{ position: 'absolute', left: 0, right: 0, top, height: h, background: `${b.color}1F`, borderLeft: `3px solid ${b.color}`, fontSize: '0.62rem', color: b.color, padding: '2px 4px', overflow: 'hidden', pointerEvents: 'none' }}>{b.title}{b.occupancy ? ` · ${b.occupancy}` : ''}</div>;
                })}
                {items.map(({ it, s, e, lane, lanes }) => {
                  const boxH = Math.max(22, (e - s) / 60 * HOUR_H - 2);
                  return (
                    <div key={it.id} role="button" tabIndex={0} onClick={ev => { ev.stopPropagation(); onOpen(it); }} title={it.title}
                      style={{ position: 'absolute', top: s / 60 * HOUR_H, height: Math.max(22, (e - s) / 60 * HOUR_H - 2), left: `calc(${lane * Math.min(16, 56 / Math.max(1, lanes - 1))}% + 2px)`, width: `calc(${100 - (lanes - 1) * Math.min(16, 56 / Math.max(1, lanes - 1))}% - 4px)`, boxShadow: lanes > 1 ? '-3px 2px 8px rgba(0,0,0,0.22)' : undefined, background: `linear-gradient(${it.color}2E, ${it.color}2E), ${CARD}`, border: `1px solid ${it.color}40`, borderLeft: `4px solid ${it.venueColor || it.color}`, color: 'var(--adm-text-title)', borderRadius: '6px', padding: '2px 5px', fontSize: '0.7rem', overflow: 'hidden', cursor: 'pointer', filter: it.inactive ? 'saturate(0.6)' : undefined, boxSizing: 'border-box', zIndex: 1 + lane }}>
                      {it.venueName && boxH >= 44 && <div style={{ fontSize: '0.58rem', fontWeight: 800, textTransform: 'uppercase', color: it.venueColor || it.color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.venueName}</div>}
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', fontWeight: 700 }}>{boxH >= 30 && <OwnerAvatars it={it} size={14} inline />}<span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.startTime} {it.title}</span></div>
                      {boxH >= 30 && <div style={{ marginTop: '1px' }}><StatusPill it={it} small /></div>}
                                            {it.subtitle && boxH >= 58 && <div style={{ fontSize: '0.62rem', fontWeight: 700, color: it.color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.subtitle}</div>}
                    </div>
                  );
                })}
                {draft && draft.date === d && onQuickCreate && (
                  <div onClick={ev => ev.stopPropagation()} style={{ position: 'absolute', left: 2, right: 2, top: toMin(draft.time) / 60 * HOUR_H, height: HOUR_H - 2, zIndex: 20, background: 'var(--adm-bg-card, #fff)', border: '2px solid var(--adm-accent, #14A9D7)', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.25)', padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4, boxSizing: 'border-box' }}>
                    <span style={{ fontSize: '0.62rem', fontWeight: 800, color: MUTED }}>{draft.time} · Enter cria, Esc cancela</span>
                    <input autoFocus value={draftText} onChange={ev => setDraftText(ev.target.value)} placeholder="Escreva o compromisso"
                      onKeyDown={ev => {
                        if (ev.key === 'Escape') { setDraft(null); return; }
                        if (ev.key === 'Enter' && draftText.trim()) { onQuickCreate(draft.date, draft.time, draftText.trim()); setDraft(null); setDraftText(''); }
                      }}
                      onBlur={() => { if (!draftText.trim()) setDraft(null); }}
                      style={{ border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 700, width: '100%' }} />
                    <button type="button" onMouseDown={ev => ev.preventDefault()} onClick={() => { onCreate?.(draft.date, draft.time); setDraft(null); }} style={{ alignSelf: 'flex-start', background: 'transparent', border: 'none', color: 'var(--adm-accent, #14A9D7)', fontSize: '0.64rem', fontWeight: 800, cursor: 'pointer', padding: 0 }}>Mais detalhes</button>
                  </div>
                )}
                {d === today && <div style={{ position: 'absolute', left: 0, right: 0, top: nowMin / 60 * HOUR_H, height: '2px', background: '#EF4444', pointerEvents: 'none', zIndex: 2 }} />}
              </div>
            );
          })}
        </div>
        <div className="f5-mobile-scroll-end" aria-hidden="true" />
      </div>
    </div>
  );
};

// ── Programação ──────────────────────────────────────────────────────────────
export const ScheduleView: React.FC<{ dates: string[]; byDate: Map<string, AgendaItem[]>; mobile: boolean; onOpen: OnOpen; emptyText: string }> = ({ dates, byDate, onOpen, emptyText }) => {
  const today = toLocalDateStr();
  const days = dates.filter(d => (byDate.get(d) || []).some(i => !i.blockOf));
  if (!days.length) return <div style={{ padding: '48px 20px', textAlign: 'center', color: MUTED, border: BORDER, borderRadius: '12px', background: CARD, fontSize: '0.9rem' }}>{emptyText}</div>;
  return (
    <div style={{ border: BORDER, borderRadius: '12px', background: CARD, padding: '4px 12px' }}>
      {days.map(d => {
        const dt = fromLocalDateStr(d)!;
        return (
          <div key={d} style={{ display: 'flex', gap: '14px', padding: '10px 4px', borderBottom: BORDER }}>
            <div style={{ width: '64px', flexShrink: 0, textAlign: 'center' }}>
              <div style={{ fontSize: '0.62rem', fontWeight: 700, color: d === today ? ACCENT : MUTED }}>{WEEKDAYS_SHORT[dt.getDay()]}</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 600, color: d === today ? ACCENT : TITLE }}>{dt.getDate()}</div>
              <div style={{ fontSize: '0.62rem', color: MUTED }}>{MONTHS[dt.getMonth()].slice(0, 3)} {dt.getFullYear()}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              {(byDate.get(d) || []).filter(i => !i.blockOf).map(it => {
                const Icon = iconFor(it);
                return (
                  <div key={it.id} role="button" tabIndex={0} onClick={() => onOpen(it)} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', minHeight: '44px', marginBottom: '4px', borderRadius: '10px', cursor: 'pointer', background: `${it.color}1A`, border: `1px solid ${it.color}33`, borderLeft: `4px solid ${it.venueColor || it.color}` }}>
                    <span style={{ fontSize: '0.78rem', color: MUTED, width: '84px', flexShrink: 0 }}>{it.allDay ? 'Dia todo' : `${it.startTime}${it.endTime ? ` – ${it.endTime}` : ''}`}</span>
                    <OwnerAvatars it={it} size={26} inline />
                    <Icon size={14} color={it.color} style={{ flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.85rem', color: TITLE, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</div>
                      <div style={{ fontSize: '0.68rem', color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[it.venueName, it.subtitle].filter(Boolean).join(' · ')}</div>
                    </div>
                    <StatusPill it={it} />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="f5-mobile-scroll-end" aria-hidden="true" />
    </div>
  );
};

// ── Ano ──────────────────────────────────────────────────────────────────────
export const YearView: React.FC<{ year: number; byDate: Map<string, AgendaItem[]>; mobile: boolean; onPickMonth: (d: string) => void; onPickDay: (d: string) => void }> = ({ year, byDate, mobile, onPickMonth, onPickDay }) => {
  const today = toLocalDateStr();
  return (
    <div style={{ border: BORDER, borderRadius: '12px', background: CARD, padding: mobile ? '16px' : '28px 32px', display: 'grid', gridTemplateColumns: `repeat(${mobile ? 2 : 4}, minmax(0, 1fr))`, gap: mobile ? '24px 18px' : '40px 36px' }}>
      {MONTHS.map((name, m) => {
        const first = new Date(year, m, 1);
        const total = new Date(year, m + 1, 0).getDate();
        const cells: (number | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
        return (
          <div key={name}>
            <div onClick={() => onPickMonth(toLocalDateStr(first))} style={{ fontWeight: 700, fontSize: '0.85rem', color: TITLE, textTransform: 'capitalize', cursor: 'pointer', marginBottom: '4px' }}>{name}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: mobile ? '2px' : '6px 4px', fontSize: mobile ? '0.7rem' : '0.8rem', textAlign: 'center', justifyItems: 'center' }}>
              {cells.map((n, i) => {
                if (!n) return <div key={i} />;
                const key = toLocalDateStr(new Date(year, m, n));
                const has = (byDate.get(key) || []).some(x => !x.blockOf);
                return <div key={i} onClick={() => onPickDay(key)} style={{ cursor: 'pointer', width: mobile ? '24px' : '30px', height: mobile ? '24px' : '30px', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: key === today ? ACCENT : has ? 'var(--adm-accent-bg)' : 'transparent', color: key === today ? '#fff' : TITLE, fontWeight: has ? 700 : 400 }}>{n}</div>;
              })}
            </div>
          </div>
        );
      })}
      <div className="f5-mobile-scroll-end" aria-hidden="true" style={{ gridColumn: '1 / -1' }} />
    </div>
  );
};
