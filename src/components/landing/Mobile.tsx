import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, BarChart3, Bot, CalendarDays, Check, Download, Flame, Home, ListChecks, MessageSquare, Monitor, Phone, Send, Share, Smile, Snowflake, Sparkles, Users, Workflow, X, Clock,
} from 'lucide-react';
import { AI_NAME, AI_PERSONA, LiveThread, TaskRow, Who, d } from './demos';
import { useInView, usePrefersReducedMotion } from './hooks';

/* Versão celular: as mesmas telas, redesenhadas em formato de aplicativo (uma coluna, toque e arraste) */

const Device: React.FC<{ title: string; sub?: string; ai?: boolean; children: React.ReactNode; tall?: boolean }> = ({ title, sub, ai, children, tall }) => (
  <div className={`ap m-device${tall ? ' is-tall' : ''}`}>
    <div className="m-status"><b>9:41</b><i /></div>
    <header className="m-head">
      <span className={`m-av${ai ? ' ai' : ''}`}>{ai ? <Bot size={15} /> : title.slice(0, 2).toUpperCase()}</span>
      <div><b>{title}</b>{sub && <small>{sub}</small>}</div>
    </header>
    <div className="m-body">{children}</div>
  </div>
);

const Composer: React.FC<{ hint?: string }> = ({ hint = 'Digite uma mensagem' }) => (
  <footer className="m-composer"><Smile size={15} /><span>{hint}</span><Send size={14} /></footer>
);

const Chat: React.FC<{ title: string; sub?: string; ai?: boolean; clock: string; tall?: boolean; children: React.ReactNode; extra?: React.ReactNode }> = ({ title, sub, ai, clock, tall, children, extra }) => (
  <Device title={title} sub={sub} ai={ai} tall={tall}>
    {extra}
    <LiveThread clock={clock}>{children}</LiveThread>
    <Composer />
  </Device>
);

const FichaBar: React.FC<{ rows: [string, string, number][] }> = ({ rows }) => (
  <div className="m-fichabar">
    {rows.map(([k, v, at]) => <span key={k} className="d-in" style={d(at)}><Check size={10} /> {k}: <b>{v}</b></span>)}
  </div>
);

/* ---------- telas ---------- */
const KPI: React.FC<{ rows: [string, string, string?][] }> = ({ rows }) => (
  <div className="m-kpis">{rows.map(([l, v, delta], i) => <div key={l} className="d-in" style={d(0.1 + i * 0.1)}><small>{l}</small><b>{v}</b>{delta && <em>{delta}</em>}</div>)}</div>
);

const MInicio: React.FC = () => (
  <Device title="Início" sub="Bom dia, Marina">
    <KPI rows={[['Conversas hoje', '12'], ['Sem resposta', '0'], ['Visitas hoje', '3'], ['Tarefas da Luana', '4']]} />
    <h5 className="m-h">Minhas tarefas</h5>
    <TaskRow t={{ title: 'Retomar conversa com Juliana Prado', when: 'hoje, 15:00', owner: AI_NAME, ai: true, at: 0.5 }} />
    <TaskRow t={{ title: 'Ligar para Diego Matos', when: 'hoje, 16:30', owner: 'Camila', ai: true, at: 0.8 }} />
    <TaskRow t={{ title: 'Revisar propostas abertas', when: 'hoje, 17:00', owner: 'Marina', at: 1.1 }} />
  </Device>
);

const AG: [string, string, string][] = [['10:00', 'Visita · Marina S.', 'k1'], ['11:30', 'Reunião · Camila P.', 'k0'], ['14:00', 'Degustação · Diego M.', 'k2'], ['16:00', 'Visita · Carlos T.', 'k1'], ['17:30', 'Proposta · Beatriz S.', 'k0']];
const MAgenda: React.FC = () => (
  <Device title="Agenda" sub="Hoje, sábado">
    {AG.map(([h, l, k], i) => <div key={l} className={`ap-ag d-in ${k}`} style={d(0.15 + i * 0.2)}><b>{h}</b><span>{l}</span></div>)}
  </Device>
);

