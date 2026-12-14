import React, { useEffect, useRef, useState } from 'react';
import { CalendarCheck, Trophy } from 'lucide-react';

export type ChartData = { title: string; total?: string; bars: [label: string, value: number, text: string][] };
export type LiveMessage =
  | { side: 'left' | 'right'; time: string; text: string; chart?: ChartData }
  | { side: 'event'; text: string; won?: boolean };

export const MiniChart: React.FC<{ data: ChartData }> = ({ data }) => {
  const max = Math.max(...data.bars.map(b => b[1]));
  return (
    <figure className="lp-chart">
      <figcaption><span>{data.title}</span>{data.total && <strong>{data.total}</strong>}</figcaption>
      {data.bars.map(([label, value, text]) => (
        <div key={label} className="lp-chart-row">
          <span>{label}</span>
          <i><b style={{ width: `${(value / max) * 100}%` }} /></i>
          <em>{text}</em>
        </div>
      ))}
    </figure>
  );
};

export const Typing: React.FC<{ side: 'left' | 'right' }> = ({ side }) => (
  <div className={`lp-msg lp-typing ${side === 'right' ? 'is-me' : 'is-them'}`} aria-hidden="true"><i /><i /><i /></div>
);

// Conversa que "acontece" na tela: começa quando aparece, mostra quem está digitando e recomeça no fim.
export const LiveChat: React.FC<{ icon: React.ElementType; name: string; role: string; messages: LiveMessage[] }> = ({ icon: Icon, name, role, messages }) => {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [count, setCount] = useState(reduced ? messages.length : 0);
  const [typing, setTyping] = useState(false);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.25 });
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !visible) return;
    const next = messages[count];
    let timer: number;
    if (!next) timer = window.setTimeout(() => setCount(0), 6000);
    else if (next.side === 'event') timer = window.setTimeout(() => setCount(count + 1), 700);
    else if (!typing) timer = window.setTimeout(() => setTyping(true), count ? (messages[count - 1].side === 'event' || 'chart' in messages[count - 1] ? 1700 : 900) : 400);
    else timer = window.setTimeout(() => { setTyping(false); setCount(count + 1); }, Math.min(700 + next.text.length * 14, 1800));
    return () => window.clearTimeout(timer);
  }, [reduced, visible, count, typing, messages]);

  useEffect(() => {
    body.current?.scrollTo({ top: body.current.scrollHeight, behavior: count ? 'smooth' : 'auto' });
  }, [count, typing]);

  const next = messages[count];
  return (
    <div className="lp-chat is-live" ref={root}>
      <div className="lp-chat-head">
        <span className="lp-avatar"><Icon size={18} /></span>
        <div><strong>{name}</strong><small>{typing ? 'digitando...' : role}</small></div>
      </div>
      <div className="lp-chat-body" ref={body}>
        {messages.slice(0, count).map((m, i) => m.side === 'event'
          ? <div key={i} className={m.won ? 'lp-event is-won' : 'lp-event'}>{m.won ? <Trophy size={14} /> : <CalendarCheck size={14} />} {m.text}</div>
          : (
            <div key={i} className={`lp-msg ${m.side === 'right' ? 'is-me' : 'is-them'}${m.chart ? ' has-chart' : ''}`}>
              {m.chart && <MiniChart data={m.chart} />}
              {m.text}<small>{m.time}</small>
            </div>
          ))}
        {typing && next && next.side !== 'event' && <Typing side={next.side} />}
      </div>
    </div>
  );
};
