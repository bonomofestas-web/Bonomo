import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BarChart3, Bot, CalendarDays, Home, Lock, MessageSquare, Users, Workflow } from 'lucide-react';
import { AgendaScreen, AI_PERSONA, AvatarDashScreen, ConversasScreen, DashScreen, EquipeScreen, FunnelScreen, InicioScreen, NavCtx } from './demos';
import { useInView } from './hooks';

const TABS = [
  { id: 'inicio', label: 'Início', icon: Home, url: 'app.f5system.com.br/inicio', Screen: InicioScreen },
  { id: 'agenda', label: 'Agenda', icon: CalendarDays, url: 'app.f5system.com.br/agenda', Screen: AgendaScreen },
  { id: 'equipe', label: 'Equipe', icon: Users, url: 'app.f5system.com.br/equipe', Screen: EquipeScreen, ms: 9500 },
  { id: 'conversas', label: 'Conversas', icon: MessageSquare, url: 'app.f5system.com.br/mensagens', Screen: ConversasScreen, ms: 17000 },
  { id: 'funil', label: 'Funil', icon: Workflow, url: 'app.f5system.com.br/funil', Screen: FunnelScreen, ms: 5600 },
  { id: 'avatar', label: AI_PERSONA, icon: Bot, url: 'app.f5system.com.br/avatar', Screen: AvatarDashScreen, ms: 3200 },
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3, url: 'app.f5system.com.br/dashboard', Screen: DashScreen },
];

const ROTATE_MS = 3000;
const durationOf = (tab: { ms?: number }) => tab.ms || ROTATE_MS;

export type Focus = { x: number; y: number; w: number } | null;

// Mostra uma tela feita para desktop (w x h) reduzida até caber na largura disponível.
// `ch` é uma tela mais alta que a janela (h): serve para a câmera descer até o fim de listas compridas, como o funil.
// Com `focus` (região 16:9 em coordenadas da tela) a câmera dá zoom nela; sem foco volta à tela cheia.
export const Fit: React.FC<{ w: number; h: number; ch?: number; focus?: Focus; children: React.ReactNode }> = ({ w, h, ch = h, focus, children }) => {
  const outer = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.4);
  useLayoutEffect(() => {
    const node = outer.current;
    if (!node) return;
    const on = () => setK(Math.min(1, node.clientWidth / w));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(node);
    return () => ro.disconnect();
  }, [w]);
  let transform = `scale(${k})`;
  if (focus) {
    const fw = Math.min(focus.w, w);
    const fh = (fw * h) / w;
    const x = Math.min(Math.max(0, focus.x), w - fw);
    const y = Math.min(Math.max(0, focus.y), ch - fh);
    const sc = k * (w / fw);
    transform = `translate(${-x * sc}px, ${-y * sc}px) scale(${sc})`;
  }
  return <div ref={outer} className="fit" style={{ height: h * k }}><div style={{ width: w, height: ch, transform, transformOrigin: 'top left', transition: 'transform 1.7s cubic-bezier(.45,0,.2,1)' }}>{children}</div></div>;
};

// Tela de desktop em 16:9 (barra lateral recuada, ver .fit no CSS), reduzida até caber na largura do celular
export const FIT_W = 880;
export const FIT_H = 495;
// Altura da tela do funil quando a câmera precisa descer até o card inteiro (o que passa de 495 fica em branco)
export const FUNIL_CH = 720;

// Roteiro do celular: começa aberta (panorama), espera, dá um zoom suave em 1 a 3 pontos, volta ao panorama e só então troca de aba
const STOPS: Record<string, { x: number; y: number; w: number; ms?: number }[]> = {
  inicio: [{ x: 54, y: 50, w: 560 }, { x: 320, y: 50, w: 560 }, { x: 54, y: 150, w: 600 }],
  agenda: [{ x: 300, y: 44, w: 580, ms: 4600 }],
  equipe: [],
  conversas: [],
  // O card sai de "Em contato" aos 3,2 s e chega em "Visita agendada" aos 4,1 s: a câmera fica ali até o fim do movimento
  funil: [{ x: 230, y: 250, w: 520, ms: 6400 }],
  avatar: [{ x: 54, y: 44, w: 600 }, { x: 280, y: 230, w: 600 }],
  dashboard: [{ x: 54, y: 44, w: 600 }, { x: 280, y: 230, w: 600 }],
};
const LUANA: Focus = { x: 250, y: 90, w: 630 };
const planOf = (id: string): { focus: Focus; ms: number }[] => {
  // Equipe já abre no zoom, onde aparece a Luana, e depois abre para mostrar o contexto todo
  if (id === 'equipe') return [{ focus: LUANA, ms: 4600 }, { focus: null, ms: 4600 }];
  // Conversas: tela inteira o tempo todo, porque a conversa é longa
  if (id === 'conversas') return [{ focus: null, ms: 13000 }];
  return [
    { focus: null, ms: 3000 },
    ...(STOPS[id] || []).map(f => ({ focus: { x: f.x, y: f.y, w: f.w }, ms: f.ms || 4200 })),
    { focus: null, ms: 1800 },
  ];
};

