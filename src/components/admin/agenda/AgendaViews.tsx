// Visões da Agenda (Mês, grade de horas para Dia/3/4 dias/Semana, Programação e Ano). Somente leitura.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fromLocalDateStr, toLocalDateStr } from '../../../utils/dateUtils';
import { CalendarClock, Check, CheckSquare, FileCheck, Flag, MapPin, PartyPopper, Plus, Sparkles, UserRound, Utensils, X } from 'lucide-react';
import { SafeAvatar } from '../SafeAvatar';
import { PartyBanner, partyIcon } from './PartyBanner';
import { artOf, coverById, partyCover, zoomStyle } from './coverCatalog';
import type { AgendaItem, AgendaItemKind } from './agendaTypes';

export const KIND_ICON: Record<AgendaItemKind, React.ElementType> = {
  party: PartyPopper, visit: MapPin, tasting: Utensils, appointment: CalendarClock, task: CheckSquare, availability: CalendarClock, deadline: Flag, closing: FileCheck,
};
export const iconFor = (it: AgendaItem): React.ElementType => (it.personal ? UserRound : it.kind === 'party' ? partyIcon(it.title, it.subtitle) : KIND_ICON[it.kind]);
const timeText = (it: AgendaItem) => (it.allDay ? '' : `${it.startTime}${it.endTime && it.kind !== 'task' ? ` - ${it.endTime}` : ''}`);

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const WEEKDAYS_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const BORDER = '1px solid var(--adm-border)';
const CARD = 'var(--adm-bg-card)';
const ACCENT = 'var(--adm-accent)';
const HOUR_H = 100;
// Cada informação da ficha ocupa a própria linha
const LINE: React.CSSProperties = { fontSize: '0.64rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, maxWidth: '100%' };
const TWO_LINES: React.CSSProperties = { minWidth: 0, flex: 1, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere' };
const TITLE = 'var(--adm-text-title)';
const MUTED = 'var(--adm-text-muted)';

export const addDays = (date: string, n: number): string => {
  const d = fromLocalDateStr(date) || new Date();
  return toLocalDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
const toMin = (t?: string) => { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; };

type OnOpen = (it: AgendaItem) => void;

/** Selo dos itens feitos ou pedidos por um avatar de IA (a cor do bloco continua sendo a do tipo). */
export const AiMark: React.FC<{ iconOnly?: boolean }> = ({ iconOnly }) => (
  <span title="Feito por avatar de IA" style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0, color: MUTED, ...(iconOnly ? {} : { padding: '0 4px', borderRadius: '5px', fontSize: '0.54rem', fontWeight: 800, lineHeight: 1.5, border: BORDER }) }}>
    <Sparkles size={iconOnly ? 11 : 9} />{!iconOnly && 'IA'}
  </span>
);
/** Ícone do tipo na cor do tipo: identifica sem depender só da cor. */
const KindMark: React.FC<{ it: AgendaItem }> = ({ it }) => {
  const Icon = iconFor(it);
  return <Icon size={12} color={it.color} style={{ flexShrink: 0 }} />;
};

// Situação sempre visível, em vez de risco no título
const statusOf = (it: AgendaItem): { label: string; color: string } | null => {
  const key = it.statusKey || (it.done ? 'completed' : '');
  let label = it.statusLabel || (it.done ? 'Concluído' : '');
  if (!label) return null;
  // Visita e degustação: quem foi "compareceu"; quem não foi "faltou"
  if (it.kind === 'visit' || it.kind === 'tasting') { if (key === 'completed') label = 'Compareceu'; else if (key === 'no_show') label = 'Faltou'; }
  const color = /^Atrasad|^Cancelad/.test(label) ? '#DC2626' : label === 'Faltou' ? '#EA580C' : /^Conclu|^Compareceu/.test(label) || it.done ? '#16A34A' : MUTED;
  return { label, color };
};
const StatusText: React.FC<{ it: AgendaItem }> = ({ it }) => {
  const st = statusOf(it);
  if (!st) return null;
  return <span title={`Situação: ${st.label}`} style={{ flexShrink: 0, color: st.color, fontWeight: st.color === MUTED ? 600 : 800, whiteSpace: 'nowrap' }}>{st.label}</span>;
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
/** O tipo já está no ícone: tira "Degustação Gastronômica •", "Visita comercial ·" etc. e deixa o nome. */
const shortTitle = (it: AgendaItem) => {
  if (it.kind !== 'tasting' && it.kind !== 'visit' && it.kind !== 'appointment') return it.title;
  const prefix = /^(degusta[çc][ãa]o(\s+gastron[ôo]mica)?|visita(\s+comercial)?|compromisso)\s*[·•:–-]\s*/i;
  let t = it.title;
  while (prefix.test(t)) t = t.replace(prefix, '');
  return t || it.title;
};
const isLate = (it: AgendaItem) => /^Atrasad/.test(it.statusLabel || '');
const isOff = (it: AgendaItem) => it.statusKey === 'cancelled' || it.statusKey === 'rescheduled';
/** Situação como sinal pequeno; o que está apenas agendado não mostra nada. */
const Signal: React.FC<{ it: AgendaItem }> = ({ it }) => {
  if (it.statusKey === 'no_show') return <X size={11} color="#EA580C" strokeWidth={3} aria-label="Faltou" style={{ flexShrink: 0 }} />;
  if (it.done) return <Check size={11} color="#16A34A" strokeWidth={3} aria-label="Concluído" style={{ flexShrink: 0 }} />;
  if (isLate(it)) return <span aria-label="Atrasado" style={{ width: 6, height: 6, borderRadius: '50%', background: '#DC2626', flexShrink: 0 }} />;
  return null;
};
const ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '5px', height: '22px', marginBottom: '1px', padding: '0 5px', borderRadius: '5px', minWidth: 0, cursor: 'pointer', color: TITLE, fontSize: '0.72rem', boxSizing: 'border-box' };
const ELLIPSIS: React.CSSProperties = { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const TIME: React.CSSProperties = { flexShrink: 0, color: MUTED, fontWeight: 500, fontSize: '0.68rem' };

/** Uma linha por item: ícone, hora, nome e sinal. Dia inteiro (festa, prazo) vira barra preenchida. */
const Chip: React.FC<{ it: AgendaItem; onOpen: OnOpen; stripe?: boolean }> = ({ it, onOpen, stripe }) => {
  if (it.blockOf) {
    return <div title={it.title} style={{ ...ROW, ...ELLIPSIS, color: MUTED, cursor: 'default' }}>{it.title}{it.occupancy ? ` ${it.occupancy}` : ''}</div>;
  }
  const bar = it.allDay && it.kind !== 'task';
  return (
    <div role="button" tabIndex={0} className={bar ? undefined : 'f5-agenda-row'} onClick={e => { e.stopPropagation(); onOpen(it); }} title={[it.venueName, timeText(it), it.title, statusOf(it)?.label].filter(Boolean).join(' · ')}
      style={{ ...ROW, ...(bar ? { background: `${it.color}26` } : it.milestone ? { background: `${it.color}14` } : {}), ...(stripe && it.venueColor ? { boxShadow: `inset 2px 0 0 ${it.venueColor}` } : {}), opacity: it.inactive ? 0.55 : 1 }}>
      <KindMark it={it} />
      {!it.allDay && <span style={TIME}>{it.startTime}</span>}
      <span style={{ ...ELLIPSIS, fontWeight: bar ? 700 : 600 }}>{shortTitle(it)}</span>
      {it.ai && <AiMark iconOnly />}
      <Signal it={it} />
    </div>
  );
};

/** Capa do marco (festa, agendamento ou prazo). */
const Cover: React.FC<{ it: AgendaItem; onOpen: OnOpen; height: number }> = ({ it, onOpen, height }) => (
  <PartyBanner title={it.title} type={it.subtitle} date={it.date} line={[timeText(it), it.venueName, it.statusLabel].filter(Boolean).join(' · ')} height={height} auto={it.coverAuto} cover={it.cover} look={it.look}
    footer={it.owners?.length || it.ai ? <><OwnerAvatars it={it} size={22} inline />{it.ai && <AiMark />}</> : undefined} onClick={() => onOpen(it)} style={{ marginBottom: '4px' }} />
);
/** Miniatura da capa nos blocos de Dia e 3 dias. */
const CoverThumb: React.FC<{ it: AgendaItem; size: number }> = ({ it, size }) => {
  const art = artOf(it.cover, (it.coverAuto && coverById(it.coverAuto)) || partyCover(it.title, it.subtitle));
  const fade = 'linear-gradient(90deg, transparent, #000 45%)';
  return (
    <span style={{ position: 'absolute', right: 0, bottom: 0, height: size, width: size * 1.5, overflow: 'hidden', maskImage: fade, WebkitMaskImage: fade, borderRadius: '0 0 5px 0', pointerEvents: 'none', opacity: 0.95 }}>
      <img src={art.src} alt="" loading="lazy" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: `85% ${art.focus}%`, ...zoomStyle(art) }} />
    </span>
  );
};

