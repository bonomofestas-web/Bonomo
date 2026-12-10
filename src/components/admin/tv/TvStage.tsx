import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { AlertTriangle, CalendarCheck, Play, UserPlus, Volume2, VolumeX } from 'lucide-react';
import { SafeAvatar } from '../SafeAvatar';
import { fillId, type TvData, type TvEvent, type TvFill, type TvScreenView, type TvWaiting } from '../../../types/tv';
import { TvBlockContent, blockStyle, formatWait, money } from './TvBlocks';
import { playAlertSound, unlockAudio } from './tvSounds';
import './tv.css';

export type TvNotice =
  | { key: string; kind: TvEvent['type']; event: TvEvent; count?: number }
  | { key: string; kind: 'waiting'; name: string; wait: string; owner?: string; count: number }
  | { key: string; kind: 'fill'; fill: TvFill; step: number; count?: number };

export interface TvStageHandle {
  push: (events: TvEvent[]) => void;
  test: (kind: TvNotice['kind']) => void;
}

const fireworks = (seconds: number) => {
  const end = Date.now() + Math.min(seconds, 12) * 1000;
  const burst = () => {
    void confetti({ particleCount: 90, spread: 360, startVelocity: 38, ticks: 90, zIndex: 200001, origin: { x: 0.1 + Math.random() * 0.8, y: 0.15 + Math.random() * 0.4 } });
    if (Date.now() < end) window.setTimeout(burst, 650);
  };
  burst();
};

/** Dados de exemplo para o teste de cada aviso (nunca vao para o banco). */
const sample = (kind: TvEvent['type'], data: TvData | null): TvEvent => {
  const person = data?.team[0] || { name: 'Nome do vendedor' };
  return {
    id: `test-${Date.now()}`, type: kind, actor: person, clientName: 'Cliente Teste', eventTitle: 'Festa de teste',
    amount: kind === 'sale' ? 15000 : undefined, date: new Date().toISOString().slice(0, 10), time: '19:00', pax: 4,
  };
};

/**
 * A tela da TV: slides em rodizio e os avisos por cima de qualquer um deles (o rodizio espera o aviso sair).
 * Usada pelo link externo e pela pre-visualizacao do editor.
 */
