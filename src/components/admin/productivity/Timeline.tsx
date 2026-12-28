// Linha do tempo grande do dia de uma pessoa: várias faixas alinhadas pelo horário, com zoom, detalhe ao passar o mouse
// e seleção de um período (clicando num bloco ou arrastando).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CALL_COLOR, CALL_ICON, KINDS, STATE, actionKind, chip, clock, duration, muted, screenGroup, title } from './theme';
import { viewLabel, type PersonDay, type Span } from './model';

const MIN = 60_000;
const HOUR = 3_600_000;
const LABEL_W = 104;

interface Tip { x: number; y: number; head: string; lines: string[]; color: string }

export const Timeline: React.FC<{ day: PersonDay; dayStart: number; leadName: (id: string) => string; isClient: (id: string) => boolean; selected: Span | null; onSelect: (s: Span | null) => void }> = ({ day, dayStart, leadName, isClient, selected, onSelect }) => {
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [width, setWidth] = useState(900);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const from = full || day.start === null ? dayStart : Math.floor(day.start / HOUR) * HOUR;
  const to = full || day.end === null ? dayStart + 24 * HOUR : Math.max(from + HOUR, Math.ceil(day.end / HOUR) * HOUR);
  const span = to - from;
  const px = Math.max(width, 600) * zoom;
  const x = (t: number) => ((t - from) / span) * px;
  const timeAt = (clientX: number) => {
    const box = inner.current!.getBoundingClientRect();
    return from + Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * span;
  };
  const tickStep = [5, 10, 15, 30, 60, 120].map(m => m * MIN).find(s => (s / span) * px >= 52) || 4 * HOUR;
  const ticks: number[] = [];
  for (let t = from; t <= to; t += tickStep) ticks.push(t);

  const hover = (head: string, lines: string[], color: string) => ({
    onMouseMove: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, head, lines: lines.filter(Boolean), color }),
    onMouseLeave: () => setTip(null),
  });
  // clicar num bloco aproxima em 8x e leva a linha do tempo até ele
  const [focus, setFocus] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (focus === null || !el) return;
    el.scrollLeft = x(focus) - el.clientWidth / 2;
    setFocus(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, px]);
  const pick = (s: Span) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dragged.current) return;
    onSelect(s);
    setZoom(z => Math.max(z, 8));
    setFocus((s.from + s.to) / 2);
  };

  const block = (key: string, s: Span, color: string, text: string, tipHead: string, tipLines: string[], opts: { outline?: boolean } = {}) => {
    if (s.to <= from || s.from >= to) return null;
    const left = x(Math.max(s.from, from));
    const w = Math.max(2, x(Math.min(s.to, to)) - left);
    return (
      <button key={key} type="button" onClick={pick({ from: s.from, to: s.to })} {...hover(tipHead, [`${clock(s.from)} às ${clock(s.to)} · ${duration(s.to - s.from)}`, ...tipLines], color)}
        style={{ position: 'absolute', pointerEvents: 'auto', left, width: Math.max(2, w - 1), top: 2, bottom: 2, border: opts.outline ? `1.5px solid ${color}` : 0, borderRadius: 4, padding: 0, background: opts.outline ? `${color}22` : color, color: opts.outline ? 'var(--adm-text-title)' : '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.64rem', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden' }}>
        {w > text.length * 6 + 8 ? text : ''}
      </button>
    );
  };

  // atendimento: blocos seguidos no mesmo lead viram um só
  const attended: Array<Span & { id: string }> = [];
  day.segments.filter(s => s.productive && (s.entityType === 'lead' || s.entityType === 'client') && s.entityId).sort((a, b) => a.from - b.from).forEach(s => {
    const last = attended[attended.length - 1];
    if (last && last.id === s.entityId && s.from - last.to < 2 * MIN) last.to = Math.max(last.to, s.to);
    else attended.push({ id: s.entityId, from: s.from, to: s.to });
  });
  const screens: Array<Span & { view: string; mobile: boolean }> = [];
  [...day.segments].filter(s => s.productive).sort((a, b) => Number(a.mobile) - Number(b.mobile) || a.from - b.from).forEach(s => {
    const last = screens[screens.length - 1];
    if (last && last.view === s.view && last.mobile === s.mobile && s.from - last.to < MIN) last.to = Math.max(last.to, s.to);
    else screens.push({ view: s.view, mobile: s.mobile, from: s.from, to: s.to });
  });
  const hasMobile = screens.some(s => s.mobile);
  const who = (id: string) => `${isClient(id) ? 'Cliente' : 'Lead'}: ${leadName(id)}`;
  /** Quem estava aberto durante o período. */
  const during = (s: Span) => [...new Set(attended.filter(a => a.from < s.to && a.to > s.from).map(a => who(a.id)))];

  const messages = day.actions.filter(a => actionKind(a) === 'message');
  // marcos: tudo que não é mensagem; os muito próximos viram um grupo
  const marks = day.actions.filter(a => !['message', 'seen'].includes(actionKind(a))).filter(a => a.at >= from && a.at <= to);
  const groups: typeof marks[] = [];
  marks.forEach(a => {
    const last = groups[groups.length - 1];
    if (last && x(a.at) - x(last[0].at) < 24) last.push(a);
    else groups.push([a]);
  });
  const bucket = [5, 10, 15, 30].map(m => m * MIN).find(s => (s / span) * px >= 9) || HOUR;
  const rhythm = new Map<number, number>();
  day.actions.forEach(a => { const k = Math.floor((a.at - from) / bucket); rhythm.set(k, (rhythm.get(k) || 0) + 1); });
  const peak = Math.max(1, ...rhythm.values());

  const lanes: Array<{ name: string; height: number; content: React.ReactNode }> = [
    {
      name: 'Situação', height: 46, content: <>
        {day.offline.map((s, i) => block(`o${i}`, s, STATE.off.color, duration(s.to - s.from), STATE.off.label, [day.estimated ? 'Nenhum registro no intervalo' : 'Sistema fechado ou aparelho desligado'], { outline: true }))}
        {day.work.map((s, i) => block(`w${i}`, s, STATE.work.color, duration(s.to - s.from), STATE.work.label, during(s)))}
        {day.waiting.map((s, i) => block(`a${i}`, s, STATE.wait.color, '', 'Online sem ação', []))}
        {day.idle.map((s, i) => block(`i${i}`, s, STATE.idle.color, duration(s.to - s.from), 'Inativo', ['Passou de 5 minutos sem ação']))}
      </>,
    },
    {
      name: 'Tela', height: hasMobile ? 52 : 34, content: <>
        {screens.map((s, i) => (
          <div key={i} style={{ position: 'absolute', pointerEvents: 'none', left: 0, right: 0, top: s.mobile ? 34 : 0, height: s.mobile ? 18 : (hasMobile ? 34 : '100%') }}>
            {block(`s${i}`, s, screenGroup(s.view).color, viewLabel(s.view), viewLabel(s.view), [screenGroup(s.view).label, s.mobile ? 'No celular' : 'No computador', ...during(s)])}
          </div>
        ))}
      </>,
    },
    {
      name: 'Atendendo', height: 34, content: <>
        {attended.map((s, i) => block(`l${i}`, s, '#4a3aa7', leadName(s.id).split(' ')[0], who(s.id), [`${day.actions.filter(a => a.leadId === s.id && a.at >= s.from && a.at <= s.to).length} ações neste período`], { outline: true }))}
      </>,
    },
    {
      name: 'Mensagens', height: 28, content: <>
        {messages.filter(a => a.at >= from && a.at <= to).map(a => (
          <button key={a.id} type="button" onClick={pick({ from: a.at - MIN, to: a.at + MIN })} {...hover(`Mensagem para ${who(a.leadId)}`, [clock(a.at), a.text], KINDS.message.color)}
            style={{ position: 'absolute', left: x(a.at) - 3, width: 6, top: 4, bottom: 4, border: 0, borderRadius: 3, padding: 0, background: KINDS.message.color, cursor: 'pointer' }} />
        ))}
      </>,
    },
    {
      name: 'Marcos', height: 34, content: <>
        {groups.map(g => {
          const kind = KINDS[actionKind(g[0])];
          const Icon = kind.icon;
          return (
            <button key={g[0].id} type="button" onClick={pick({ from: g[0].at - MIN, to: g[g.length - 1].at + MIN })}
              {...hover(g.length > 1 ? `${g.length} marcos` : kind.label, g.map(a => `${clock(a.at)} · ${a.title} · ${who(a.leadId)}`), kind.color)}
              style={{ position: 'absolute', left: x(g[0].at) - 12, width: 24, height: 24, top: 5, borderRadius: '50%', border: `2px solid ${kind.color}`, background: 'var(--adm-bg-card)', color: kind.color, cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0, fontSize: '0.66rem', fontWeight: 800, fontFamily: 'inherit' }}>
              {g.length > 1 ? g.length : <Icon size={12} />}
            </button>
          );
        })}
      </>,
    },
    {
      name: 'Ligações', height: 30, content: <>
        {day.calls.map(c => {
          const s = { from: c.from, to: Math.max(c.to, c.from + MIN) };
          return block(c.id, s, c.status === 'ended' ? CALL_COLOR : '#898781', c.status === 'ended' ? duration(c.to - c.from) : '', `${c.direction === 'out' ? 'Ligou para' : 'Recebeu de'} ${who(c.leadId)}`, [c.status === 'ended' ? 'Atendida' : 'Sem conversa']);
        })}
      </>,
    },
    {
      name: 'Ritmo', height: 66, content: <>
        {[...rhythm.entries()].map(([k, n]) => (
          <button key={k} type="button" onClick={pick({ from: from + k * bucket, to: from + (k + 1) * bucket })} {...hover(`${n} ${n === 1 ? 'ação' : 'ações'}`, [`${clock(from + k * bucket)} às ${clock(from + (k + 1) * bucket)}`], '#2a78d6')}
            style={{ position: 'absolute', left: x(from + k * bucket) + 1, width: Math.max(2, (bucket / span) * px - 2), bottom: 0, height: Math.max(3, (n / peak) * 62), border: 0, padding: 0, borderRadius: '4px 4px 0 0', background: '#2a78d6', cursor: 'pointer' }} />
        ))}
      </>,
    },
  ];
  const range = drag ? { from: Math.min(drag.a, drag.b), to: Math.max(drag.a, drag.b) } : selected;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ ...title, fontSize: '0.92rem', marginRight: 'auto' }}>Linha do tempo</strong>
        <span style={muted}>Zoom</span>
        {[1, 2, 4, 8].map(z => <button key={z} type="button" onClick={() => setZoom(z)} style={chip(zoom === z)}>{z}x</button>)}
        <button type="button" onClick={() => setFull(v => !v)} style={chip(full)}>24 horas</button>
      </div>
      <div style={{ display: 'flex' }}>
        <div style={{ width: LABEL_W, flexShrink: 0, paddingTop: 22 }}>
          {lanes.map(l => <div key={l.name} style={{ ...muted, height: l.height, marginBottom: 6, display: 'flex', alignItems: 'center', fontWeight: 800 }}>{l.name}</div>)}
        </div>
        <div ref={scroller} style={{ flex: 1, minWidth: 0, overflowX: 'auto', paddingBottom: 6 }}>
          <div ref={inner} style={{ width: px, position: 'relative', userSelect: 'none' }}
            onMouseDown={e => { dragged.current = false; const t = timeAt(e.clientX); setDrag({ a: t, b: t }); }}
            onMouseMove={e => { if (!drag) return; if (e.buttons !== 1) { setDrag(null); return; } const t = timeAt(e.clientX); if (Math.abs(x(t) - x(drag.a)) > 5) dragged.current = true; setDrag({ a: drag.a, b: t }); }}
            onMouseUp={() => { if (drag && dragged.current) onSelect({ from: Math.min(drag.a, drag.b), to: Math.max(drag.a, drag.b) }); setDrag(null); }}>
            <div style={{ height: 22, position: 'relative' }}>
              {ticks.map((t, i) => <span key={t} style={{ ...muted, fontSize: '0.66rem', position: 'absolute', left: x(t), transform: i === 0 ? 'none' : i === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{t === dayStart + 24 * HOUR ? '24:00' : clock(t)}</span>)}
            </div>
            {ticks.map(t => <span key={t} style={{ position: 'absolute', left: x(t), top: 22, bottom: 0, width: 1, background: 'var(--adm-border)' }} />)}
            {lanes.map(l => (
              <div key={l.name} style={{ position: 'relative', height: l.height, marginBottom: 6, borderRadius: 6, background: 'color-mix(in srgb, var(--adm-bg-input) 55%, transparent)' }}>{l.content}</div>
            ))}
            {range && range.to > from && range.from < to && (
              <span style={{ position: 'absolute', left: x(Math.max(range.from, from)), width: Math.max(2, x(Math.min(range.to, to)) - x(Math.max(range.from, from))), top: 18, bottom: 0, border: '2px solid var(--adm-text-title)', background: 'rgba(127,127,127,0.12)', borderRadius: 6, pointerEvents: 'none' }} />
            )}
          </div>
        </div>
      </div>
      <span style={muted}>Passe o mouse para ver o detalhe. Clique em um bloco para aproximar e listar o que aconteceu, ou arraste sobre um período.</span>
      {tip && (
        <div style={{ position: 'fixed', left: Math.min(tip.x + 14, window.innerWidth - 300), top: Math.min(tip.y + 14, window.innerHeight - 180), width: 280, zIndex: 9999, pointerEvents: 'none', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderLeft: `4px solid ${tip.color}`, borderRadius: 10, padding: '9px 11px', boxShadow: '0 10px 30px rgba(0,0,0,0.22)' }}>
          <strong style={{ ...title, fontSize: '0.8rem', display: 'block' }}>{tip.head}</strong>
          {tip.lines.slice(0, 7).map((l, i) => <span key={i} style={{ ...muted, display: 'block' }}>{l}</span>)}
          {tip.lines.length > 7 && <span style={muted}>mais {tip.lines.length - 7}</span>}
        </div>
      )}
    </div>
  );
};

