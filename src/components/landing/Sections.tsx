import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Check, CheckCheck, FileText, Mic, MoreVertical, Paperclip, ShieldCheck, Smile, Video, Globe, Link2, Megaphone, MessageSquare, Phone, Sparkles, Users, CalendarDays, Moon, MousePointerClick } from 'lucide-react';
import { AI_NAME, AI_PERSONA } from './demos';
import { MiniChart, type ChartData } from './LiveChat';
import { scrollLock, useIdleHint, usePrefersReducedMotion } from './hooks';

const INTEGRATIONS: [React.ElementType, string][] = [
  [MessageSquare, 'WhatsApp'], [Megaphone, 'Anúncios e origem'], [Globe, 'Formulários públicos'], [Link2, 'Links rastreáveis'],
  [CalendarDays, 'Agenda da equipe'], [FileText, 'Contratos'], [Users, 'Equipe e unidades'], [Bell, 'Avisos no celular'],
];

export const Marquee: React.FC = () => (
  <div className="lp-marquee" aria-label="O que o F5 System conecta">
    <div className="lp-marquee-track">
      {[0, 1].map(copy => (
        <ul key={copy} aria-hidden={copy === 1}>
          {INTEGRATIONS.map(([Icon, label]) => <li key={label}><Icon size={18} /> {label}</li>)}
        </ul>
      ))}
    </div>
  </div>
);

const MONTH_CHART: ChartData = { title: 'Vendas fechadas no mês', total: 'R$ 104.800', bars: [['Este mês', 5, '5 contratos'], ['Mês anterior', 2, '2 contratos']] };

const GARGALO_CHART: ChartData = { title: 'Do orçamento ao contrato', bars: [['Orçamentos', 31, '31'], ['Em negociação', 19, '19'], ['Fechados', 12, '12']] };

const QUESTIONS: { q: string; a: React.ReactNode; action?: string; meta: string; chart?: ChartData }[] = [
  { q: 'Fiore, onde está o gargalo da minha operação?', a: <>O seu gargalo está entre o <b>orçamento e o fechamento</b>: 31 orçamentos enviados, só 12 viraram contrato (39%). Os orçamentos ficam em média <b>4 dias</b> sem resposta.</>, action: 'Concentrar a equipe nas 19 propostas abertas, começando pelas de maior valor.', meta: 'Mês atual, jornada comercial', chart: GARGALO_CHART },
  { q: 'Vale investir mais em anúncio agora?', a: <>Hoje, <b>não</b>. Chegaram 107 contatos novos no mês, mas 13 conversas estão sem resposta. A demanda não é o problema: o aproveitamento é.</>, action: 'Zerar as conversas sem resposta antes de aumentar o investimento.', meta: 'Mês atual, origem e atendimento' },
  { q: 'Quem da equipe precisa de ajuda?', a: <>O <b>Carlos</b> está com a meta de comparecimento em 40%, contra 50% prevista, e o tempo de resposta dele dobrou na última semana.</>, action: 'Revisar com ele as últimas visitas marcadas e acompanhar os próximos agendamentos.', meta: 'Semana atual, equipe' },
  { q: 'Como foi a noite?', a: <>Chegaram <b>6 clientes novos</b>. O {AI_PERSONA} respondeu todos e marcou <b>2 visitas</b> para hoje.</>, meta: 'Ontem 20h a hoje 8h, atendimento' },
  { q: 'Quantos contratos fechamos no mês?', a: <>No mês, <b>5 contratos aprovados</b>, somando <b>R$ 104.800</b>. O mês anterior fechou 2.</>, meta: 'Mês atual, contratos', chart: MONTH_CHART },
  { q: 'Que horas a Ana entrou e saiu?', a: <>A Ana entrou às <b>08:02</b> e saiu às <b>18:11</b>.</>, meta: 'Hoje, registro de acesso' },
];

const Ticks: React.FC<{ time: string; read?: boolean }> = ({ time, read }) => <small className="wa-time">{time}{read && <CheckCheck size={14} />}</small>;