export const TvStage = React.forwardRef<TvStageHandle, {
  screen: TvScreenView;
  data: TvData | null;
  waiting: TvWaiting[];
  /** Pede o clique inicial (libera o som no navegador). */
  gate?: boolean;
  controls?: React.ReactNode;
  /** Lotacao das datas de degustacao (so na TV de verdade). `memory` guarda o que ja foi anunciado. */
  fills?: TvFill[];
  memory?: string;
}>(({ screen, data, waiting, gate = false, controls, fills, memory }, ref) => {
  const [started, setStarted] = useState(!gate);
  const [muted, setMuted] = useState(false);
  const [index, setIndex] = useState(0);
  const [queue, setQueue] = useState<TvNotice[]>([]);
  const [showControls, setShowControls] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const seen = useRef(new Set<string>());
  const alerted = useRef(new Map<string, number>());
  const current = queue[0];
  const { rules, slides } = screen;
  const slide = slides[index % Math.max(1, slides.length)];

  useEffect(() => {
    if (!started || slides.length < 2 || current) return;
    const t = window.setTimeout(() => setIndex(i => (i + 1) % slides.length), Math.max(5, slide?.seconds || 20) * 1000);
    return () => window.clearTimeout(t);
  }, [started, index, slides.length, slide?.seconds, Boolean(current)]);

  const push = useCallback((events: TvEvent[]) => {
    const fresh = events.filter(e => !seen.current.has(e.id));
    fresh.forEach(e => seen.current.add(e.id));
    if (!fresh.length) return;
    setQueue(q => fresh.reduce((acc, e) => {
      // Muitos leads de uma vez viram um unico aviso
      const pending = acc.slice(1).filter(n => n.kind === 'new_lead');
      const notice: TvNotice = { key: e.id, kind: e.type, event: e };
      if (e.type === 'new_lead' && pending.length >= 2) {
        const total = pending.reduce((s, n) => s + (n.count || 1), 0) + 1;
        return [...acc.filter((n, i) => i === 0 || n.kind !== 'new_lead'), { ...notice, count: total }];
      }
      return [...acc, notice];
    }, q));
  }, []);

  useImperativeHandle(ref, () => ({
    push,
    test: kind => {
      unlockAudio();
      // o teste entra na frente, para ver na hora; o que estava na fila continua depois
      const key = `test-${Date.now()}`;
      const step = rules.fillSteps.length ? Math.min(...rules.fillSteps) : 50;
      const notice: TvNotice = kind === 'waiting'
        ? { key, kind, name: 'Cliente Teste', wait: formatWait(rules.waitingMinutes * 60_000), owner: data?.team[0]?.name, count: 1 }
        : kind === 'fill'
          ? { key, kind, step, fill: { venueId: '', venue: data?.tastingDates[0]?.venue || '', date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), families: Math.ceil(step / 10), capacity: 10, pct: step } }
          : { key, kind, event: sample(kind, data) };
      setQueue(q => [notice, ...q]);
    },
  }), [push, data, rules.waitingMinutes, rules.fillSteps]);

  // Degustacao enchendo: anuncia cada marco uma unica vez (lembra mesmo se a TV recarregar)
  useEffect(() => {
    if (!started || !fills?.length || !rules.alerts.fill.enabled) return;
    const store = `f5tv-fill-${memory || screen.name}`;
    let saved: Record<string, number> | null = null;
    try { saved = JSON.parse(localStorage.getItem(store) || 'null'); } catch { /* sem armazenamento */ }
    const levels = { ...(saved || {}) };
    const fresh: TvNotice[] = [];
    fills.forEach(f => {
      const id = fillId(f);
      const reached = Math.max(0, ...rules.fillSteps.filter(step => f.pct >= step));
      if (reached <= (levels[id] || 0)) return;
      levels[id] = reached;
      // na primeira vez da TV so anota o que ja estava cheio; datas fora do radar so ficam anotadas
      if (saved && (rules.fillAll || rules.fillDates.includes(id))) fresh.push({ key: `fill-${id}-${reached}`, kind: 'fill', fill: f, step: reached });
    });
    try { localStorage.setItem(store, JSON.stringify(levels)); } catch { /* sem armazenamento */ }
    if (fresh.length) setQueue(q => [...q, ...fresh]);
  }, [started, fills]);

  // Lead sem resposta: dentro do horario, repete no maximo uma vez a cada X minutos
  useEffect(() => {
    if (!started || !rules.alerts.waiting.enabled) return;
    const hm = new Date().toTimeString().slice(0, 5);
    if (hm < rules.waitingStart || hm > rules.waitingEnd) return;
    const limit = rules.waitingMinutes * 60_000;
    const now = Date.now();
    const due = waiting.filter(w => now - Date.parse(w.since) >= limit && now - (alerted.current.get(w.id) || 0) >= limit);
    if (!due.length) return;
    due.forEach(w => alerted.current.set(w.id, now));
    setQueue(q => [...q, { key: `waiting-${now}`, kind: 'waiting', name: due[0].name, wait: formatWait(now - Date.parse(due[0].since)), owner: due[0].owner, count: due.length }]);
  }, [started, waiting]);

  // Um aviso por vez
  useEffect(() => {
    if (!current || !started) return;
    const cfg = rules.alerts[current.kind];
    const stop = muted ? () => {} : playAlertSound(cfg);
    if (current.kind === 'sale' || (current.kind === 'fill' && current.step >= 100)) fireworks(cfg.seconds);
    if (current.kind === 'tasting' || current.kind === 'visit' || (current.kind === 'fill' && current.step < 100)) void confetti({ particleCount: 70, spread: 90, zIndex: 200001, origin: { y: 0.7 } });
    const t = window.setTimeout(() => setQueue(q => q.slice(1)), Math.max(3, cfg.seconds) * 1000);
    return () => { window.clearTimeout(t); stop(); };
  }, [current?.key, started]);

  // Trilha: baixa durante o aviso
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    audio.volume = (screen.audioVolume / 100) * (current ? 0.2 : 1);
  }, [muted, current?.key, screen.audioVolume, started]);

  // Tela sempre acesa
  useEffect(() => {
    if (!started) return;
    let lock: any = null;
    const request = () => {
      if (document.visibilityState === 'visible') void (navigator as any).wakeLock?.request('screen').then((l: any) => { lock = l; }).catch(() => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => { document.removeEventListener('visibilitychange', request); void lock?.release().catch(() => {}); };
  }, [started]);

  // Controles somem quando o mouse para
  useEffect(() => {
    let t = window.setTimeout(() => setShowControls(false), 4000);
    const move = () => {
      setShowControls(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setShowControls(false), 4000);
    };
    window.addEventListener('mousemove', move);
    return () => { window.clearTimeout(t); window.removeEventListener('mousemove', move); };
  }, []);

  const start = () => {
    unlockAudio();
    setStarted(true);
    void rootRef.current?.requestFullscreen?.().catch(() => {});
    void audioRef.current?.play().catch(() => {});
  };

  useEffect(() => { if (!gate) void audioRef.current?.play().catch(() => {}); }, [gate, screen.audioUrl]);

  return (
    <div ref={rootRef} className="tv-root tv-player" data-theme={screen.theme}>
      {screen.audioUrl && <audio ref={audioRef} src={screen.audioUrl} loop preload="auto" />}
      <div className={`tv-slide${current ? ' tv-blurred' : ''}`} key={slide?.id}>
        <div className="tv-grid">
          {slide?.blocks.map(b => (
            <div key={b.id} className="tv-block" style={blockStyle(b)}>
              <TvBlockContent block={b} data={data} waiting={waiting} rules={rules} />
            </div>
          ))}
        </div>
      </div>
      {data && <div className="tv-period">{data.periodLabel}</div>}
      {slides.length > 1 && (
        <div className="tv-dots">
          {slides.map((s, i) => <span key={s.id} className={i === index % slides.length ? 'on' : ''} />)}
        </div>
      )}

      {started && current && <Notice key={current.key} notice={current} />}

      {!started && (
        <div className="tv-overlay">
          <div className="tv-headline">{screen.name}</div>
          <button className="tv-btn" style={{ fontSize: '1.4rem', padding: '16px 28px' }} onClick={start}>
            <Play size={22} /> Iniciar TV
          </button>
        </div>
      )}

      {started && (
        <div className="tv-controls" style={{ opacity: showControls ? 1 : 0 }}>
          {controls}
          <button className="tv-btn" onClick={() => setMuted(m => !m)} aria-label={muted ? 'Ativar som' : 'Silenciar'}>
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
        </div>
      )}
    </div>
  );
});

