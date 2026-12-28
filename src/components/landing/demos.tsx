import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  BarChart3, Bot, CalendarDays, Check, Clock, Home, MessageSquare, Phone, Search,
  Smile, Sparkles, Target, Users, Plus, Flame, Snowflake, Send, ListChecks, Circle,
} from 'lucide-react';

// Réplicas simplificadas das telas do sistema, com dados fictícios. Quem anima é o CSS (.d-in).
export const AI_PERSONA = 'Avatar de IA';
export const AI_NAME = 'Luana';
export const AI_FULL = 'Luana Fiore';
export const d = (s: number): React.CSSProperties => ({ ['--d' as string]: `${s}s` });

export type NavTab = { id: string; label: string; icon: React.ElementType };
export const NavCtx = createContext<{ tabs: NavTab[]; index: number; select: (i: number) => void; timer?: number } | null>(null);

type Active = 'home' | 'agenda' | 'team' | 'msg' | 'funil' | 'dash';
const SIDE: [Active, React.ElementType][] = [['home', Home], ['agenda', CalendarDays], ['team', Users], ['msg', MessageSquare], ['funil', Target], ['dash', BarChart3]];
const NAV_ORDER: (string | 'sep')[] = ['inicio', 'agenda', 'equipe', 'sep', 'conversas', 'funil', 'avatar', 'dashboard'];

// Moldura igual à do sistema: barra lateral escura, barra superior com busca e a tela no meio.
// Na primeira dobra a barra lateral fica aberta e vira o menu da prévia.
export const AppShell: React.FC<{ active: Active; area: string; title: string; children: React.ReactNode }> = ({ active, area, title, children }) => {
  const nav = useContext(NavCtx);
  return (
    <div className={`ap${nav ? ' has-nav' : ''}`}>
      <aside className="ap-side" aria-label={nav ? 'Menu do sistema' : undefined} aria-hidden={nav ? undefined : true}>
        <img src={nav ? '/f5_logo.webp' : '/f5_mark.webp'} alt="" className={nav ? 'ap-logo-full' : undefined} />
        {nav && <img src="/f5_mark.webp" alt="" className="ap-logo-mark" />}
        {nav ? (
          <>
            {NAV_ORDER.map((id, k) => {
              if (id === 'sep') return <div key={k} className="ap-nav-sep" />;
              const i = nav.tabs.findIndex(t => t.id === id);
              if (i < 0) return null;
              const t = nav.tabs[i];
              return (
                <button key={t.id} type="button" className={`ap-nav is-link${i === nav.index ? ' is-on' : ''}`} onClick={() => nav.select(i)} aria-current={i === nav.index ? 'page' : undefined}>
                  <t.icon size={15} /> <span className="ap-nav-l">{t.label}</span>
                  {i === nav.index && nav.timer ? <i className="progress" key={`${nav.index}-p`} style={{ animationDuration: `${nav.timer}ms` }} /> : null}
                </button>
              );
            })}
            <div className="ap-user"><i className="ap-me">MA</i><div><b>Marina Alves</b><small>Gestora comercial</small></div></div>
          </>
        ) : (
          <>
            {SIDE.map(([key, Icon]) => <span key={key} className={key === active ? 'is-on' : ''}><Icon size={16} /></span>)}
            <i className="ap-me">MA</i>
          </>
        )}
      </aside>
      <div className="ap-main">
        <header className="ap-top">
          <div className="ap-crumb"><small>{area}</small><em>/</em><b>{title}</b></div>
          <div className="ap-search"><Search size={13} /> Buscar contatos, leads, contratos... <kbd>Ctrl K</kbd></div>
          <span className="ap-plus"><Plus size={13} /></span>
        </header>
        <div className="ap-body">{children}</div>
      </div>
    </div>
  );
};

