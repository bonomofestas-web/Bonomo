import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, Bot, Calendar, Check, ChevronLeft, ChevronRight, CircleDollarSign, FolderKanban, Headset, Home, Kanban, Lock, MessageCircle,
  Plus, Rocket, Sparkles, Users, UserPlus, X, ContactRound, QrCode,
} from 'lucide-react';
import { DEMO_PLAN, funnelStages, type OnboardingResult } from './onboardingData';
import './onboarding.css';

type View = 'home' | 'funnel' | 'agenda' | 'messages' | 'contacts' | 'team';
type Locked = 'agentes' | 'financeiro' | 'projetos';
interface DemoLead { id: string; name: string; phone: string; note: string; stage: string }
interface DemoAppt { id: string; leadName: string; kind: string; day: string; time: string }
type Modal = null | { t: 'lead' } | { t: 'appt' } | { t: 'upgrade'; reason: string } | { t: 'support' };

/** Aviso passageiro com estado próprio: não re-renderiza a tela (e os modais abertos) quando some. */
const ToastHost: React.FC<{ bind: React.MutableRefObject<(m: string) => void> }> = ({ bind }) => {
  const [msg, setMsg] = useState('');
  useEffect(() => { let t = 0; bind.current = (m: string) => { setMsg(m); window.clearTimeout(t); t = window.setTimeout(() => setMsg(''), 2600); }; return () => window.clearTimeout(t); }, [bind]);
  return msg ? <div className="ob-toast">{msg}</div> : null;
};

const uid = () => Math.random().toString(36).slice(2, 9);
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('');