/** Faixa simples da situação (usada na lista da equipe e no hora a hora). */
export const StateStrip: React.FC<{ day: PersonDay; from: number; to: number; height: number }> = ({ day, from, to, height }) => {
  const span = to - from;
  const paint = (list: Span[], color: string, prefix: string) => list.filter(s => s.to > from && s.from < to).map((s, i) => (
    <span key={`${prefix}${i}`} title={`${clock(s.from)} às ${clock(s.to)} · ${duration(s.to - s.from)}`} style={{ position: 'absolute', top: 0, bottom: 0, background: color, left: `${((Math.max(s.from, from) - from) / span) * 100}%`, width: `${((Math.min(s.to, to) - Math.max(s.from, from)) / span) * 100}%` }} />
  ));
  const Icon = CALL_ICON;
  return (
    <span style={{ position: 'relative', display: 'block', flex: 1, height, borderRadius: 6, overflow: 'hidden', background: 'var(--adm-bg-input)' }}>
      {paint(day.offline, `${STATE.off.color}55`, 'o')}{paint(day.work, STATE.work.color, 'w')}{paint(day.waiting, STATE.wait.color, 'a')}{paint(day.idle, STATE.idle.color, 'i')}
      {day.calls.filter(c => c.from >= from && c.from < to).map(c => <Icon key={c.id} size={Math.min(12, height - 4)} color="#fff" style={{ position: 'absolute', left: `${((c.from - from) / span) * 100}%`, top: '50%', transform: 'translateY(-50%)', background: CALL_COLOR, borderRadius: 3, padding: 1 }} />)}
    </span>
  );
};