const WhatsChat: React.FC<{ count: number; times: string[] }> = ({ count, times }) => {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight, behavior: 'smooth' }); }, [count]);
  useEffect(() => {
    const node = body.current; if (!node) return;
    const t = window.setTimeout(() => node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' }), 1500);
    return () => window.clearTimeout(t);
  }, [count]);
  return (
    <div className="wa">
      <header>
        <ArrowLeft size={18} />
        <span className="wa-ava"><Sparkles size={16} /></span>
        <div><b>Fiore, assessor empresarial</b><small>24 horas online</small></div>
        <Video size={18} /><Phone size={17} /><MoreVertical size={18} />
      </header>
      <div className="wa-body" ref={body} aria-live="polite">
        <span className="wa-day">HOJE</span>
        <div className="wa-lock"><ShieldCheck size={11} /> Conversa com o Fiore, dentro do seu WhatsApp.</div>
        {QUESTIONS.slice(0, count).map((item, i) => (
          <React.Fragment key={item.q}>
            <div className="wa-msg out d-in">{item.q}<Ticks time={times[i]} read /></div>
            <div className="wa-msg in wa-typing"><i /><i /><i /></div>
            <div className="wa-msg in wa-answer">
              {item.chart && <MiniChart data={item.chart} />}
              {item.a}
              {item.action && <span className="lp-action"><Sparkles size={13} /> <span><b>Ação recomendada:</b> {item.action}</span></span>}
              <Ticks time={times[i]} />
            </div>
          </React.Fragment>
        ))}
      </div>
      <footer><Smile size={20} /><span>Mensagem</span><Paperclip size={18} /><i><Mic size={18} /></i></footer>
    </div>
  );
};

const TIMES = ['07:30', '07:31', '07:33', '07:34', '07:36', '07:38'];

// Conversa de WhatsApp que avança com a rolagem; no celular aparece inteira, sem palco fixo
export const FioreSection: React.FC = () => {
  const reduced = usePrefersReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(1);
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const on = () => setMobile(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    if (mobile || reduced) return;
    let frame = 0;
    const onScroll = () => {
      if (scrollLock.on) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const node = track.current; if (!node) return;
        const rect = node.getBoundingClientRect();
        const p = Math.min(0.999, Math.max(0, -rect.top / (rect.height - window.innerHeight)));
        setCount(Math.floor(p * QUESTIONS.length) + 1);
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [mobile, reduced]);

  const idle = useIdleHint(track);
  const goTo = (i: number) => {
    const node = track.current; if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((i + 0.5) / QUESTIONS.length) * (node.offsetHeight - window.innerHeight), behavior: 'smooth' });
  };
  const copy = (
    <div className="fs-copy">
      <span className="lp-eyebrow">Role para conversar</span>
      <h3>Pergunte como a um analista. Receba a análise e o próximo passo.</h3>
      <ul className="lp-list">
        <li><Check size={16} /> Aponta os gargalos e diz onde vale gastar energia.</li>
        <li><Check size={16} /> Responde o que aconteceu na operação, com gráficos.</li>
        <li><Check size={16} /> Avisos de novo orçamento ou agendamento, ligados ou desligados por você.</li>
        <li><Check size={16} /> Indica se foi feito por uma pessoa ou pelo {AI_PERSONA}.</li>
        <li><Check size={16} /> Recebe suas correções por mensagem para treinar o {AI_PERSONA}.</li>
      </ul>
      <p className="lp-note">Exemplos com dados fictícios.</p>
    </div>
  );

  if (mobile || reduced) return <div className="fs-flat">{copy}<WhatsChat count={QUESTIONS.length} times={TIMES} /></div>;
  return (
    <div className="fs-track" ref={track} style={{ height: `${QUESTIONS.length * 70 + 30}vh` }}>
      <div className="fs-stage">
        {copy}
        <WhatsChat count={count} times={TIMES} />
        <nav className="fs-steps" aria-label="Perguntas">
          {QUESTIONS.map((q, i) => <button key={q.q} type="button" className={i === count - 1 ? 'is-on' : i < count ? 'is-done' : ''} onClick={() => goTo(i)} aria-label={`Pergunta ${i + 1}: ${q.q}`} aria-current={i === count - 1}>{i + 1}</button>)}
        </nav>
        {idle && <span className="lp-hint"><MousePointerClick size={14} /> Toque nos botões para interagir</span>}
      </div>
    </div>
  );
};

const NOTES: [React.ElementType, string, string, string][] = [
  [Moon, 'Novo contato, 23:47', `${AI_NAME} respondeu e marcou visita para amanhã`, 'agora'],
  [Phone, 'Ana assumiu a conversa', 'Diego Matos pediu a proposta final', '2 min'],
  [Check, 'Venda fechada', 'Contrato de R$ 21.000 aprovado', '8 min'],
  [Bell, 'Cliente esperando', 'Paula Gomes aguarda há 12 minutos', '12 min'],
];

export const PhoneDemo: React.FC = () => (
  <div className="lp-phone-demo" aria-hidden="true">
    <div className="ph-frame">
      <span className="ph-notch" />
      <div className="ph-time"><b>9:41</b><small>Sábado, 20 de dezembro</small></div>
      {NOTES.map(([Icon, title, text, when], i) => (
        <div key={title} className="ph-note d-in" style={{ ['--d' as string]: `${0.4 + i * 0.9}s` }}>
          <span><Icon size={16} /></span>
          <div><b>{title}</b><p>{text}</p></div>
          <small>{when}</small>
        </div>
      ))}
    </div>
  </div>
);