export const DemoWorkspace: React.FC<{ result: OnboardingResult; onRestart: () => void }> = ({ result, onRestart }) => {
  const events = result.segment === 'eventos';
  const stages = useMemo(() => funnelStages(result.funnelStyle, result.segment), [result.funnelStyle, result.segment]);
  const first = result.name.split(/\s+/)[0];
  const [view, setView] = useState<View>('home');
  const [leads, setLeads] = useState<DemoLead[]>([]);
  const [appts, setAppts] = useState<DemoAppt[]>([]);
  const [moved, setMoved] = useState(false);
  const [wa, setWa] = useState<'off' | 'qr' | 'on'>('off');
  const [modal, setModal] = useState<Modal>(null);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [tour, setTour] = useState(0);
  const toastFn = useRef<(m: string) => void>(() => undefined);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const say = (m: string) => toastFn.current(m);
  const agendaLabel = events ? 'Visitas e degustações' : 'Reuniões';

  const NAV: Array<{ id: View; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Início', icon: <Home size={17} /> },
    { id: 'funnel', label: 'Funil comercial', icon: <Kanban size={17} /> },
    { id: 'agenda', label: agendaLabel, icon: <Calendar size={17} /> },
    { id: 'messages', label: 'Mensagens', icon: <MessageCircle size={17} /> },
    { id: 'contacts', label: 'Contatos', icon: <ContactRound size={17} /> },
    { id: 'team', label: 'Equipe', icon: <Users size={17} /> },
  ];
  const LOCKED: Array<{ id: Locked; label: string; icon: React.ReactNode; reason: string }> = [
    { id: 'agentes', label: 'Agentes de IA', icon: <Bot size={17} />, reason: 'Os agentes de IA que atendem e agendam por você não estão no plano Essencial.' },
    { id: 'financeiro', label: 'Financeiro', icon: <CircleDollarSign size={17} />, reason: 'O módulo Financeiro não está no plano Essencial.' },
    { id: 'projetos', label: 'Projetos', icon: <FolderKanban size={17} />, reason: 'O gerenciador de Projetos não está no plano Essencial.' },
  ];

  const TOUR: Array<{ view: View; title: string; text: string }> = [
    { view: 'home', title: 'Início: o seu dia em uma tela', text: 'Aqui você vê os números e o passo a passo para começar. Ele se completa conforme você usa o sistema.' },
    { view: 'funnel', title: 'Funil comercial', text: 'Cada oportunidade em uma etapa. Arraste os cartões de uma etapa para outra conforme a venda avança.' },
    { view: 'agenda', title: agendaLabel, text: events ? 'Registre as visitas e as degustações da casa. O sistema mostra o que está marcado e para quando.' : 'Registre as reuniões com os clientes. Tudo fica ligado ao lead.' },
    { view: 'messages', title: 'Mensagens', text: 'Conecte o WhatsApp da empresa e atenda os clientes sem sair do sistema.' },
    { view: 'team', title: 'Equipe', text: 'Veja quem tem acesso. O seu plano inclui 1 usuário; para convidar mais pessoas, faça o upgrade.' },
  ];

  const TIPS: Record<View, { title: string; items: string[] }> = {
    home: { title: 'Seu ponto de partida', items: ['Siga o passo a passo abaixo na ordem que quiser.', 'Os números ao lado se atualizam sozinhos.'] },
    funnel: { title: 'Como funciona o funil', items: ['Cada coluna é uma etapa da venda.', 'Arraste o cartão ou use as setas para avançar o lead.', 'Em Ganho ou Perdido, a negociação termina.'] },
    agenda: { title: events ? 'Visitas e degustações' : 'Reuniões', items: events
      ? ['Registre aqui as visitas e as degustações dos clientes.', 'Escolha o lead, o tipo, o dia e o horário.', 'O lead avança sozinho para a etapa de agendado.']
      : ['Registre aqui as reuniões e apresentações.', 'Escolha o lead, o dia e o horário.', 'O lead avança sozinho para a etapa de agendado.'] },
    messages: { title: 'WhatsApp da empresa', items: ['Conecte um número lendo o QR Code, como no WhatsApp Web.', 'As conversas viram leads no funil automaticamente.'] },
    contacts: { title: 'Contatos', items: ['Cada pessoa tem uma ficha única, com todo o histórico.', 'Os contatos nascem dos leads que você cadastra.'] },
    team: { title: 'Equipe e acessos', items: ['Aqui ficam as pessoas que usam o sistema.', 'O seu plano tem limite de usuários.'] },
  };

  const addLead = (name: string, phone: string, note: string) => {
    setLeads(l => [...l, { id: uid(), name, phone, note, stage: stages[0].id }]);
    setModal(null); say('Lead cadastrado no funil.');
  };
  const moveLead = (id: string, stage: string) => {
    setLeads(l => l.map(x => (x.id === id && x.stage !== stage ? (setMoved(true), { ...x, stage }) : x)));
  };
  const stepLead = (l: DemoLead, dir: -1 | 1) => {
    const i = stages.findIndex(s => s.id === l.stage);
    const to = stages[i + dir];
    if (to) moveLead(l.id, to.id);
  };
  const addAppt = (a: Omit<DemoAppt, 'id'>) => {
    setAppts(x => [...x, { ...a, id: uid() }]);
    const target = stages.find(s => s.id === 'agendado');
    if (target) setLeads(l => l.map(x => (x.name === a.leadName ? { ...x, stage: target.id } : x)));
    setModal(null); say(events ? `${a.kind} marcada.` : 'Reunião marcada.');
  };

  const tourOn = tour >= 0 && tour < TOUR.length;
  const goTour = (n: number) => { if (n >= TOUR.length) { setTour(-1); setView('home'); say('Pronto! Agora é com você.'); return; } setTour(n); setView(TOUR[n].view); };
  const openView = (v: View) => { setView(v); };

  const checklist = [
    { id: 'lead', label: 'Cadastrar o primeiro lead', done: leads.length > 0, go: () => setModal({ t: 'lead' }), cta: 'Novo lead' },
    { id: 'move', label: 'Mover um lead no funil', done: moved, go: () => setView('funnel'), cta: 'Abrir funil' },
    { id: 'appt', label: events ? 'Marcar uma visita ou degustação' : 'Marcar uma reunião', done: appts.length > 0, go: () => setView('agenda'), cta: 'Abrir agenda' },
    { id: 'wa', label: 'Conectar o WhatsApp da empresa', done: wa === 'on', go: () => setView('messages'), cta: 'Conectar' },
    { id: 'team', label: 'Convidar a equipe', done: false, go: () => setModal({ t: 'upgrade', reason: 'O plano Essencial inclui 1 usuário. Para convidar a sua equipe, faça o upgrade.' }), cta: 'Ver plano', plan: true },
  ];
  const doneCount = checklist.filter(c => c.done).length;

  const Tip = ({ v }: { v: View }) => (seen.has(v) ? null : (
    <div className="ob-tip">
      <Sparkles size={20} color="#10a8dc" style={{ flex: 'none', marginTop: 2 }} />
      <div style={{ flex: 1 }}>
        <h4>{TIPS[v].title}</h4>
        <ul>{TIPS[v].items.map(t => <li key={t}>{t}</li>)}</ul>
      </div>
      <button type="button" className="ob-btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSeen(s => new Set(s).add(v))}>Entendi</button>
    </div>
  ));

  const UpgradeNotice: React.FC<{ title: string; text: string }> = ({ title, text }) => (
    <div className="ob-up"><Lock size={20} color="#f59e0b" /><div><b>{title}</b><span>{text}</span></div>
      <button type="button" className="ob-btn sm" onClick={() => setModal({ t: 'support' })}>Fale com a nossa equipe</button></div>
  );

  const Empty: React.FC<{ icon: React.ReactNode; title: string; text: string; cta: string; onCta: () => void }> = ({ icon, title, text, cta, onCta }) => (
    <div className="ob-empty"><div className="ic">{icon}</div><h3>{title}</h3><p>{text}</p><button type="button" className="ob-btn" onClick={onCta}>{cta}</button></div>
  );

  const days = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i);
    return { key: d.toISOString().slice(0, 10), label: i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '') };
  }), []);

  /* ── Modais ── */
  const LeadModal = () => {
    const [n, setN] = useState(''); const [ph, setPh] = useState(''); const [no, setNo] = useState('');
    return (
      <div className="ob-modal">
        <h3>Novo lead</h3><p>Cadastre quem entrou em contato. Ele entra na primeira etapa do funil.</p>
        <label className="ob-field"><span>Nome</span><input autoFocus value={n} onChange={e => setN(e.target.value)} placeholder="Ex.: Mariana Souza" /></label>
        <label className="ob-field"><span>Telefone</span><input value={ph} onChange={e => setPh(e.target.value)} placeholder="(11) 90000-0000" /></label>
        <label className="ob-field"><span>{events ? 'Tipo de festa' : 'O que ele procura'}</span><input value={no} onChange={e => setNo(e.target.value)} placeholder={events ? 'Ex.: Aniversário de 15 anos' : 'Ex.: Orçamento de 10 janelas'} /></label>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="ob-btn ghost sm" onClick={() => setModal(null)}>Cancelar</button>
          <button type="button" className="ob-btn sm" disabled={n.trim().length < 2} onClick={() => addLead(n.trim(), ph.trim(), no.trim())}>Cadastrar</button>
        </div>
      </div>
    );
  };
  const ApptModal = () => {
    const kinds = events ? ['Visita', 'Degustação'] : ['Reunião', 'Apresentação'];
    const [lead, setLead] = useState(leads[0]?.name || ''); const [kind, setKind] = useState(kinds[0]); const [day, setDay] = useState(days[1].key); const [time, setTime] = useState('10:00');
    return (
      <div className="ob-modal" style={{ maxWidth: 520 }}>
        <h3>{events ? 'Novo agendamento' : 'Nova reunião'}</h3><p>Escolha quem, quando e o tipo. O lead avança sozinho no funil.</p>
        <div className="ob-field"><span>Lead</span>
          <div className="ob-chips">{leads.map(l => <button key={l.id} type="button" className={`ob-chip ${lead === l.name ? 'on' : ''}`} onClick={() => setLead(l.name)}>{l.name}</button>)}</div></div>
        <div className="ob-field"><span>Tipo</span><div className="ob-chips">{kinds.map(k => <button key={k} type="button" className={`ob-chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{k}</button>)}</div></div>
        <div className="ob-field"><span>Dia</span><div className="ob-chips">{days.map(d => <button key={d.key} type="button" className={`ob-chip ${day === d.key ? 'on' : ''}`} onClick={() => setDay(d.key)}>{d.label}</button>)}</div></div>
        <div className="ob-field"><span>Horário</span><div className="ob-chips">{['09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00'].map(t => <button key={t} type="button" className={`ob-chip ${time === t ? 'on' : ''}`} onClick={() => setTime(t)}>{t}</button>)}</div></div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
          <button type="button" className="ob-btn ghost sm" onClick={() => setModal(null)}>Cancelar</button>
          <button type="button" className="ob-btn sm" disabled={!lead} onClick={() => addAppt({ leadName: lead, kind, day: days.find(d => d.key === day)?.label || day, time })}>Marcar</button>
        </div>
      </div>
    );
  };
  const SupportModal = () => {
    const [msg, setMsg] = useState('');
    return (
      <div className="ob-modal">
        <h3>Fale com a nossa equipe</h3><p>Conte o que você precisa. Nossa equipe responde pelo suporte do próprio sistema.</p>
        <label className="ob-field"><span>Mensagem</span><textarea rows={4} autoFocus value={msg} onChange={e => setMsg(e.target.value)} placeholder="Ex.: Quero mais usuários e o módulo Financeiro." /></label>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="ob-btn ghost sm" onClick={() => setModal(null)}>Fechar</button>
          <button type="button" className="ob-btn sm" disabled={msg.trim().length < 3} onClick={() => { setModal(null); say('Mensagem enviada ao suporte (demonstração).'); }}>Enviar</button>
        </div>
      </div>
    );
  };

  return (
    <div className="ob">
      <div className="ob-glow" />
      <div className="ob-demo-tag">DEMONSTRAÇÃO: nada é salvo <button type="button" onClick={onRestart}>Recomeçar</button></div>
      <div className="ob-app">
        <aside className="ob-side">
          <div className="ob-brand"><img src="/f5_logo.png" alt="F5 System" /></div>
          <div className="ob-unit">
            <div className="ob-ico">{result.photoUrl ? <img src={result.photoUrl} alt="" /> : initials(result.company) || 'F5'}</div>
            <div><b>{result.company}</b><small>{result.serviceType || (events ? 'Festas e eventos' : 'Serviços')}</small></div>
          </div>
          {NAV.map(n => (
            <button key={n.id} type="button" className={`ob-navbtn ${view === n.id ? 'on' : ''} ${tourOn && TOUR[tour].view === n.id ? 'pulse' : ''}`} onClick={() => openView(n.id)}>{n.icon}<span>{n.label}</span></button>
          ))}
          {LOCKED.map(n => (
            <button key={n.id} type="button" className="ob-navbtn lock" onClick={() => setModal({ t: 'upgrade', reason: n.reason })}>{n.icon}<span>{n.label}</span><Lock size={13} className="lk" /></button>
          ))}
          <div className="ob-plan">
            <b>Plano {DEMO_PLAN.name}</b>
            1 usuário, 1 unidade, 1 funil, 1 WhatsApp
            <button type="button" className="ob-btn sm" style={{ width: '100%', marginTop: 10 }} onClick={() => setModal({ t: 'support' })}><Headset size={14} /> Fale com a equipe</button>
          </div>
        </aside>

        <main className="ob-main">
          {view === 'home' && (<>
            <div className="ob-page-h">
              <div><h1>Olá, {first}</h1><p>{result.company} está pronta para usar. {doneCount} de {checklist.length} passos concluídos.</p></div>
              <button type="button" className="ob-btn sm" onClick={() => setModal({ t: 'lead' })}><Plus size={15} /> Novo lead</button>
            </div>
            <Tip v="home" />
            <div className="ob-grid ob-kpis">
              {[['Leads', leads.length], ['Em negociação', leads.filter(l => !['ganho', 'perdido'].includes(l.stage)).length], [events ? 'Agendamentos' : 'Reuniões', appts.length], ['Ganhos', leads.filter(l => l.stage === 'ganho').length]].map(([k, v]) => (
                <div key={String(k)} className="ob-card ob-kpi"><small>{k}</small><b>{v}</b></div>
              ))}
            </div>
            <div className="ob-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fff', fontWeight: 800, marginBottom: 6 }}><Rocket size={17} color="#10a8dc" /> Seu passo a passo</div>
              {checklist.map(c => (
                <div key={c.id} className={`ob-check ${c.done ? 'done' : ''}`}>
                  <span className="box">{c.done && <Check size={13} />}</span><span>{c.label}</span>
                  {c.plan && !c.done && <span className="ob-pill warn">Upgrade</span>}
                  {!c.done && <button type="button" className="ob-btn ghost sm" onClick={c.go}>{c.cta} <ArrowRight size={13} /></button>}
                </div>
              ))}
            </div>
          </>)}

          {view === 'funnel' && (<>
            <div className="ob-page-h"><div><h1>Funil comercial</h1><p>{stages.length} etapas. Arraste os cartões entre as colunas.</p></div>
              <button type="button" className="ob-btn sm" onClick={() => setModal({ t: 'lead' })}><Plus size={15} /> Novo lead</button></div>
            <Tip v="funnel" />
            <div className="ob-board">
              {stages.map(s => {
                const items = leads.filter(l => l.stage === s.id);
                return (
                  <div key={s.id} className={`ob-col ${over === s.id ? 'over' : ''}`}
                    onDragOver={e => { e.preventDefault(); setOver(s.id); }} onDragLeave={() => setOver(null)}
                    onDrop={() => { if (dragId) moveLead(dragId, s.id); setDragId(null); setOver(null); }}>
                    <div className="ob-col-h"><i style={{ background: s.color }} />{s.name}<em>{items.length}</em></div>
                    {items.map(l => {
                      const i = stages.findIndex(x => x.id === l.stage);
                      return (
                        <div key={l.id} className="ob-lead" draggable onDragStart={() => setDragId(l.id)} onDragEnd={() => { setDragId(null); setOver(null); }}>
                          <b>{l.name}</b><small>{l.note || l.phone || 'Sem detalhes'}</small>
                          <div className="mv">
                            <button type="button" aria-label="Etapa anterior" disabled={i === 0} onClick={() => stepLead(l, -1)}><ChevronLeft size={14} /></button>
                            <button type="button" aria-label="Próxima etapa" disabled={i === stages.length - 1} onClick={() => stepLead(l, 1)}><ChevronRight size={14} /></button>
                          </div>
                        </div>
                      );
                    })}
                    {s.id === stages[0].id && items.length === 0 && <button type="button" className="ob-btn ghost sm" style={{ width: '100%' }} onClick={() => setModal({ t: 'lead' })}><Plus size={14} /> Cadastrar lead</button>}
                  </div>
                );
              })}
            </div>
          </>)}

          {view === 'agenda' && (<>
            <div className="ob-page-h"><div><h1>{agendaLabel}</h1><p>Compromissos marcados com os seus leads.</p></div>
              {leads.length > 0 && <button type="button" className="ob-btn sm" onClick={() => setModal({ t: 'appt' })}><Plus size={15} /> {events ? 'Novo agendamento' : 'Nova reunião'}</button>}</div>
            <Tip v="agenda" />
            <div className="ob-card">
              {appts.length === 0 ? (
                leads.length === 0
                  ? <Empty icon={<Calendar size={26} />} title="Nada marcado ainda" text="Primeiro cadastre um lead. Depois é só escolher o dia e o horário aqui." cta="Cadastrar um lead" onCta={() => setModal({ t: 'lead' })} />
                  : <Empty icon={<Calendar size={26} />} title="Nada marcado ainda" text={events ? 'Marque a primeira visita ou degustação de um dos seus leads.' : 'Marque a primeira reunião com um dos seus leads.'} cta={events ? 'Novo agendamento' : 'Nova reunião'} onCta={() => setModal({ t: 'appt' })} />
              ) : appts.map(a => (
                <div key={a.id} className="ob-row"><div className="ob-ico"><Calendar size={16} /></div><div style={{ flex: 1 }}><b>{a.leadName}</b><small>{a.kind} · {a.day} às {a.time}</small></div><span className="ob-pill">Agendado</span></div>
              ))}
            </div>
          </>)}

          {view === 'messages' && (<>
            <div className="ob-page-h"><div><h1>Mensagens</h1><p>O WhatsApp da empresa dentro do sistema.</p></div></div>
            <Tip v="messages" />
            <div className="ob-card">
              {wa === 'off' && <Empty icon={<MessageCircle size={26} />} title="Nenhum número conectado" text="Conecte o WhatsApp da empresa para receber e responder as conversas aqui." cta="Conectar WhatsApp" onCta={() => setWa('qr')} />}
              {wa === 'qr' && (
                <div className="ob-empty">
                  <div className="ic"><QrCode size={26} /></div><h3>Leia o QR Code</h3>
                  <p>No celular, abra o WhatsApp, vá em Aparelhos conectados e aponte a câmera. (Demonstração: nenhum número real é conectado.)</p>
                  <svg width="148" height="148" viewBox="0 0 21 21" style={{ background: '#fff', padding: 8, borderRadius: 12, margin: '0 auto 16px', display: 'block' }}>
                    {Array.from({ length: 441 }, (_, i) => ((i * 7 + Math.floor(i / 21) * 13) % 5 < 2 ? <rect key={i} x={i % 21} y={Math.floor(i / 21)} width="1" height="1" fill="#0b111a" /> : null))}
                  </svg>
                  <button type="button" className="ob-btn" onClick={() => { setWa('on'); say('WhatsApp conectado (demonstração).'); }}>Já li o QR Code</button>
                </div>
              )}
              {wa === 'on' && <Empty icon={<Check size={26} />} title="WhatsApp conectado" text="Quando um cliente escrever, a conversa aparece aqui e o lead entra no funil sozinho." cta="Ver o funil" onCta={() => setView('funnel')} />}
            </div>
            <UpgradeNotice title="Seu plano inclui 1 número de WhatsApp" text="Para conectar mais números, faça o upgrade." />
          </>)}

          {view === 'contacts' && (<>
            <div className="ob-page-h"><div><h1>Contatos</h1><p>Sua carteira de clientes em um só lugar.</p></div></div>
            <Tip v="contacts" />
            <div className="ob-card">
              {leads.length === 0
                ? <Empty icon={<Users size={26} />} title="Nenhum contato ainda" text="Os contatos nascem dos leads que você cadastra." cta="Cadastrar um lead" onCta={() => setModal({ t: 'lead' })} />
                : leads.map(l => <div key={l.id} className="ob-row"><div className="ob-ico">{initials(l.name)}</div><div style={{ flex: 1 }}><b>{l.name}</b><small>{l.phone || 'Sem telefone'}</small></div><span className="ob-pill">{stages.find(s => s.id === l.stage)?.name}</span></div>)}
            </div>
          </>)}

          {view === 'team' && (<>
            <div className="ob-page-h"><div><h1>Equipe</h1><p>Pessoas com acesso ao sistema.</p></div>
              <button type="button" className="ob-btn sm" onClick={() => setModal({ t: 'upgrade', reason: 'O plano Essencial inclui 1 usuário. Para convidar a sua equipe, faça o upgrade.' })}><UserPlus size={15} /> Convidar colaborador</button></div>
            <Tip v="team" />
            <div className="ob-card">
              <div className="ob-row"><div className="ob-ico">{result.photoUrl ? <img src={result.photoUrl} alt="" /> : initials(result.name)}</div>
                <div style={{ flex: 1 }}><b>{result.name}</b><small>Proprietário</small></div><span className="ob-pill">1 de {DEMO_PLAN.limits.users} usuário</span></div>
            </div>
            <UpgradeNotice title="Você usou todos os usuários do plano" text="Para adicionar colaboradores, faça o upgrade e fale com a nossa equipe." />
          </>)}
        </main>
      </div>

      {tourOn && (
        <div className="ob-tour">
          <div className="ob-dots">{TOUR.map((_, i) => <i key={i} className={i <= tour ? 'on' : ''} />)}</div>
          <h4>{TOUR[tour].title}</h4><p>{TOUR[tour].text}</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
            <button type="button" className="ob-btn ghost sm" onClick={() => setTour(-1)}>Pular tour</button>
            <button type="button" className="ob-btn sm" onClick={() => goTour(tour + 1)}>{tour === TOUR.length - 1 ? 'Concluir' : 'Próximo'} <ArrowRight size={13} /></button>
          </div>
        </div>
      )}

      {modal && (
        <div className="ob-modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) setModal(null); }}>
          {modal.t === 'lead' && <LeadModal />}
          {modal.t === 'appt' && <ApptModal />}
          {modal.t === 'support' && <SupportModal />}
          {modal.t === 'upgrade' && (
            <div className="ob-modal">
              <div className="ob-ico" style={{ marginBottom: 14, background: 'rgba(245,158,11,.18)', color: '#f59e0b' }}><Lock size={18} /></div>
              <h3>Faça o upgrade</h3><p>{modal.reason}</p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="ob-btn ghost sm" onClick={() => setModal(null)}><X size={14} /> Agora não</button>
                <button type="button" className="ob-btn sm" onClick={() => setModal({ t: 'support' })}><Headset size={14} /> Fale com a nossa equipe</button>
              </div>
            </div>
          )}
        </div>
      )}
      <ToastHost bind={toastFn} />
    </div>
  );
};

export default DemoWorkspace;