const MEquipe: React.FC = () => (
  <Chat title={AI_NAME} sub={`${AI_PERSONA} · online 24h`} ai clock="09:15">
    <p className="b out d-in" data-tm="09:15" style={d(0.3)}><strong>Marina Alves</strong>{AI_NAME}, temos promoção: 10% de desconto em contratos fechados com sinal, só até o fim do mês.</p>
    <p className="b in ai d-in" data-tm="09:15" style={d(2.2)}><Who />Entendido, Marina! Vou oferecer o desconto e avisar que vale até 31/12.</p>
    <p className="b out d-in" data-tm="09:16" style={d(4.6)}><strong>Marina Alves</strong>Isso. Só para propostas novas.</p>
    <div className="ap-note d-in" style={d(6.2)}><Sparkles size={12} /> Orientação salva no treinamento</div>
  </Chat>
);

const MConversas: React.FC = () => (
  <Chat title="Juliana Prado" sub={`SDR: ${AI_NAME} · WhatsApp`} clock="23:47" extra={<FichaBar rows={[['Nome', 'Juliana', 4.2], ['Evento', '15 anos', 9], ['Pessoas', '60', 13]]} />}>
    <p className="b in d-in" data-tm="23:47" style={d(0.2)}><strong>Juliana Prado</strong>Boa noite, queria um orçamento para uma festa.</p>
    <p className="b out ai d-in" data-tm="23:47" style={d(1.6)}><Who />Oi! Eu me chamo {AI_NAME}. Pode me dizer o seu nome?</p>
    <p className="b in d-in" data-tm="23:48" style={d(3.4)}><strong>Juliana Prado</strong>Juliana Prado.</p>
    <p className="b out ai d-in" data-tm="23:49" style={d(6)}><Who />Prazer, Juliana! Qual é o tipo de evento?</p>
    <p className="b in d-in" data-tm="23:49" style={d(8)}><strong>Juliana Prado</strong>15 anos da minha filha.</p>
    <p className="b out ai d-in" data-tm="23:50" style={d(10.4)}><Who />Que lindo! Para quantas pessoas?</p>
    <p className="b in d-in" data-tm="23:50" style={d(12.4)}><strong>Juliana Prado</strong>Umas 60.</p>
  </Chat>
);

const COLS: [string, string, [string, string, boolean?][]][] = [
  ['Novo lead', '#ef4444', [['Carlos Menezes', 'Corporativo'], ['Juliana Prado', 'Infantil']]],
  ['Em contato', '#0ea5e9', [['Roberto Almeida', '15 anos'], ['Fernanda Lopes', 'Casamento', true]]],
  ['Visita agendada', '#f59e0b', [['Lucas Ferreira', 'Infantil']]],
  ['Proposta', '#f97316', [['Joana Bastos', 'R$ 13.000'], ['Beatriz Souza', 'R$ 28.500']]],
];
const Funnel: React.FC<{ moving?: boolean }> = ({ moving = true }) => (
  <div className="m-cols">
    {COLS.map(([t, c, cards]) => (
      <section key={t} style={{ ['--c' as string]: c }}>
        <h6>{t}<em>{cards.length}</em></h6>
        {cards.map(([n, tag, ai]) => (
          <div key={n} className={`m-card${ai && moving ? ' is-ai d-in' : ''}`} style={ai && moving ? d(1.2) : undefined}>
            <b>{n}</b><span>{tag}</span>
            {ai && moving && <small><Bot size={10} /> Movido por {AI_NAME}</small>}
          </div>
        ))}
      </section>
    ))}
  </div>
);
const MFunil: React.FC = () => <Device title="Pipeline" sub="Funil comercial"><Funnel /></Device>;