/** Linha completa de um item (Programação e painel do dia). */
const DetailRow: React.FC<{ it: AgendaItem; onOpen: OnOpen; narrow?: boolean }> = ({ it, onOpen, narrow }) => {
  const Icon = iconFor(it);
  return (
    <div role="button" tabIndex={0} onClick={() => onOpen(it)} style={{ display: 'flex', alignItems: 'center', gap: narrow ? '8px' : '10px', padding: narrow ? '6px 8px' : '8px 10px', minHeight: '44px', marginBottom: '4px', borderRadius: '10px', cursor: 'pointer', border: BORDER, borderLeft: `3px solid ${it.color}`, opacity: it.inactive ? 0.6 : 1 }}>
      <span style={{ fontSize: '0.78rem', color: MUTED, width: narrow ? '36px' : '84px', flexShrink: 0 }}>{it.allDay ? (narrow ? '' : 'Dia todo') : narrow ? it.startTime : `${it.startTime}${it.endTime ? ` – ${it.endTime}` : ''}`}</span>
      <OwnerAvatars it={it} size={narrow ? 20 : 26} inline />
      <Icon size={14} color={it.color} style={{ flexShrink: 0 }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: narrow ? '0.8rem' : '0.85rem', color: TITLE, fontWeight: 700 }}><span style={narrow ? TWO_LINES : ELLIPSIS}>{shortTitle(it)}</span>{it.ai && <AiMark />}</div>
        <div style={{ fontSize: '0.68rem', color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[it.venueName, it.subtitle].filter(Boolean).join(' · ')}</div>
      </div>
      <span style={{ fontSize: '0.68rem' }}><StatusText it={it} /></span>
    </div>
  );
};

