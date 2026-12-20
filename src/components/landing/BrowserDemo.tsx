import React, { useEffect, useRef, useState } from 'react';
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

// Monitor com o sistema dentro: troca sozinho de tela, pausa com o mouse e obedece ao clique
export const BrowserDemo: React.FC = () => {
  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const [nonce, setNonce] = useState(0);
  const picked = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const visible = useInView(root);
  const reduced = usePrefersReducedMotion();
  const tab = TABS[index];

  useEffect(() => {
    if (reduced || hover || !visible) return;
    const timer = window.setTimeout(() => setIndex(i => (i + 1) % TABS.length), durationOf(tab));
    return () => window.clearTimeout(timer);
  }, [index, hover, visible, reduced, tab]);

  // Quem escolhe uma tela com o mouse a vê tocar do início quando sai; depois a rotação segue sozinha
  const choose = (i: number) => { picked.current = true; setIndex(i); setNonce(n => n + 1); };
  const leave = () => { setHover(false); if (picked.current) { picked.current = false; setNonce(n => n + 1); } };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (index + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    choose(next);
    root.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
  };

  return (
    <div className="lp-demo" ref={root} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(true); }} onPointerLeave={e => { if (e.pointerType === 'mouse') leave(); }}>
      <div className="lp-demo-tabs" role="tablist" aria-label="Telas do sistema" onKeyDown={onKey}>
        {TABS.map((t, i) => (
          <button key={t.id} type="button" role="tab" id={`bd-tab-${t.id}`} aria-selected={i === index} aria-controls="bd-panel" tabIndex={i === index ? 0 : -1} className={i === index ? 'is-on' : ''} onClick={() => choose(i)}>
            <t.icon size={15} /> <span>{t.label}</span>
            {i === index && !reduced && !hover && <i className="progress" style={{ animationDuration: `${durationOf(t)}ms` }} key={`${index}-p`} />}
          </button>
        ))}
      </div>
      <div className="lp-site">
        <div className="lp-browser-bar">
          <span className="dots" aria-hidden="true"><i /><i /><i /></span>
          <span className="url"><Lock size={12} /> {tab.url}</span>
        </div>
        <div className="lp-site-screen" role="tabpanel" id="bd-panel" aria-labelledby={`bd-tab-${tab.id}`}>
          <NavCtx.Provider value={{ tabs: TABS, index, select: choose, timer: reduced || hover || !visible ? undefined : durationOf(tab) }}>
            <tab.Screen key={`${tab.id}-${nonce}`} />
          </NavCtx.Provider>
        </div>
      </div>
      <p className="lp-demo-caption">Dados fictícios</p>
    </div>
  );
};