const MAvatar: React.FC = () => (
  <Device title={AI_NAME} sub={`${AI_PERSONA} · trabalhando agora`} ai>
    <KPI rows={[['Conversas atendidas', '214', '+38%'], ['1ª resposta', '4 s', '-92%'], ['Fichas preenchidas', '187', '+41%'], ['Agendamentos', '43', '+27%'], ['Leads recuperados', '31', '+19%'], ['Passados à equipe', '22']]} />
  </Device>
);

const MDash: React.FC = () => (
  <Device title="Dashboard" sub="Comercial · últimos 30 dias">
    <KPI rows={[['Leads novos', '107', '+346%'], ['Agendamentos', '49', '+308%'], ['Comparecimento', '76%', '+33%'], ['Orçamentos', '31', '+288%'], ['Vendas fechadas', '12', '+140%']]} />
  </Device>
);

export const MOBILE_TABS: { id: string; label: string; icon: React.ElementType; ms: number; Screen: React.FC }[] = [
  { id: 'inicio', label: 'Início', icon: Home, ms: 4000, Screen: MInicio },
  { id: 'agenda', label: 'Agenda', icon: CalendarDays, ms: 3500, Screen: MAgenda },
  { id: 'equipe', label: 'Equipe', icon: Users, ms: 9500, Screen: MEquipe },
  { id: 'conversas', label: 'Conversas', icon: MessageSquare, ms: 15500, Screen: MConversas },
  { id: 'funil', label: 'Funil', icon: Workflow, ms: 5000, Screen: MFunil },
  { id: 'avatar', label: AI_PERSONA, icon: Bot, ms: 3500, Screen: MAvatar },
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3, ms: 3500, Screen: MDash },
];

// Primeira dobra no celular: o sistema como aplicativo, que gira sozinho e obedece ao toque
export const MobileHero: React.FC = () => {
  const reduced = usePrefersReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const visible = useInView(root);
  const [index, setIndex] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [touched, setTouched] = useState(false);
  const idle = useRef(0);
  const tab = MOBILE_TABS[index];

  useEffect(() => {
    if (reduced || touched || !visible) return;
    const t = window.setTimeout(() => setIndex(i => (i + 1) % MOBILE_TABS.length), tab.ms);
    return () => window.clearTimeout(t);
  }, [index, nonce, touched, visible, reduced, tab.ms]);

  const choose = (i: number) => {
    setIndex(i); setNonce(n => n + 1); setTouched(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setTouched(false), 6000);
  };

  return (
    <div className="m-hero" ref={root}>
      <div className="lp-demo-tabs" role="tablist" aria-label="Telas do sistema">
        {MOBILE_TABS.map((t, i) => (
          <button key={t.id} type="button" role="tab" aria-selected={i === index} className={i === index ? 'is-on' : ''} onClick={() => choose(i)}>
            <t.icon size={15} /> <span>{t.label}</span>
          </button>
        ))}
      </div>
      <div className="m-stage" key={`${tab.id}-${nonce}`}><tab.Screen /></div>
      <p className="lp-demo-caption">Dados fictícios</p>
    </div>
  );
};