/** Vários no mesmo horário: cabeçalho com o total e cada nome clicável. */
const GroupBlock: React.FC<{ items: AgendaItem[]; onOpen: OnOpen }> = ({ items, onOpen }) => (
  <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '3px' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 800, flexShrink: 0 }}>
      <KindMark it={items[0]} />
      <span style={ELLIPSIS}>{items[0].startTime} · {items.length} {items[0].kind === 'task' ? 'tarefas' : 'degustações'}{items[0].venueName && <span style={{ color: items[0].venueColor || MUTED }}> · {items[0].venueName}</span>}</span>
    </div>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignContent: 'flex-start', gap: '3px', overflowY: 'auto', minHeight: 0 }}>
      {items.map(m => (
        <button key={m.id} type="button" onClick={e => { e.stopPropagation(); onOpen(m); }} title={[m.title, statusOf(m)?.label].filter(Boolean).join(' · ')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', maxWidth: '100%', padding: '1px 6px', borderRadius: '6px', border: BORDER, background: 'transparent', color: TITLE, fontFamily: 'inherit', fontSize: '0.66rem', fontWeight: 600, cursor: 'pointer', opacity: m.inactive ? 0.55 : 1 }}>
          <OwnerAvatars it={m} size={13} inline />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shortTitle(m)}</span>
          {m.ai && <AiMark iconOnly />}
          <Signal it={m} />
        </button>
      ))}
    </div>
  </div>
);