// Conversa que vai "acontecendo": cada item entra no seu tempo (--d) e o mais novo fica embaixo, empurrando os antigos para cima
const addMin = (clock: string, m: number) => { const [h, mi] = clock.split(':').map(Number); const t = (h * 60 + mi + m) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
export const LiveThread: React.FC<{ children: React.ReactNode; clock?: string }> = ({ children, clock }) => {
  const flat = (node: React.ReactNode): React.ReactElement[] => React.Children.toArray(node).flatMap(c => (React.isValidElement(c) && c.type === React.Fragment ? flat((c.props as { children?: React.ReactNode }).children) : [c as React.ReactElement]));
  const items = flat(children);
  const times = items.map(c => parseFloat(String(((c.props as { style?: Record<string, string> }).style || {})['--d'] ?? '0')) || 0);
  const reduced = false; // não segue o aviso do sistema: o cliente precisa ver a mesma página
  const [n, setN] = useState(reduced ? items.length : 0);
  useEffect(() => {
    if (reduced) return;
    const timers = times.map((t, i) => window.setTimeout(() => setN(x => Math.max(x, i + 1)), t * 1000));
    return () => timers.forEach(window.clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="ap-thread">
      {items.slice(0, n).map((c, i) => {
        const p = c.props as { style?: object; className?: string; children?: React.ReactNode; 'data-tm'?: string };
        const isBubble = !!clock && typeof p.className === 'string' && /(^|\s)b(\s|$)/.test(p.className);
        const kids = isBubble ? [...React.Children.toArray(p.children), <span key="tm" className="bt">{p['data-tm'] || addMin(clock as string, Math.floor(times[i] / 6))}</span>] : p.children;
        return React.cloneElement(c, { key: i, style: { ...(p.style || {}), ['--d' as string]: '0s' } } as object, ...(isBubble ? [kids] : []));
      })}
    </div>
  );
};

export const Chip: React.FC<{ tone: string; children: React.ReactNode }> = ({ tone, children }) => <span className={`ap-chip ${tone}`}>{children}</span>;

/* ---------- Funil ---------- */
type KCard = { code: string; name: string; phone: string; chips: [string, string][]; msg: string; unread?: number; value: string };
const KCOLS: { title: string; tone: string; count: number; value: string; cards: KCard[] }[] = [
  { title: 'NOVO LEAD', tone: 'red', count: 22, value: 'R$ 0', cards: [
    { code: 'LEAD-D00002', name: 'Carlos Menezes', phone: '(21) 98810-0002', chips: [['red', '3H'], ['pur', 'CORPORATIVO']], msg: 'Boa tarde, vocês fazem confraternização?', unread: 1, value: 'R$ 0' },
    { code: 'LEAD-D00001', name: 'Juliana Prado', phone: '(21) 98810-0001', chips: [['amb', '40M'], ['pur', 'INFANTIL']], msg: 'Seria para umas 60 pessoas, em março.', unread: 2, value: 'R$ 0' },
  ] },
  { title: 'EM CONTATO', tone: 'blue', count: 40, value: 'R$ 0', cards: [
    { code: 'LEAD-D00004', name: 'Roberto Almeida', phone: '(21) 98810-0004', chips: [['red', '2D 22H'], ['pur', '15 ANOS']], msg: 'Uns 150.', unread: 1, value: 'R$ 0' },
    { code: 'LEAD-D00003', name: 'Fernanda Lopes', phone: '(21) 98810-0003', chips: [['blue', '< 1M'], ['pur', 'CASAMENTO']], msg: 'Sábado pela manhã seria ótimo.', unread: 1, value: 'R$ 0' },
  ] },
  { title: 'VISITA AGENDADA', tone: 'amb', count: 16, value: 'R$ 0', cards: [
    { code: 'LEAD-D00006', name: 'Lucas Ferreira', phone: '(21) 98810-0006', chips: [['blue', '< 1M'], ['pur', 'INFANTIL']], msg: 'Combinado, estaremos aí!', unread: 1, value: 'R$ 0' },
  ] },
  { title: 'PROPOSTA', tone: 'ora', count: 16, value: 'R$ 381.400', cards: [
    { code: 'LEAD-H00003', name: 'Joana Bastos', phone: '(21) 97701-0002', chips: [['blue', '< 1M']], msg: 'Mensagem nova', unread: 1, value: 'R$ 13.000' },
    { code: 'LEAD-D00007', name: 'Beatriz Souza', phone: '(21) 98810-0007', chips: [['pur', 'CASAMENTO'], ['red', 'QUENTE']], msg: 'Claro, Beatriz! A Camila retorna em instantes.', value: 'R$ 28.500' },
  ] },
];

const KCardView: React.FC<{ c: KCard; cls?: string; delay: number; style?: React.CSSProperties; badge?: string }> = ({ c, cls = '', delay, style, badge }) => (
  <div className={`ap-kcard d-in ${cls}`} style={{ ...d(delay), ...style }}>
    <small>{c.code}</small>
    <b>{c.name}</b>
    <span className="ph">{c.phone}</span>
    <div className="chips">{c.chips.map(([t, l]) => <Chip key={l} tone={t}>{l}</Chip>)}{badge && <Chip tone="ai"><Bot size={9} /> {badge}</Chip>}</div>
    <p><i />{c.msg}{c.unread ? <em>{c.unread}</em> : null}</p>
    <footer><strong>{c.value}</strong><span>Origem: WhatsApp</span></footer>
  </div>
);

export const FunnelScreen: React.FC<{ ai?: boolean }> = ({ ai = true }) => (
  <AppShell active="funil" area="COMERCIAL" title="Pipeline Principal">
    <div className="ap-bar">
      <span className="seg"><b>Todos</b><i>Em aberto</i><i>Meus leads</i></span>
      <span className="ap-btn">Tempo de Espera (Prioridade)</span>
      <span className="ap-stats">123 leads · Oportunidades na mesa <b>R$ 381.400</b> · Fechamentos <b>14</b></span>
      <span className="ap-btn is-green"><Plus size={12} /> Adicionar Lead</span>
    </div>
    <div className="ap-kanban">
      {KCOLS.map((col, ci) => (
        <div key={col.title} className={`ap-kcol ${col.tone}`}>
          <header><b>{col.title}</b><span>{col.count}</span><small>{col.value}</small></header>
          {col.cards.map((c, i) => {
            const moving = ci === 1 && i === 1;
            return <KCardView key={c.code} c={c} delay={0.15 + ci * 0.1 + i * 0.1} cls={moving ? `is-moving${ai ? ' is-ai' : ''}` : ''} />;
          })}
          {ci === 2 && <KCardView c={KCOLS[1].cards[1]} cls={`is-arrive${ai ? ' is-ai' : ''}`} delay={0} badge={ai ? `Movido por ${AI_NAME}` : undefined} />}
        </div>
      ))}
    </div>
  </AppShell>
);

/* ---------- Mensagens ---------- */
// Três conversas abertas (com tempo correndo) e duas já respondidas (sem tempo, como no sistema)
const CONVS: [string, string, string, string, string, number][] = [
  ['JP', 'Juliana Prado', 'Boa noite, queria um orçamento.', '1m', 'grn', 1], ['RA', 'Roberto Almeida', 'Uns 150.', '2m', 'grn', 1],
  ['FL', 'Fernanda Lopes', 'Sábado pela manhã seria ótimo.', '3m', 'grn', 1], ['CM', 'Carlos Menezes', 'Combinado, obrigado!', '18:40', '', 0],
  ['AR', 'Amanda Rocha', 'Perfeito, te espero amanhã.', '17:12', '', 0],
];

const Conv: React.FC<{ on?: boolean; i: number; c: (typeof CONVS)[number] }> = ({ on, i, c }) => (
  <div className={`ap-conv d-in${on ? ' is-on is-ai' : ''}`} style={d(0.1 + i * 0.08)}>
    <i className="av">{c[0]}</i>
    <div><b>{c[1]}{on && <em className="ai-tag"><Bot size={9} /> IA</em>}</b><span>{c[2]}</span></div>
    <div className="r">{c[4] ? <Chip tone={c[4]}><Clock size={9} /> {c[3]}</Chip> : <small className="t">{c[3]}</small>}{c[5] > 0 && <em>{c[5]}</em>}</div>
  </div>
);

export const ChatScreen: React.FC<{ ai?: boolean; thread?: React.ReactNode; title?: string; clock?: string }> = ({ ai = true, thread, title, clock = '23:47' }) => (
  <AppShell active="msg" area="FERRAMENTAS" title="Mensagens">
    <div className="ap-msgs">
      <aside>
        <div className="ap-tabs"><i>Em aberto</i><i>Meus</i><b>Todos</b></div>
        {CONVS.map((c, i) => <Conv key={c[1]} c={c} i={i} on={i === 0} />)}
      </aside>
      <section>
        <header>
          <i className="av">JP</i>
          <div><b>{title || 'Juliana Prado'} <Chip tone="amb">Decisor</Chip></b><span><Phone size={10} /> (21) 98810-0001 · {ai ? `SDR: ${AI_NAME}` : `SDR: ${AI_NAME}`}</span></div>
        </header>
        <LiveThread clock={clock}>{thread || (
          <>
            <div className="ap-day">Hoje · WhatsApp Comercial</div>
            <p className="b in d-in" style={d(0.3)}><strong>Juliana Prado</strong>Boa noite, ainda consigo um orçamento para este mês?</p>
            <p className={`b out d-in${ai ? ' ai' : ''}`} style={d(1.3)}><strong>{ai ? `${AI_NAME} · ${AI_PERSONA}` : AI_NAME}</strong>Boa noite, Juliana! Consigo, sim. Qual data e quantas pessoas?</p>
            <p className="b in d-in" style={d(2.4)}><strong>Juliana Prado</strong>Seria para umas 60 pessoas, em março.</p>
            <p className={`b out d-in${ai ? ' ai' : ''}`} style={d(3.4)}><strong>{ai ? `${AI_NAME} · ${AI_PERSONA}` : AI_NAME}</strong>Março tem sábados livres. Posso marcar uma visita amanhã às 10h?</p>
          </>
        )}</LiveThread>
        <footer><Smile size={14} /> <span>Digite uma mensagem</span><Send size={13} /></footer>
      </section>
    </div>
  </AppShell>
);

/* ---------- Ficha preenchida pelo Avatar enquanto qualifica ---------- */
type FRow = { label: string; value: string; at: number };

const FichaPanel: React.FC<{ name: string; code: string; rows: FRow[]; className?: string }> = ({ name, code, rows, className = '' }) => (
  <aside className={`ap-fichap ${className}`}>
    <div className="h"><b>{name}</b><Chip tone="grn"><Clock size={9} /> agora</Chip></div>
    <small className="code">CÓDIGO: {code}</small>
    <div className="stage">NOVO LEAD</div>
    <h5>DADOS PRIORITÁRIOS</h5>
    {rows.map(r => (
      <div key={r.label} className="f"><span>{r.label}</span>
        <b className="d-type" style={{ ['--n' as string]: r.value.length, ...d(r.at) }}>{r.value}</b>
        <em className="d-in" style={d(r.at + r.value.length * 0.04 + 0.1)}><Bot size={9} /> {AI_NAME}</em>
      </div>
    ))}
  </aside>
);

export const Who: React.FC = () => <strong>{AI_NAME} · {AI_PERSONA}</strong>;

// Conversa de qualificação: cada resposta do cliente preenche um campo da ficha
export const StepFicha: React.FC = () => (
  <AppShell active="funil" area="COMERCIAL" title="Pipeline Principal">
    <div className="ap-ficha">
      <FichaPanel name="Marcos Teixeira" code="LEAD-D00031" rows={[
        { label: 'Tipo de evento', value: 'Casamento', at: 3 }, { label: 'Nº de pessoas', value: '120 convidados', at: 8 },
        { label: 'Período', value: 'Outubro de 2027', at: 13.2 }, { label: 'Pacote de interesse', value: 'Completo com buffet', at: 18 }, { label: 'Temperatura', value: 'Quente', at: 20 },
      ]} />
      <section className="ap-ficha-chat">
        <LiveThread clock="10:05">
          <p className="b out ai d-in" data-tm="10:05" style={d(0.3)}><Who />Oi, Marcos! Eu me chamo {AI_NAME}. Para eu te ajudar melhor: qual é o tipo de evento?</p>
          <p className="b in d-in" data-tm="10:05" style={d(2)}><strong>Marcos Teixeira</strong>Casamento.</p>
          <p className="b out ai d-in" data-tm="10:06" style={d(5.2)}><Who />Que lindo! Quantas pessoas você pretende convidar?</p>
          <p className="b in d-in" data-tm="10:06" style={d(7)}><strong>Marcos Teixeira</strong>Uns 120 convidados.</p>
          <p className="b out ai d-in" data-tm="10:07" style={d(10.2)}><Who />E já tem uma época em mente?</p>
          <p className="b in d-in" data-tm="10:07" style={d(12.2)}><strong>Marcos Teixeira</strong>Outubro do ano que vem.</p>
          <p className="b out ai d-in" data-tm="10:08" style={d(15.4)}><Who />Perfeito. Você prefere o pacote completo, com buffet?</p>
          <p className="b in d-in" data-tm="10:08" style={d(17.4)}><strong>Marcos Teixeira</strong>Completo, com buffet.</p>
        </LiveThread>
        <footer><Smile size={14} /> <span>Digite uma mensagem</span><Send size={13} /></footer>
      </section>
    </div>
  </AppShell>
);

/* ---------- Conversas: o Avatar atende e abre a ficha ---------- */
export const ConversasScreen: React.FC = () => (
  <AppShell active="msg" area="FERRAMENTAS" title="Mensagens">
    <div className="ap-msgs has-ficha">
      <aside>
        <div className="ap-tabs"><i>Em aberto</i><i>Meus</i><b>Todos</b></div>
        <div className="ap-convs">
          {CONVS.map((c, i) => <Conv key={c[1]} c={c} i={i} on={i === 0} />)}
        </div>
      </aside>
      <section>
        <header>
          <i className="av">JP</i>
          <div><b>Juliana Prado <Chip tone="grn">1ª resposta em 4 s</Chip></b><span><Phone size={10} /> (21) 98810-0001 · SDR: {AI_NAME}</span></div>
        </header>
        <LiveThread clock="23:47">
          <div className="ap-day">Hoje · WhatsApp Comercial</div>
          <p className="b in d-in" data-tm="23:47" style={d(0.2)}><strong>Juliana Prado</strong>Boa noite, queria um orçamento para uma festa.</p>
          <p className="b out ai d-in" data-tm="23:47" style={d(1.8)}><Who />Oi, tudo bem? Eu me chamo {AI_NAME} e vou fazer o seu atendimento hoje. Pode me informar o seu nome?</p>
          <p className="b in d-in" data-tm="23:48" style={d(4)}><strong>Juliana Prado</strong>Oi! Sou a Juliana Prado.</p>
          <div className="ap-note d-in" style={d(5.8)}><Bot size={12} /> {AI_NAME} preencheu o nome do lead na ficha</div>
          <p className="b out ai d-in" data-tm="23:49" style={d(7.6)}><Who />Prazer, Juliana! Qual é o tipo de evento que você está planejando?</p>
          <p className="b in d-in" data-tm="23:49" style={d(10)}><strong>Juliana Prado</strong>Aniversário de 15 anos da minha filha.</p>
          <div className="ap-note d-in" style={d(11.4)}><Bot size={12} /> Tipo de evento preenchido</div>
          <p className="b out ai d-in" data-tm="23:50" style={d(13)}><Who />Que lindo! Para quantas pessoas?</p>
          <p className="b in d-in" data-tm="23:50" style={d(15.2)}><strong>Juliana Prado</strong>Umas 60.</p>
        </LiveThread>
        <footer><Smile size={14} /> <span>Digite uma mensagem</span><Send size={13} /></footer>
      </section>
      <FichaPanel className="ap-slide" name="Juliana Prado" code="LEAD-D00001" rows={[
        { label: 'Nome', value: 'Juliana Prado', at: 5.8 }, { label: 'Tipo de evento', value: '15 anos', at: 11.4 }, { label: 'Nº de pessoas', value: '60 pessoas', at: 15.6 },
      ]} />
    </div>
  </AppShell>
);

/* ---------- Painel de eficiência do Avatar ---------- */
const AV_KPIS: [string, string, string][] = [['Conversas atendidas', '214', '+38%'], ['1ª resposta', '4 s', '-92%'], ['Fichas preenchidas', '187', '+41%'], ['Agendamentos', '43', '+27%'], ['Leads recuperados', '31', '+19%'], ['Passados à equipe', '22', 'com contexto']];
const AV_FEED: [string, string, string][] = [['agora', 'Preencheu a ficha de', 'Juliana Prado'], ['2 min', 'Moveu para Visita agendada', 'Lucas Ferreira'], ['9 min', 'Retomou a conversa com', 'Paula Gomes'], ['14 min', 'Passou a conversa para a Camila:', 'Diego Matos'], ['31 min', 'Agendou visita para amanhã:', 'Beatriz Souza']];

export const AvatarDashScreen: React.FC = () => (
  <AppShell active="dash" area="ATENDIMENTO" title={`${AI_NAME} · ${AI_PERSONA}`}>
    <div className="ap-dash ap-av">
      <div className="ap-who d-in">
        <span className="ico"><Bot size={22} /></span>
        <div><b>{AI_NAME}</b><span>{AI_PERSONA} · SDR de atendimento</span></div>
        <em><i /> Online agora · atendendo 24 horas</em>
      </div>
      <div className="ap-kpis is-six">
        {AV_KPIS.map(([label, value, delta], i) => (
          <div key={label} className="ap-kpi is-ai d-in" style={d(0.15 + i * 0.08)}><span>{label}</span><strong>{value}</strong><small><em>{delta}</em></small></div>
        ))}
      </div>
      <div className="ap-dash-row">
        <div className="ap-card">
          <h5>Eficiência do atendimento</h5>
          {[['Respondidas em até 1 minuto', 98], ['Fichas completas', 87], ['Visitas confirmadas', 76], ['Leads recuperados após 3 dias parados', 64]].map(([l, v], i) => (
            <div key={l as string} className="goal"><div><b>{l}</b><strong className="p">{v}%</strong></div><i><u className="d-grow p" style={{ width: `${v}%`, ...d(0.5 + i * 0.2) }} /></i></div>
          ))}
        </div>
        <div className="ap-card">
          <h5>O que o {AI_NAME} fez agora</h5>
          <ul className="ap-feed">
            {AV_FEED.map(([when, what, who], i) => <li key={who} className="d-in" style={d(0.6 + i * 0.25)}><small>{when}</small><span>{what} <b>{who}</b></span></li>)}
          </ul>
        </div>
      </div>
    </div>
  </AppShell>
);

/* ---------- Início (tarefas e agenda do dia) ---------- */
type Task = { title: string; when: string; owner: string; ai?: boolean; done?: boolean; at: number };

export const TaskRow: React.FC<{ t: Task }> = ({ t }) => (
  <div className={`ap-task d-in${t.done ? ' is-done' : ''}`} style={d(t.at)}>
    <Circle size={15} className="box" /><div><b>{t.title}</b><span>{t.when} · {t.owner}</span></div>
    {t.ai && <Chip tone="ai"><Bot size={9} /> Criada por {AI_NAME}</Chip>}
  </div>
);

export const InicioScreen: React.FC = () => (
  <AppShell active="home" area="WORKSPACE" title="Início">
    <div className="ap-home">
      <div className="ap-greet d-in"><b>Bom dia, Marina</b><span>Domingo, 20 de dezembro · veja o que pede a sua atenção</span></div>
      <div className="ap-kpis is-four">
        {[['Leads novos hoje', '12'], ['Conversas aguardando', '0'], ['Visitas hoje', '3'], ['Tarefas criadas pelo Avatar', '4']].map(([l, v], i) => (
          <div key={l} className={`ap-kpi d-in${i === 3 ? ' is-ai' : ''}`} style={d(0.15 + i * 0.08)}><span>{l}</span><strong>{v}</strong></div>
        ))}
      </div>
      <div className="ap-dash-row">
        <div className="ap-card">
          <h5>Minhas tarefas</h5>
          {[
            { title: 'Retomar conversa com Juliana Prado', when: 'hoje, 15:00', owner: AI_NAME, ai: true, at: 0.5 },
            { title: 'Ligar para Diego Matos sobre a proposta', when: 'hoje, 16:30', owner: 'Camila', ai: true, at: 0.75 },
            { title: 'Revisar propostas abertas', when: 'hoje, 17:00', owner: 'Marina', at: 1 },
            { title: 'Confirmar visita de Beatriz Souza', when: 'amanhã, 09:00', owner: AI_NAME, ai: true, at: 1.25 },
          ].map(t => <TaskRow key={t.title} t={t} />)}
        </div>
        <div className="ap-card">
          <h5>Agenda de hoje</h5>
          {[['10:00', 'Visita · Marina S.', 'k1'], ['14:00', 'Degustação · Diego M.', 'k2'], ['16:00', 'Reunião · Camila P.', 'k0']].map(([h, l, k], i) => (
            <div key={l} className={`ap-ag d-in ${k}`} style={d(0.6 + i * 0.25)}><b>{h}</b><span>{l}</span></div>
          ))}
        </div>
      </div>
    </div>
  </AppShell>
);

/* ---------- Equipe: conversa com o Avatar como colega ---------- */
const TEAM: [string, string, string, boolean][] = [['MA', 'Marina Alves', 'Gestora comercial · você', false], ['CD', 'Camila Duarte', 'Vendedora', false], ['CS', 'Carlos Souza', 'SDR', false], ['RC', AI_NAME, `${AI_PERSONA} · online 24h`, true]];

export const EquipeScreen: React.FC = () => (
  <AppShell active="team" area="EQUIPE" title="Equipe">
    <div className="ap-msgs ap-team">
      <aside>
        <div className="ap-tabs"><b>Time</b><i>Grupos</i></div>
        {TEAM.map(([ini, name, role, ai], i) => (
          <div key={name} className={`ap-conv d-in${ai ? ' is-on is-ai' : ''}`} style={d(0.1 + i * 0.08)}>
            <i className={`av${ai ? ' ai' : ''}`}>{ai ? <Bot size={14} /> : ini}</i><div><b>{name}</b><span>{role}</span></div>
          </div>
        ))}
      </aside>
      <section>
        <header>
          <i className="av ai"><Bot size={14} /></i>
          <div><b>{AI_NAME}</b><span>{AI_PERSONA} · SDR de atendimento · online 24h</span></div>
          <span className="ap-aibadge"><Bot size={11} /> {AI_PERSONA}</span>
        </header>
        <LiveThread clock="09:15">
          <div className="ap-day">Hoje · conversa interna</div>
          <p className="b out d-in" style={d(0.3)}><strong>Marina Alves</strong>{AI_NAME}, a partir de hoje temos uma promoção: 10% de desconto em contratos fechados com sinal, válida só até o fim deste mês.</p>
          <p className="b in ai d-in" style={d(2)}><Who />Entendido, Marina. Vou oferecer o desconto de 10% para quem fechar com sinal e avisar que vale até 31/12. Depois dessa data eu volto a usar a condição normal.</p>
          <p className="b out d-in" style={d(4.4)}><strong>Marina Alves</strong>Isso. E não ofereça para quem já recebeu proposta antes de hoje.</p>
          <p className="b in ai d-in" style={d(6)}><Who />Combinado: só para propostas novas. Já apliquei nas conversas em andamento que se encaixam.</p>
          <div className="ap-note d-in" style={d(7.4)}><Sparkles size={12} /> Orientação salva no treinamento de {AI_NAME} · vale até 31/12</div>
        </LiveThread>
        <footer><Smile size={14} /> <span>Escreva para {AI_NAME}</span><Send size={13} /></footer>
      </section>
    </div>
  </AppShell>
);

/* ---------- Passo: o Avatar cria tarefas para si e para a equipe ---------- */
export const StepTarefas: React.FC = () => (
  <AppShell active="home" area="WORKSPACE" title="Início">
    <div className="ap-split">
      <section className="ap-ficha-chat">
        <LiveThread clock="14:02">
          <p className="b in d-in" style={d(0.3)}><strong>Juliana Prado</strong>Estou numa reunião agora. Pode falar comigo mais tarde?</p>
          <p className="b out ai d-in" style={d(1.4)}><Who />Claro, Juliana! Volto a falar com você hoje às 15h.</p>
          <div className="ap-note d-in" style={d(2.4)}><ListChecks size={12} /> {AI_NAME} criou uma tarefa para ela mesma: retomar às 15h</div>
          <p className="b in d-in" style={d(4.4)}><strong>Diego Matos</strong>Gostei da proposta, mas queria falar com alguém por telefone.</p>
          <p className="b out ai d-in" style={d(5.6)}><Who />Perfeito, Diego! Vou pedir para a Camila, que cuida do seu atendimento, ligar hoje às 16h30.</p>
          <div className="ap-note is-hand d-in" style={d(6.6)}><Phone size={12} /> {AI_NAME} marcou a Camila e criou a tarefa de ligação</div>
          <div className="ap-note is-hot d-in" style={d(9)}><Check size={12} /> 15:00 · {AI_NAME} executou a tarefa e retomou a conversa</div>
        </LiveThread>
        <footer><Smile size={14} /> <span>Digite uma mensagem</span><Send size={13} /></footer>
      </section>
      <aside className="ap-tasks">
        <h5><ListChecks size={14} /> Início · tarefas de hoje</h5>
        <TaskRow t={{ title: 'Retomar conversa com Juliana Prado', when: 'hoje, 15:00', owner: AI_NAME, ai: true, at: 2.6 }} />
        <TaskRow t={{ title: 'Ligar para Diego Matos sobre a proposta', when: 'hoje, 16:30', owner: 'Camila', ai: true, at: 6.8 }} />
        <TaskRow t={{ title: 'Revisar propostas abertas', when: 'hoje, 17:00', owner: 'Marina', at: 0.2 }} />
        <div className="ap-sync d-in" style={d(7.6)}><Sparkles size={12} /> A tarefa da Camila já aparece na tela Início dela</div>
      </aside>
    </div>
  </AppShell>
);

/* ---------- Dashboard ---------- */
const KPIS: [string, string, string, string][] = [['Leads novos', '107', '+346%', 'antes 24'], ['Agendamentos marcados', '49', '+308%', 'antes 12'], ['Comparecimento', '76%', '+33%', 'antes 57%'], ['Orçamentos enviados', '31', '+288%', 'antes 8'], ['Vendas fechadas', '12', '+140%', 'antes 5']];

export const DashScreen: React.FC = () => (
  <AppShell active="dash" area="COMERCIAL" title="Dashboard Comercial">
    <div className="ap-dash">
      <div className="ap-kpis">
        {KPIS.map(([label, value, delta, before], i) => (
          <div key={label} className="ap-kpi d-in" style={d(0.1 + i * 0.08)}>
            <span>{label}</span><strong>{value}</strong>
            <small><em>{delta}</em> {before}</small>
            <div className="spark">{Array.from({ length: 14 }, (_, k) => <i key={k} style={{ height: `${20 + ((k * 37 + i * 19) % 70)}%` }} />)}</div>
          </div>
        ))}
      </div>
      <div className="ap-strip d-in" style={d(0.5)}><b>O time trabalha no período</b><span>Mensagens enviadas <strong>1.254</strong></span><span>Conversas atendidas <strong>120</strong></span><span>1ª resposta <strong>24 min</strong></span></div>
      <div className="ap-dash-row">
        <div className="ap-card">
          <h5>Quanto a empresa avançou</h5>
          <strong className="big">R$ 243.000 <em>+106%</em></strong>
          <svg viewBox="0 0 400 130" preserveAspectRatio="none" aria-hidden="true">
            <polyline className="dash" points="0,125 400,12" />
            <polyline className="prev" points="0,100 60,92 120,92 180,70 240,70 300,66 400,66" />
            <polyline className="now d-draw" points="0,125 50,122 90,110 130,70 180,70 230,62 270,58 300,30 350,28 400,10" />
          </svg>
        </div>
        <div className="ap-card is-goal">
          <h5>Meta do mês</h5>
          {[['Vendas', '12 de 16', 75, 'g'], ['Faturamento', 'R$ 243.000 de R$ 380.000', 64, 'r'], ['Agendamentos realizados', '38 de 50', 76, 'g']].map(([l, t, v, tone], i) => (
            <div key={l as string} className="goal"><div><b>{l}</b><strong className={tone as string}>{v}%</strong></div><i><u className={`d-grow ${tone}`} style={{ width: `${v}%`, ...d(0.5 + i * 0.2) }} /></i><small>{t}</small></div>
          ))}
        </div>
      </div>
    </div>
  </AppShell>
);

/* ---------- Agenda ---------- */
const EV: Record<number, [string, string][]> = {
  2: [['k1', '10:00 Visita · Marina S.']], 4: [['k2', '15:00 Degustação · Bruno']], 9: [['k1', '09:30 Visita · Paula G.'], ['k0', '14:00 Reunião']],
  11: [['k2', '16:00 Degustação · Diego']], 16: [['k1', '10:00 Visita · Camila']], 18: [['k0', '11:00 Reunião · Rafael'], ['k1', '15:30 Visita']], 20: [['k1', '10:00 Visita · Juliana'], ['k2', '14:00 Degustação']],
  23: [['k0', '19:00 Evento · Família Lopes']], 25: [['k1', '09:00 Visita · Lucas']],
};

export const AgendaScreen: React.FC = () => (
  <AppShell active="agenda" area="WORKSPACE" title="Agenda">
    <div className="ap-agenda">
      <aside>
        <span className="ap-btn is-blue"><Plus size={12} /> Tarefa pessoal</span>
        <div className="mini"><b>Dezembro 2026</b>{Array.from({ length: 31 }, (_, k) => <i key={k} className={k + 1 === 20 ? 'on' : ''}>{k + 1}</i>)}</div>
        <div className="leg"><span><u className="k1" /> Visitas</span><span><u className="k2" /> Degustações</span><span><u className="k0" /> Compromissos</span></div>
      </aside>
      <section>
        <div className="head"><b>Dezembro de 2026</b><span className="seg"><i>Dia</i><i>3 dias</i><b>Mês</b><i>Ano</i></span></div>
        <div className="grid">
          {['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'].map(w => <small key={w}>{w}</small>)}
          {Array.from({ length: 35 }, (_, k) => {
            const day = k - 1; // 29/11 ... 
            const n = day <= 0 ? 30 + day : day > 31 ? day - 31 : day;
            const real = day >= 1 && day <= 31;
            return (
              <div key={k} className={`cell${day === 20 ? ' today' : ''}${real ? '' : ' off'}`}>
                <span>{n}</span>
                {real && (EV[day] || []).map(([tone, label], e) => <p key={label} className={`ev ${tone} d-in`} style={d(0.2 + (day % 9) * 0.18 + e * 0.1)}>{label}</p>)}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  </AppShell>
);

/* ---------- Passos do Avatar autônomo ---------- */
const AI = `${AI_NAME} · ${AI_PERSONA}`;

export const StepAtende: React.FC = () => (
  <ChatScreen ai clock="23:47" thread={(
    <>
      <div className="ap-day">Hoje · 23:47 · fora do expediente</div>
      <p className="b in d-in" data-tm="23:47" style={d(0.3)}><strong>Juliana Prado</strong>Boa noite, ainda consigo um orçamento para este mês?</p>
      <div className="ap-note d-in" style={d(1.2)}><Clock size={12} /> Respondido em 4 segundos, sem ninguém da equipe online</div>
      <p className="b out ai d-in" data-tm="23:47" style={d(2.2)}><strong>{AI}</strong>Boa noite, Juliana! Consigo, sim. Qual data você tem em mente e para quantas pessoas?</p>
      <p className="b in d-in" data-tm="23:48" style={d(4.6)}><strong>Juliana Prado</strong>Março, umas 60 pessoas.</p>
      <p className="b out ai d-in" data-tm="23:48" style={d(6.4)}><strong>{AI}</strong>Perfeito! Março tem sábados livres. Posso reservar uma visita amanhã às 10h?</p>
    </>
  )} />
);

export const StepAnalisa: React.FC = () => (
  <ChatScreen ai clock="14:20" thread={(
    <>
      <p className="b in" data-tm="14:20"><strong>Juliana Prado</strong>Achei o valor alto, vi outro espaço mais barato. Mas o seu tem o espaço kids, né?</p>
      <div className="ap-analysis d-in" style={d(1)}>
        <h6><Sparkles size={12} /> {AI_NAME} analisou a conversa e o histórico · levou cerca de 1 minuto</h6>
        {[['Perfil', 'Mãe organizando 15 anos, decide sozinha'], ['Momento', 'Comparando preços com outro espaço'], ['Objeção', 'Preço; valoriza o espaço kids'], ['Decisão', 'Destacar o espaço kids e oferecer visita']].map(([k, v], i) => (
          <div key={k} className="row d-in" style={d(2.4 + i * 1.4)}><span>{k}</span><b>{v}</b></div>
        ))}
      </div>
      <p className="b out ai d-in" data-tm="14:21" style={d(9)}><strong>{AI}</strong>O espaço kids é um dos nossos diferenciais, e vale ver ao vivo. Que tal uma visita amanhã às 10h?</p>
    </>
  )} />
);

export const StepMove: React.FC = () => <FunnelScreen ai />;

export const StepRecupera: React.FC = () => (
  <ChatScreen ai clock="09:30" thread={(
    <>
      <div className="ap-day">Ontem · lead parou de responder</div>
      <div className="ap-note d-in" style={d(0.3)}><Snowflake size={12} /> Temperatura: Frio · {AI_NAME} vai insistir até ele responder</div>
      <p className="b out ai d-in" data-tm="09:30" style={d(1.4)}><strong>{AI}</strong>Oi, Juliana! Passando para saber se março ainda faz sentido para a festa. Separei duas datas que acabaram de abrir.</p>
      <div className="ap-note d-in" style={d(3)}><Clock size={12} /> Sem resposta · nova tentativa em 30 min</div>
      <p className="b out ai d-in" data-tm="10:00" style={d(4.4)}><strong>{AI}</strong>Juliana, só reforçando: as duas datas são sábado, e uma delas já tem outra família olhando. Quer que eu segure uma para você?</p>
      <div className="ap-note d-in" style={d(6)}><Clock size={12} /> Sem resposta · nova tentativa em 2 h</div>
      <p className="b out ai d-in" data-tm="12:00" style={d(7.4)}><strong>{AI}</strong>Oi de novo! Se preferir, posso te mandar fotos do espaço kids e do salão para você olhar com calma.</p>
      <div className="ap-note d-in" style={d(9)}><Clock size={12} /> Sem resposta · nova tentativa em 4 h</div>
      <p className="b out ai d-in" data-tm="16:00" style={d(10.4)}><strong>{AI}</strong>Juliana, última passada por hoje: se não for o momento, me avise e eu volto a falar em outra data. Combinado?</p>
      <p className="b in d-in" data-tm="16:12" style={d(12.6)}><strong>Juliana Prado</strong>Oi! Desculpa a demora, tenho interesse sim. Pode segurar a data?</p>
      <div className="ap-note is-hot d-in" style={d(14)}><Flame size={12} /> Temperatura: Quente · lead recuperado na 4ª tentativa</div>
    </>
  )} />
);

export const StepFollow: React.FC = () => (
  <ChatScreen ai clock="16:10" thread={(
    <>
      <div className="ap-note d-in" style={d(0.2)}><Check size={12} /> Proposta de R$ 28.500 enviada há 2 dias</div>
      <p className="b out ai d-in" data-tm="16:10" style={d(1.2)}><strong>{AI}</strong>Oi, Juliana! Conseguiu olhar a proposta? Se ficou alguma dúvida sobre o pacote, me diga e eu explico.</p>
      <p className="b in d-in" data-tm="16:24" style={d(3.2)}><strong>Juliana Prado</strong>Vi sim. Dá para parcelar em mais vezes?</p>
      <p className="b out ai d-in" data-tm="16:24" style={d(4.6)}><strong>{AI}</strong>Dá, sim. Vou chamar a Camila, nossa especialista, para fechar as condições com você.</p>
      <div className="ap-note is-hand d-in" style={d(6.2)}><Phone size={12} /> Conversa passada para Camila com todo o contexto</div>
    </>
  )} />
);

export const Step247: React.FC = () => (
  <AppShell active="dash" area="COMERCIAL" title="Dashboard Comercial">
    <div className="ap-247">
      <div className="ap-card">
        <h5>Atendimentos por hora, ontem</h5>
        <div className="hours">
          {Array.from({ length: 24 }, (_, h) => {
            const team = h >= 8 && h < 20;
            const v = [3, 1, 2, 1, 1, 2, 4, 8, 18, 26, 30, 24, 16, 22, 28, 26, 20, 17, 12, 9, 7, 6, 5, 4][h];
            return <i key={h}><u className={`d-rise ${team ? 'team' : 'ai'}`} style={{ height: `${v * 3}%`, ...d(0.1 + h * 0.05) }} /><small>{h % 3 === 0 ? `${h}h` : ''}</small></i>;
          })}
        </div>
        <div className="legend"><span><u className="team" /> Equipe e {AI_PERSONA}</span><span><u className="ai" /> Só o {AI_PERSONA}</span></div>
      </div>
      <div className="side">
        <div className="ap-card d-in" style={d(0.6)}><span>Atendidos fora do expediente</span><strong>38</strong><small>entre 20h e 8h</small></div>
        <div className="ap-card d-in" style={d(0.9)}><span>Primeira resposta</span><strong>4 s</strong><small>com o {AI_PERSONA}</small></div>
        <div className="ap-card d-in" style={d(1.2)}><span>Visitas marcadas de madrugada</span><strong>5</strong><small>enquanto a equipe dormia</small></div>
      </div>
    </div>
  </AppShell>
);