/* ---------- Avatar de IA: passos em cartões que se arrastam ---------- */
const StepChatA: React.FC = () => (
  <Chat title="Juliana Prado" sub="WhatsApp · fora do expediente" clock="23:47" tall>
    <div className="ap-day">Hoje · 23:47 · fora do expediente</div>
    <p className="b in d-in" data-tm="23:47" style={d(0.3)}><strong>Juliana Prado</strong>Boa noite, ainda consigo um orçamento para este mês?</p>
    <div className="ap-note d-in" style={d(1.2)}><Clock size={12} /> Respondido em 4 segundos</div>
    <p className="b out ai d-in" data-tm="23:47" style={d(2.4)}><Who />Boa noite, Juliana! Consigo, sim. Qual data e quantas pessoas?</p>
    <p className="b in d-in" data-tm="23:48" style={d(4.4)}><strong>Juliana Prado</strong>Março, umas 60 pessoas.</p>
    <p className="b out ai d-in" data-tm="23:48" style={d(6)}><Who />Março tem sábados livres. Posso marcar uma visita amanhã às 10h?</p>
  </Chat>
);
const StepChatB: React.FC = () => (
  <Chat title="Juliana Prado" sub="Analisando o histórico" clock="14:20" tall>
    <p className="b in d-in" data-tm="14:20" style={d(0.2)}><strong>Juliana Prado</strong>Achei o valor alto, vi outro espaço mais barato. Mas o seu tem o espaço kids, né?</p>
    <div className="ap-analysis d-in" style={d(1)}>
      <h6><Sparkles size={12} /> {AI_NAME} analisou · cerca de 1 minuto</h6>
      {[['Momento', 'Comparando preços'], ['Objeção', 'Preço; valoriza o kids'], ['Decisão', 'Destacar o kids e oferecer visita']].map(([k, v], i) => <div key={k} className="row d-in" style={d(2 + i * 1.3)}><span>{k}</span><b>{v}</b></div>)}
    </div>
    <p className="b out ai d-in" data-tm="14:21" style={d(7)}><Who />O espaço kids é um diferencial, e vale ver ao vivo. Que tal uma visita amanhã às 10h?</p>
  </Chat>
);
const StepChatC: React.FC = () => (
  <Chat title="Marcos Teixeira" sub="Qualificação" clock="10:05" tall extra={<FichaBar rows={[['Evento', 'Casamento', 3], ['Pessoas', '120', 8], ['Período', 'Out/2027', 13], ['Pacote', 'Completo', 18]]} />}>
    <p className="b out ai d-in" data-tm="10:05" style={d(0.3)}><Who />Oi, Marcos! Eu me chamo {AI_NAME}. Qual é o tipo de evento?</p>
    <p className="b in d-in" data-tm="10:05" style={d(1.6)}><strong>Marcos Teixeira</strong>Casamento.</p>
    <p className="b out ai d-in" data-tm="10:06" style={d(4.4)}><Who />Que lindo! Quantas pessoas?</p>
    <p className="b in d-in" data-tm="10:06" style={d(6)}><strong>Marcos Teixeira</strong>Uns 120 convidados.</p>
    <p className="b out ai d-in" data-tm="10:07" style={d(9.2)}><Who />E já tem uma época em mente?</p>
    <p className="b in d-in" data-tm="10:07" style={d(11)}><strong>Marcos Teixeira</strong>Outubro do ano que vem.</p>
  </Chat>
);
const StepMoveM: React.FC = () => <Device title="Pipeline" sub="Funil comercial" tall><Funnel /></Device>;
const StepChatE: React.FC = () => (
  <Chat title="Juliana Prado" sub="Sem resposta desde ontem" clock="09:30" tall>
    <div className="ap-note d-in" style={d(0.2)}><Snowflake size={12} /> Frio · a {AI_NAME} vai insistir</div>
    <p className="b out ai d-in" data-tm="09:30" style={d(1)}><Who />Oi, Juliana! Março ainda faz sentido? Abriram duas datas.</p>
    <p className="b out ai d-in" data-tm="10:00" style={d(3)}><Who />Uma delas já tem outra família olhando. Seguro uma para você?</p>
    <p className="b out ai d-in" data-tm="12:00" style={d(5)}><Who />Posso te mandar fotos do espaço kids?</p>
    <p className="b out ai d-in" data-tm="16:00" style={d(7)}><Who />Última passada por hoje. Combinado?</p>
    <p className="b in d-in" data-tm="16:12" style={d(9.4)}><strong>Juliana Prado</strong>Oi! Tenho interesse sim. Pode segurar a data?</p>
    <div className="ap-note is-hot d-in" style={d(10.8)}><Flame size={12} /> Recuperado na 4ª tentativa</div>
  </Chat>
);
const StepTasksM: React.FC = () => (
  <Device title="Início" sub="Tarefas de hoje" tall>
    <div className="ap-note d-in" style={d(0.3)}><ListChecks size={12} /> {AI_NAME} criou tarefas ao conversar</div>
    <TaskRow t={{ title: 'Retomar conversa com Juliana Prado', when: 'hoje, 15:00', owner: AI_NAME, ai: true, at: 1.2 }} />
    <TaskRow t={{ title: 'Ligar para Diego Matos', when: 'hoje, 16:30', owner: 'Camila', ai: true, at: 2.4 }} />
    <TaskRow t={{ title: 'Revisar propostas abertas', when: 'hoje, 17:00', owner: 'Marina', at: 0.4 }} />
    <div className="ap-sync d-in" style={d(3.6)}><Sparkles size={12} /> A tarefa da Camila já aparece na tela dela</div>
    <div className="ap-note is-hot d-in" style={d(5)}><Check size={12} /> 15:00 · {AI_NAME} retomou a conversa</div>
  </Device>
);
const StepChatG: React.FC = () => (
  <Chat title="Juliana Prado" sub="Proposta enviada há 2 dias" clock="16:10" tall>
    <div className="ap-note d-in" style={d(0.2)}><Check size={12} /> Proposta de R$ 28.500 enviada</div>
    <p className="b out ai d-in" data-tm="16:10" style={d(1)}><Who />Conseguiu olhar a proposta? Se ficou alguma dúvida, me diga.</p>
    <p className="b in d-in" data-tm="16:24" style={d(2.8)}><strong>Juliana Prado</strong>Vi sim. Dá para parcelar em mais vezes?</p>
    <p className="b out ai d-in" data-tm="16:24" style={d(4.6)}><Who />Dá, sim. Vou chamar a Camila para fechar as condições com você.</p>
    <div className="ap-note is-hand d-in" style={d(6.4)}><Phone size={12} /> Passada para Camila com todo o contexto</div>
  </Chat>
);
const HOURS = [3, 1, 2, 1, 1, 2, 4, 8, 18, 26, 30, 24, 16, 22, 28, 26, 20, 17, 12, 9, 7, 6, 5, 4];
const Step247M: React.FC = () => (
  <Device title="Dashboard" sub="Atendimentos por hora, ontem" tall>
    <div className="ap-247"><div className="ap-card"><div className="hours">
      {HOURS.map((v, h) => <i key={h}><u className={`d-rise ${h >= 8 && h < 20 ? 'team' : 'ai'}`} style={{ height: `${v * 3}%`, ...d(0.1 + h * 0.05) }} /><small>{h % 6 === 0 ? `${h}h` : ''}</small></i>)}
    </div>
    <div className="legend"><span><u className="team" /> Equipe e {AI_PERSONA}</span><span><u className="ai" /> Só o {AI_PERSONA}</span></div></div></div>
  </Device>
);
const STEP_SCREENS: React.FC[] = [StepChatA, StepChatB, StepChatC, StepMoveM, StepChatE, StepTasksM, StepChatG, Step247M];

