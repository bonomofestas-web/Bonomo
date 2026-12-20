import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BarChart3, Bot, CalendarDays, Home, Lock, MessageSquare, Users, Workflow } from 'lucide-react';
import { AgendaScreen, AI_PERSONA, AvatarDashScreen, ConversasScreen, DashScreen, EquipeScreen, FunnelScreen, InicioScreen, NavCtx } from './demos';
import { useInView, usePrefersReducedMotion } from './hooks';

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

// Mostra uma tela feita para desktop (w x h) reduzida até caber na largura disponível
export const Fit: React.FC<{ w: number; h: number; children: React.ReactNode }> = ({ w, h, children }) => {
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
  return <div ref={outer} className="fit" style={{ height: h * k }}><div style={{ width: w, height: h, transform: `scale(${k})`, transformOrigin: 'top left' }}>{children}</div></div>;
};

export const FIT_W = 780;
export const FIT_H = 800;

// Monitor com o sistema dentro: troca sozinho de tela, pausa com o mouse e obedece ao clique
export const BrowserDemo: React.FC<{ scroll?: boolean }> = ({ scroll }) => {
  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const [nonce, setNonce] = useState(0);
  const picked = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const visible = useInView(root);
  const reduced = usePrefersReducedMotion();
  const tab = TABS[index];
  const stage = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const byScroll = !!scroll && !reduced;

  // No celular cada rolada troca a tela: o palco fica preso e a posição da rolagem escolhe a aba
  useEffect(() => {
    if (!byScroll) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const node = root.current;
        const st = stage.current;
        if (!node || !st) return;
        const rect = node.getBoundingClientRect();
        const room = rect.height - st.offsetHeight;
        const p = Math.min(0.999, Math.max(0, (70 - rect.top) / room));
        setIndex(Math.floor(p * TABS.length));
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [byScroll]);

  // A aba ativa acompanha a rolagem dentro da fila de abas
  useEffect(() => {
    if (!byScroll) return;
    const row = tabsRef.current;
    const on = row?.querySelectorAll<HTMLElement>('[role=tab]')[index];
    if (row && on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.clientWidth) / 2, behavior: 'smooth' });
  }, [index, byScroll]);

  const jump = useCallback((i: number) => {
    const node = root.current;
    const st = stage.current;
    if (!node || !st) return;
    const room = node.offsetHeight - st.offsetHeight;
    const top = node.getBoundingClientRect().top + window.scrollY - 70;
    window.scrollTo({ top: top + ((i + 0.5) / TABS.length) * room, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (byScroll || reduced || hover || !visible) return;
    const timer = window.setTimeout(() => setIndex(i => (i + 1) % TABS.length), durationOf(tab));
    return () => window.clearTimeout(timer);
  }, [index, hover, visible, reduced, tab, byScroll]);

  // Quem escolhe uma tela com o mouse a vê tocar do início quando sai; depois a rotação segue sozinha
  const choose = (i: number) => { if (byScroll) { jump(i); return; } picked.current = true; setIndex(i); setNonce(n => n + 1); };
  const leave = () => { setHover(false); if (picked.current) { picked.current = false; setNonce(n => n + 1); } };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (index + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    choose(next);
    root.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
  };

  const screen = (
    <NavCtx.Provider value={{ tabs: TABS, index, select: choose, timer: byScroll || reduced || hover || !visible ? undefined : durationOf(tab) }}>
      {scroll ? <Fit w={FIT_W} h={FIT_H}><tab.Screen key={`${tab.id}-${nonce}`} /></Fit> : <tab.Screen key={`${tab.id}-${nonce}`} />}
    </NavCtx.Provider>
  );

  return (
    <div className={scroll ? 'lp-demo bd-track' : 'lp-demo'} style={scroll ? { ['--n' as string]: TABS.length } : undefined} ref={root} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(true); }} onPointerLeave={e => { if (e.pointerType === 'mouse') leave(); }}>
      <div className={scroll ? 'bd-stage' : undefined} ref={stage}>
      <div className="lp-demo-tabs" role="tablist" aria-label="Telas do sistema" onKeyDown={onKey} ref={tabsRef}>
        {TABS.map((t, i) => (
          <button key={t.id} type="button" role="tab" id={`bd-tab-${t.id}`} aria-selected={i === index} aria-controls="bd-panel" tabIndex={i === index ? 0 : -1} className={i === index ? 'is-on' : ''} onClick={() => choose(i)}>
            <t.icon size={15} /> <span>{t.label}</span>
            {i === index && !reduced && !hover && !byScroll && <i className="progress" style={{ animationDuration: `${durationOf(t)}ms` }} key={`${index}-p`} />}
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
      <p className="lp-demo-caption">{scroll ? 'Role para ver cada tela. Dados fictícios.' : 'Dados fictícios'}</p>
      </div>
    </div>
  );
};