// Monitor com o sistema dentro: troca sozinho de tela, pausa com o mouse e obedece ao clique.
// `compact` (celular) mostra a mesma tela reduzida, em 16:9; a página rola normalmente.
export const BrowserDemo: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const [nonce, setNonce] = useState(0);
  const picked = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const visible = useInView(root, false, 0.5);
  // A animação da tela só começa quando a prévia entra na tela (e não roda antes, sem ninguém olhar)
  const [started, setStarted] = useState(false);
  useEffect(() => { if (visible) setStarted(true); }, [visible]);
  const [step, setStep] = useState(0);
  const tab = TABS[index];
  const plan = planOf(tab.id);
  const tabsRef = useRef<HTMLDivElement>(null);

  // A aba ativa acompanha a troca dentro da fila de abas (que desliza no celular)
  useEffect(() => {
    if (!compact) return;
    const row = tabsRef.current;
    const on = row?.querySelectorAll<HTMLElement>('[role=tab]')[index];
    if (row && on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.clientWidth) / 2, behavior: 'smooth' });
  }, [index, compact]);

  useEffect(() => {
    if (compact || hover || !visible) return;
    const timer = window.setTimeout(() => setIndex(i => (i + 1) % TABS.length), durationOf(tab));
    return () => window.clearTimeout(timer);
  }, [index, hover, visible, tab, compact]);

  // Celular: percorre o roteiro da aba (zooms) e só então troca de aba
  useEffect(() => {
    if (!compact || !visible) return;
    const timer = window.setTimeout(() => {
      if (step + 1 >= plan.length) { setIndex(i => (i + 1) % TABS.length); setStep(0); } else setStep(step + 1);
    }, plan[step].ms);
    return () => window.clearTimeout(timer);
  }, [compact, visible, step, index]);

  // Quem escolhe uma tela com o mouse a vê tocar do início quando sai; depois a rotação segue sozinha
  const choose = (i: number) => { picked.current = true; setIndex(i); setStep(0); setNonce(n => n + 1); };
  const leave = () => { setHover(false); if (picked.current) { picked.current = false; setNonce(n => n + 1); } };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (index + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    choose(next);
    root.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
  };

  const screen = (
    <NavCtx.Provider value={{ tabs: TABS, index, select: choose, timer: compact || hover || !visible ? undefined : durationOf(tab) }}>
      {compact ? <Fit key={`${tab.id}-${nonce}`} w={FIT_W} h={FIT_H} ch={tab.id === 'funil' ? FUNIL_CH : undefined} focus={plan[step]?.focus ?? null}>{started ? <tab.Screen key={`${tab.id}-${nonce}`} /> : null}</Fit> : <tab.Screen key={`${tab.id}-${nonce}`} />}
    </NavCtx.Provider>
  );

  return (
    <div className={compact ? 'lp-demo is-compact' : 'lp-demo'} ref={root} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(true); }} onPointerLeave={e => { if (e.pointerType === 'mouse') leave(); }}>
      <div className="lp-demo-tabs" role="tablist" aria-label="Telas do sistema" onKeyDown={onKey} ref={tabsRef}>
        {TABS.map((t, i) => (
          <button key={t.id} type="button" role="tab" id={`bd-tab-${t.id}`} aria-selected={i === index} aria-controls="bd-panel" tabIndex={i === index ? 0 : -1} className={i === index ? 'is-on' : ''} onClick={() => choose(i)}>
            <t.icon size={15} /> <span>{t.label}</span>
            {i === index && !hover && !compact && <i className="progress" style={{ animationDuration: `${durationOf(t)}ms` }} key={`${index}-p`} />}
          </button>
        ))}
      </div>
      <div className="lp-site">
        <div className="lp-browser-bar">
          <span className="dots" aria-hidden="true"><i /><i /><i /></span>
          <span className="url"><Lock size={12} /> {tab.url}</span>
        </div>
        <div className="lp-site-screen" role="tabpanel" id="bd-panel" aria-labelledby={`bd-tab-${tab.id}`}>
          {screen}
        </div>
      </div>
      <p className="lp-demo-caption">Dados fictícios</p>
    </div>
  );
};