const Slide: React.FC<{ n: number; step: { icon: React.ElementType; title: string; text: string }; Screen: React.FC }> = ({ n, step, Screen }) => {
  const ref = useRef<HTMLLIElement>(null);
  const seen = useInView(ref, true, 0.55);
  return (
    <li ref={ref} className="m-slide">
      <span className="m-slide-n"><step.icon size={16} /> {AI_PERSONA} · passo {n} de 8</span>
      <h3>{step.title}</h3>
      <p>{step.text}</p>
      <div className="m-slide-screen">{seen ? <Screen /> : null}</div>
    </li>
  );
};

export const AvatarCarousel: React.FC<{ steps: { icon: React.ElementType; title: string; text: string }[]; onCta?: () => void }> = ({ steps, onCta }) => {
  const list = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const node = list.current; if (!node) return;
    const on = () => setAt(Math.round(node.scrollLeft / (node.scrollWidth / (steps.length + 1))));
    node.addEventListener('scroll', on, { passive: true });
    return () => node.removeEventListener('scroll', on);
  }, [steps.length]);
  const go = (i: number) => { const node = list.current; if (node) node.scrollTo({ left: i * (node.scrollWidth / (steps.length + 1)), behavior: 'smooth' }); };
  return (
    <div className="m-car">
      <ol ref={list}>
        {steps.map((s, i) => <Slide key={s.title} n={i + 1} step={s} Screen={STEP_SCREENS[i]} />)}
        <li className="m-slide m-slide-end">
          <span className="m-slide-n"><Bot size={16} /> {AI_PERSONA}</span>
          <h3>Aproveite agora e construa o seu Avatar de IA.</h3>
          <p>Ele já pode estar atendendo, analisando e fazendo follow-up na sua operação ainda este mês.</p>
          {onCta && <button type="button" className="lp-btn" onClick={onCta}>Quero construir o meu Avatar <ArrowRight size={16} /></button>}
        </li>
      </ol>
      <div className="m-car-dots">
        {Array.from({ length: steps.length + 1 }, (_, i) => <button key={i} type="button" aria-label={`Ir para o passo ${i + 1}`} className={i === at ? 'is-on' : ''} onClick={() => go(i)} />)}
      </div>
      <p className="m-car-hint">Arraste para o lado para ver cada passo</p>
    </div>
  );
};