const DAY_GROUPS: { label: string; kinds: AgendaItemKind[] }[] = [
  { label: 'Festas', kinds: ['party'] },
  { label: 'Prazos e contratos', kinds: ['deadline', 'closing'] },
  { label: 'Degustações', kinds: ['tasting'] },
  { label: 'Visitas', kinds: ['visit'] },
  { label: 'Compromissos', kinds: ['appointment'] },
  { label: 'Tarefas', kinds: ['task'] },
];
/** Uma linha por item na janela do dia: hora, nome, situação e responsáveis. */
const CompactRow: React.FC<{ it: AgendaItem; onOpen: OnOpen; venue: boolean }> = ({ it, onOpen, venue }) => (
  <div role="button" tabIndex={0} className="f5-agenda-row" onClick={() => onOpen(it)} title={[it.venueName, timeText(it), it.title, statusOf(it)?.label].filter(Boolean).join(' · ')}
    style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '28px', padding: '2px 6px', borderRadius: '6px', borderLeft: `3px solid ${it.color}`, marginBottom: '2px', cursor: 'pointer', color: TITLE, fontSize: '0.76rem', opacity: it.inactive ? 0.55 : 1 }}>
    {!it.allDay && <span style={{ ...TIME, width: '34px' }}>{it.startTime}</span>}
    <span style={{ ...ELLIPSIS, fontWeight: 600 }}>{shortTitle(it)}</span>
    {venue && it.venueName && <span style={{ fontSize: '0.64rem', color: it.venueColor || MUTED, fontWeight: 700, maxWidth: '84px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>{it.venueName}</span>}
    {it.ai && <AiMark iconOnly />}
    <Signal it={it} />
    <OwnerAvatars it={it} size={16} inline />
  </div>
);

/** Janela presa ao ponto clicado: fica dentro do calendário e rola junto com ele. */
const PinnedPanel: React.FC<{ at: { x: number; y: number }; onClose: () => void; children: React.ReactNode }> = ({ at, onClose, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const wrap = el?.offsetParent as HTMLElement | null;
    if (!el || !wrap) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const clickOnScreen = wrap.getBoundingClientRect().top + at.y;
    // abre para baixo; sem espaço na tela, para cima
    const up = clickOnScreen + h + 12 > window.innerHeight && clickOnScreen - h - 12 > 0;
    setPos({ top: Math.max(0, up ? at.y - h - 6 : at.y + 6), left: Math.max(4, Math.min(at.x - 24, wrap.clientWidth - w - 4)) });
  }, [at]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [onClose]);
  return (
    <div ref={ref} className="f5-pop-in" style={{ position: 'absolute', top: pos?.top ?? at.y, left: pos?.left ?? 4, opacity: pos ? 1 : 0, width: '340px', maxWidth: 'calc(100% - 8px)', maxHeight: 'min(420px, 70vh)', zIndex: 40, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: CARD, border: BORDER, borderRadius: '12px', boxShadow: '0 18px 40px -6px rgba(0,0,0,0.35)' }}>
      {children}
    </div>
  );
};

/** Tudo do dia, agrupado, sem sair do mês. */
const DayPanel: React.FC<{ date: string; items: AgendaItem[]; onOpen: OnOpen; onOpenDay: () => void; onClose: () => void }> = ({ date, items, onOpen, onOpenDay, onClose }) => {
  const dt = fromLocalDateStr(date)!;
  const list = items.filter(i => !i.blockOf);
  const blocks = items.filter(i => i.blockOf && i.blockOf !== 'blocked');
  const multiVenue = new Set(list.map(i => i.venueId).filter(Boolean)).size > 1;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderBottom: BORDER, flexShrink: 0 }}>
        <span style={{ flex: 1, fontSize: '0.9rem', fontWeight: 800, color: TITLE }}>{WEEKDAYS_SHORT[dt.getDay()]}, {dt.getDate()} de {MONTHS[dt.getMonth()]}</span>
        <button type="button" onClick={onOpenDay} style={{ border: BORDER, background: 'transparent', color: ACCENT, borderRadius: '8px', padding: '4px 10px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Abrir dia</button>
        <button type="button" aria-label="Fechar" onClick={onClose} style={{ border: 'none', background: 'transparent', color: MUTED, cursor: 'pointer', padding: '2px', display: 'inline-flex' }}><X size={16} /></button>
      </div>
      <div style={{ overflowY: 'auto', minHeight: 0, padding: '8px 12px 12px' }}>
        {blocks.map(b => <div key={b.id} style={{ fontSize: '0.72rem', color: MUTED, marginBottom: '2px' }}>{b.title}{b.occupancy ? ` ${b.occupancy}` : ''}</div>)}
        {!list.length && <div style={{ fontSize: '0.8rem', color: MUTED, padding: '12px 0' }}>Nada agendado neste dia.</div>}
        {DAY_GROUPS.map(g => {
          const rows = list.filter(i => g.kinds.includes(i.kind));
          if (!rows.length) return null;
          return (
            <div key={g.label} style={{ marginTop: '6px' }}>
              <div style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: MUTED, marginBottom: '4px' }}>{g.label} ({rows.length})</div>
              {rows.map(it => <CompactRow key={it.id} it={it} onOpen={onOpen} venue={multiVenue} />)}
            </div>
          );
        })}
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
  const max = 5; // linhas por dia, fora a das tarefas
  const wrapRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<{ date: string; x: number; y: number } | null>(null);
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
  // só as semanas que o mês ocupa (4 a 6), todas da mesma altura
  const weeks = Math.ceil((first.getDay() + new Date(c.getFullYear(), c.getMonth() + 1, 0).getDate()) / 7);
  const shownCells = cells.slice(0, weeks * cols.length);
  // a cor da unidade só ajuda quando há mais de uma na tela
  const multiVenue = new Set(shownCells.flatMap(d => (byDate.get(toLocalDateStr(d)) || []).map(i => i.venueId).filter(Boolean))).size > 1;
  const openPanel = (e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    const box = wrapRef.current!.getBoundingClientRect();
    setPanel({ date: key, x: e.clientX - box.left, y: e.clientY - box.top });
  };
  return (
    <div ref={wrapRef} style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${weeks}, 184px)`, border: BORDER, borderRadius: '12px', overflow: 'clip', background: CARD, flexShrink: 0 }}>
        {cols.map(w => <div key={w} style={{ padding: '6px', fontSize: '0.68rem', fontWeight: 700, textAlign: 'center', color: MUTED, borderBottom: BORDER, position: 'sticky', top: 0, zIndex: 5, background: CARD }}>{WEEKDAYS_SHORT[w]}</div>)}
        {shownCells.map(d => {
          const key = toLocalDateStr(d);
          const list = (byDate.get(key) || []).filter(i => i.blockOf !== 'blocked');
          const inMonth = d.getMonth() === c.getMonth();
          const tasks = list.filter(i => i.kind === 'task');
          const grouped = tasks.length > 1;
          const late = tasks.filter(isLate).length;
          const blocks = list.filter(i => i.blockOf && i.occupancy);
          // canceladas e remarcadas ficam fora do mês (aparecem no painel do dia)
          const events = list.filter(i => !i.blockOf && !isOff(i) && !(grouped && i.kind === 'task'));
          // degustações no mesmo horário e unidade são uma sessão só
          const sessions = new Map<string, AgendaItem[]>();
          for (const it of events) {
            if (it.kind !== 'tasting') continue;
            const k = `${it.venueId}|${it.startTime}`;
            sessions.set(k, [...(sessions.get(k) || []), it]);
          }
          const lines: { id: string; order: string; node: React.ReactNode }[] = [];
          for (const it of events) {
            const group = it.kind === 'tasting' ? sessions.get(`${it.venueId}|${it.startTime}`)! : null;
            if (group && group.length > 1) {
              if (group[0] !== it) continue;
              lines.push({ id: it.id, order: `1${it.startTime || ''}`, node: (
                <div key={it.id} role="button" tabIndex={0} className="f5-agenda-row" onClick={e => openPanel(e, key)} title={group.map(shortTitle).join(', ')} style={{ ...ROW, ...(multiVenue && it.venueColor ? { boxShadow: `inset 2px 0 0 ${it.venueColor}` } : {}) }}>
                  <KindMark it={it} />
                  {!it.allDay && <span style={TIME}>{it.startTime}</span>}
                  <span style={{ ...ELLIPSIS, fontWeight: 600 }}>Degustação · {group.length}</span>
                  {group.every(g => g.done) && <Signal it={group[0]} />}
                </div>
              ) });
              continue;
            }
            lines.push({ id: it.id, order: it.allDay && it.kind !== 'task' ? '0' : `1${it.startTime || ''}`, node: <Chip key={it.id} it={it} onOpen={onOpen} stripe={multiVenue} /> });
          }
          lines.sort((x, y) => x.order.localeCompare(y.order));
          const weekend = d.getDay() === 0 || d.getDay() === 6;
          return (
            <div key={key} data-day={key} className="f5-agenda-cell" onClick={e => openPanel(e, key)} style={{ padding: '3px', minWidth: 0, overflow: 'hidden', borderRight: BORDER, borderBottom: BORDER, cursor: 'pointer', background: weekend ? 'color-mix(in srgb, var(--adm-border) 22%, var(--adm-bg-card))' : CARD }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px', height: '22px', opacity: inMonth ? 1 : 0.4 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px', borderRadius: '50%', fontSize: '0.75rem', fontWeight: 700, background: key === today ? ACCENT : 'transparent', color: key === today ? '#fff' : TITLE }}>{d.getDate()}</span>
                <span style={{ flex: 1 }} />
                {blocks.map(b => <span key={b.id} title={`${b.title} ${b.occupancy}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.64rem', fontWeight: 700, color: MUTED }}><KindMark it={b} />{b.occupancy}</span>)}
                {onCreate && <button type="button" className="f5-agenda-add" aria-label="Nova tarefa pessoal neste dia" title="Nova tarefa pessoal" onClick={e => { e.stopPropagation(); onCreate(key); }} style={{ background: 'transparent', border: 'none', color: MUTED, cursor: 'pointer', padding: '2px', display: 'inline-flex' }}><Plus size={13} /></button>}
              </div>
              <div style={{ opacity: !inMonth ? 0.4 : key < today ? 0.75 : 1 }}>
                {lines.slice(0, max).map(l => l.node)}
                {lines.length > max && <div role="button" tabIndex={0} onClick={e => openPanel(e, key)} style={{ fontSize: '0.68rem', fontWeight: 700, color: ACCENT, padding: '0 5px', cursor: 'pointer' }}>+{lines.length - max} mais</div>}
                {grouped && (
                  <div role="button" tabIndex={0} className="f5-agenda-row" onClick={e => openPanel(e, key)} title="Ver as tarefas do dia" style={{ ...ROW, color: MUTED, fontWeight: 600 }}>
                    <CheckSquare size={12} color={tasks[0].color} style={{ flexShrink: 0 }} />
                    <span style={ELLIPSIS}>{tasks.length} tarefas{late > 0 && <span style={{ color: '#DC2626' }}> · {late} atrasada{late > 1 ? 's' : ''}</span>}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {panel && (
        <PinnedPanel key={`${panel.date}-${panel.x}-${panel.y}`} at={panel} onClose={() => setPanel(null)}>
          <DayPanel date={panel.date} items={byDate.get(panel.date) || []} onClose={() => setPanel(null)} onOpen={it => { setPanel(null); onOpen(it); }} onOpenDay={() => { setPanel(null); onPickDay(panel.date); }} />
        </PinnedPanel>
      )}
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

  // Itens que se cruzam dividem a largura em colunas, sem sobrepor. Cada grupo é calculado à parte.
  const layout = (list: AgendaItem[]) => {
    const placed: { it: AgendaItem; s: number; e: number; lane: number; lanes: number }[] = [];
    let group: typeof placed = [];
    let ends: number[] = [];
    let groupEnd = 0;
    const flush = () => { for (const x of group) x.lanes = ends.length; placed.push(...group); group = []; ends = []; };
    for (const it of list) {
      const s = toMin(it.startTime);
      let e = it.endTime ? toMin(it.endTime) : s + 60;
      if (e <= s) e = s + 30;
      if (group.length && s >= groupEnd) flush();
      let lane = ends.findIndex(end => end <= s);
      if (lane < 0) { lane = ends.length; ends.push(e); } else ends[lane] = e;
      groupEnd = group.length ? Math.max(groupEnd, e) : e;
      group.push({ it, s, e, lane, lanes: 1 });
    }
    flush();
    return placed;
  };
  // Com mais de um dia na tela, cabem poucas colunas: o resto vira "+N" e abre o dia
  const maxLanes = days.length > 1 ? (mobile ? 2 : 3) : (mobile ? 3 : 12);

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
              {allDay.slice(0, 3).map(it => (it.milestone ? <PartyBanner key={it.id} title={it.title} type={it.subtitle} auto={it.coverAuto} cover={it.cover} look={it.look} height={days.length === 1 ? 72 : 44} onClick={() => onOpen(it)} style={{ marginBottom: '3px' }} /> : <Chip key={it.id} it={it} onOpen={onOpen} />))}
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
            // degustações e tarefas do mesmo horário (e unidade) viram um bloco só, com os nomes dentro
            const groups = new Map<string, AgendaItem[]>();
            const units: AgendaItem[] = [];
            for (const it of timed.filter(i => !i.blockOf)) {
              if (it.kind !== 'tasting' && it.kind !== 'task') { units.push(it); continue; }
              const k = `${it.kind}|${it.startTime}|${it.venueId}`;
              const g = groups.get(k);
              if (g) g.push(it); else { groups.set(k, [it]); units.push(it); }
            }
            const membersOf = (it: AgendaItem) => (it.kind === 'tasting' || it.kind === 'task' ? groups.get(`${it.kind}|${it.startTime}|${it.venueId}`) || [it] : [it]);
            const placed = layout(units);
            const items = placed.filter(x => x.lanes <= maxLanes || x.lane < maxLanes - 1);
            const hidden = placed.filter(x => x.lanes > maxLanes && x.lane >= maxLanes - 1);
            return (
              <div key={d} onClick={onCreate ? e => { const r = e.currentTarget.getBoundingClientRect(); const h = Math.min(23, Math.max(0, Math.floor((e.clientY - r.top) / HOUR_H))); const t = `${String(h).padStart(2, '0')}:00`; if (onQuickCreate) { setDraft({ date: d, time: t }); setDraftText(''); } else onCreate(d, t); } : undefined} style={{ position: 'relative', borderLeft: BORDER, cursor: onCreate ? 'cell' : undefined, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_H - 1}px, var(--adm-border, #334155) ${HOUR_H - 1}px, var(--adm-border, #334155) ${HOUR_H}px)` }}>
                {blocks.map(b => {
                  const top = toMin(b.startTime) / 60 * HOUR_H;
                  const h = Math.max(24, (toMin(b.endTime) - toMin(b.startTime)) / 60 * HOUR_H);
                  return <div key={b.id} style={{ position: 'absolute', left: 0, right: 0, top, height: h, background: `${b.color}1F`, borderLeft: `3px solid ${b.color}`, fontSize: '0.62rem', color: b.color, padding: '2px 4px', overflow: 'hidden', pointerEvents: 'none' }}>{b.title}{b.occupancy ? ` · ${b.occupancy}` : ''}</div>;
                })}
                {items.map(({ it, s, e, lane, lanes }) => {
                  const boxH = Math.max(22, (e - s) / 60 * HOUR_H - 2);
                  const cols = Math.min(lanes, maxLanes);
                  return (
                    <div key={it.id} role="button" tabIndex={0} onClick={ev => { ev.stopPropagation(); onOpen(it); }} title={it.title}
                      style={{ position: 'absolute', top: s / 60 * HOUR_H, height: boxH, left: `calc(${lane * 100 / cols}% + 2px)`, width: `calc(${100 / cols}% - 4px)`, background: CARD, border: BORDER, borderLeft: `3px solid ${it.color}`, color: 'var(--adm-text-title)', borderRadius: '6px', padding: '2px 5px', fontSize: '0.7rem', overflow: 'hidden', cursor: 'pointer', filter: it.inactive ? 'saturate(0.6)' : undefined, boxSizing: 'border-box', zIndex: 1 }}>
                      {membersOf(it).length > 1 ? (
                        <GroupBlock items={membersOf(it)} onOpen={onOpen} />
                      ) : (
                        <>
                          {it.milestone && boxH >= 62 && <CoverThumb it={it} size={Math.min(56, boxH - 8)} />}
                          {it.venueName && boxH >= 62 && <div style={{ ...LINE, fontSize: '0.58rem', fontWeight: 800, textTransform: 'uppercase', color: it.venueColor || it.color }}>{it.venueName}</div>}
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'flex-start', fontWeight: 700 }}><KindMark it={it} />{boxH >= 30 && <OwnerAvatars it={it} size={14} inline />}<span style={boxH >= 92 ? TWO_LINES : { minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shortTitle(it)}</span>{it.ai && <AiMark iconOnly />}<Signal it={it} /></div>
                          {boxH >= 30 && <div style={{ ...LINE, color: MUTED }}>{timeText(it)}</div>}
                          {boxH >= 46 && <div style={{ display: 'flex', fontSize: '0.64rem', minWidth: 0 }}><StatusText it={it} /></div>}
                        </>
                      )}
                    </div>
                  );
                })}
                {[...new Set(hidden.map(x => x.s))].map(start => {
                  const n = hidden.filter(x => x.s === start).length;
                  return <button key={start} type="button" title="Ver o dia todo" onClick={ev => { ev.stopPropagation(); onPickDay(d); }} style={{ position: 'absolute', top: start / 60 * HOUR_H, left: `calc(${(maxLanes - 1) * 100 / maxLanes}% + 2px)`, width: `calc(${100 / maxLanes}% - 4px)`, height: 26, zIndex: 2, borderRadius: '6px', border: BORDER, background: CARD, color: ACCENT, fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>+{n}</button>;
                })}
                {draft && draft.date === d && onQuickCreate && (
                  <div onClick={ev => ev.stopPropagation()} style={{ position: 'absolute', left: 2, right: 2, top: toMin(draft.time) / 60 * HOUR_H, height: HOUR_H - 2, zIndex: 20, background: 'var(--adm-bg-card, #fff)', border: '2px solid var(--adm-accent, var(--brand, #14A9D7))', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.25)', padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4, boxSizing: 'border-box' }}>
                    <span style={{ fontSize: '0.62rem', fontWeight: 800, color: MUTED }}>{draft.time} · Enter cria, Esc cancela</span>
                    <input autoFocus value={draftText} onChange={ev => setDraftText(ev.target.value)} placeholder="Escreva o compromisso"
                      onKeyDown={ev => {
                        if (ev.key === 'Escape') { setDraft(null); return; }
                        if (ev.key === 'Enter' && draftText.trim()) { onQuickCreate(draft.date, draft.time, draftText.trim()); setDraft(null); setDraftText(''); }
                      }}
                      onBlur={() => { if (!draftText.trim()) setDraft(null); }}
                      style={{ border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 700, width: '100%' }} />
                    <button type="button" onMouseDown={ev => ev.preventDefault()} onClick={() => { onCreate?.(draft.date, draft.time); setDraft(null); }} style={{ alignSelf: 'flex-start', background: 'transparent', border: 'none', color: 'var(--adm-accent, var(--brand, #14A9D7))', fontSize: '0.64rem', fontWeight: 800, cursor: 'pointer', padding: 0 }}>Mais detalhes</button>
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
              {(byDate.get(d) || []).filter(i => !i.blockOf).map(it => (it.milestone ? <Cover key={it.id} it={it} onOpen={onOpen} height={it.compact ? 96 : 140} /> : <DetailRow key={it.id} it={it} onOpen={onOpen} />))}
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