const Notice: React.FC<{ notice: TvNotice }> = ({ notice }) => {
  const size = (ratio: number) => Math.round(window.innerHeight * ratio);

  if (notice.kind === 'waiting') {
    return (
      <div className="tv-overlay">
        <div className="tv-card tv-warn">
          <AlertTriangle size={size(0.14)} />
          <div className="tv-headline" style={{ fontSize: '4vw' }}>
            {notice.count > 1 ? `${notice.count} leads sem resposta` : `${notice.name} espera resposta`}
          </div>
          <div className="tv-detail">
            {notice.count > 1 ? `O mais antigo espera há ${notice.wait}` : `há ${notice.wait}${notice.owner ? ` · ${notice.owner}` : ''}`}
          </div>
        </div>
      </div>
    );
  }

  if (notice.kind === 'fill') {
    const { fill, step } = notice;
    const day = `${fill.date.slice(8, 10)}/${fill.date.slice(5, 7)}`;
    return (
      <div className="tv-overlay">
        <div className="tv-card">
          <CalendarCheck size={size(0.14)} color={step >= 100 ? '#10b981' : 'var(--tv-accent)'} />
          <div className="tv-kicker">Degustação {day}</div>
          <div className="tv-headline" style={{ fontSize: '4.4vw' }}>
            {step >= 100 ? `Dia ${day} lotado!` : `${step}% das vagas do dia ${day} preenchidas`}
          </div>
          <div className="tv-detail">{[`Parabéns, time!`, `${fill.families} de ${fill.capacity} vagas`, fill.venue].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
    );
  }

  const e = notice.event;
  const name = e.actor?.name || 'Equipe';
  const when = e.date ? `${e.date.slice(8, 10)}/${e.date.slice(5, 7)}${e.time ? ` às ${e.time}` : ''}` : '';

  if (notice.kind === 'new_lead') {
    return (
      <div className="tv-overlay">
        <div className="tv-card">
          <UserPlus size={size(0.14)} color="var(--tv-accent)" />
          <div className="tv-kicker">Nova oportunidade</div>
          <div className="tv-headline" style={{ fontSize: '4.4vw' }}>
            {notice.count && notice.count > 1 ? `${notice.count} leads novos` : e.clientName}
          </div>
          {!(notice.count && notice.count > 1) && e.actor && <div className="tv-detail">{name}</div>}
        </div>
      </div>
    );
  }

  const sale = notice.kind === 'sale';
  return (
    <div className="tv-overlay">
      <div className="tv-card">
        <div className="tv-kicker">{sale ? 'Venda realizada' : notice.kind === 'tasting' ? 'Degustação marcada' : 'Visita agendada'}</div>
        <div className="tv-photos">
          <SafeAvatar src={e.actor?.avatar} name={name} size={size(sale ? 0.32 : 0.24)} border="6px solid var(--tv-accent)" />
          {e.partner && <SafeAvatar src={e.partner.avatar} name={e.partner.name} size={size(0.18)} border="4px solid var(--tv-line)" />}
        </div>
        <div className="tv-headline" style={{ fontSize: sale ? '5.4vw' : '4.2vw' }}>{sale ? `Parabéns, ${name.split(' ')[0]}!` : name}</div>
        <div className="tv-detail">
          {(sale
            ? [e.partner && `com ${e.partner.name.split(' ')[0]}`, e.clientName, e.eventTitle, e.amount && money(e.amount)]
            : [e.clientName, when, e.pax && `${e.pax} pessoas`]).filter(Boolean).join(' · ')}
        </div>
      </div>
    </div>
  );
};