/* ---------- Instalar o app e alternar para a versão desktop ---------- */
type InstallEvent = Event & { prompt: () => Promise<void> };
export const useInstall = () => {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent); };
    window.addEventListener('beforeinstallprompt', on);
    return () => window.removeEventListener('beforeinstallprompt', on);
  }, []);
  return evt;
};

export const InstallSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const evt = useInstall();
  if (!open) return null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <div className="m-sheet-wrap" onClick={onClose}>
      <div className="m-sheet" role="dialog" aria-label="Instalar o app" onClick={e => e.stopPropagation()}>
        <button type="button" className="m-sheet-x" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        <span className="m-sheet-ico"><Download size={22} /></span>
        <h4>Leve o F5 System no seu celular</h4>
        <p>Instale o app na tela inicial para abrir o sistema com um toque, sem barra do navegador.</p>
        {evt ? (
          <button type="button" className="lp-btn" onClick={() => { void evt.prompt(); onClose(); }}>Instalar agora <Download size={16} /></button>
        ) : ios ? (
          <ol><li>Toque em <Share size={14} /> Compartilhar, na barra do Safari.</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li><li>Confirme em <b>Adicionar</b>.</li></ol>
        ) : (
          <ol><li>Abra o menu do navegador (três pontinhos).</li><li>Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</li><li>Confirme em <b>Instalar</b>.</li></ol>
        )}
      </div>
    </div>
  );
};

const FLAG = 'f5lp-desktop';
export const isDesktopForced = () => { try { return localStorage.getItem(FLAG) === '1'; } catch { return false; } };
export const applyViewport = () => {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  meta?.setAttribute('content', isDesktopForced() ? 'width=1280, viewport-fit=cover' : 'width=device-width, initial-scale=1.0, viewport-fit=cover');
};
export const setDesktopForced = (on: boolean) => {
  try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { /* sem armazenamento */ }
  window.location.reload();
};

export const BackToMobile: React.FC = () => {
  if (!isDesktopForced() || window.screen.width > 900) return null;
  return <button type="button" className="m-back" onClick={() => setDesktopForced(false)}><Phone size={14} /> Voltar à versão celular</button>;
};

export const DesktopLink: React.FC<{ className?: string }> = ({ className }) => (
  <button type="button" className={className} onClick={() => setDesktopForced(true)}><Monitor size={15} /> Ver versão desktop</button>
);

// Aplica a escolha (celular ou desktop) antes da primeira pintura da página
if (typeof document !== 'undefined') applyViewport();
