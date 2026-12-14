import React, { useEffect, useState } from 'react';
import {
  ArrowRight, BarChart3, Bot, CalendarDays, Check, ChevronDown, Clock, Eye, Layers, LineChart, Menu, MessageSquare, Smartphone,
  PhoneCall, Repeat, ShieldCheck, Sparkles, Target, TrendingUp, Users, Workflow, X, ZoomIn,
} from 'lucide-react';
import { Simulators } from './Simulators';
import { LiveChat, MiniChart, Typing, type ChartData, type LiveMessage } from './LiveChat';
import './landing.css';

const NAV = [
  ['#solucao', 'Solução'], ['#sdrs', 'SDRs'], ['#fiore', 'Fiore'], ['#sistema', 'O sistema'], 
  ['#simuladores', 'Simuladores'], ['#fundador', 'Fundador'], ['#duvidas', 'Dúvidas'],
];

const PAINS = [
  { icon: Clock, title: 'Resposta que demora', text: 'O cliente chama à noite, no almoço ou no fim de semana e espera. Enquanto isso, ele fala com outra empresa.' },
  { icon: Eye, title: 'Gestão por impressão', text: 'A equipe diz que está sobrecarregada. Você não sabe quantas mensagens chegaram, quantas foram respondidas e em quanto tempo.' },
  { icon: Repeat, title: 'Treinamento que não fica', text: 'Você explica a abordagem, repete a explicação e o atendimento continua mudando de pessoa para pessoa.' },
  { icon: PhoneCall, title: 'Conversas espalhadas', text: 'Cada vendedor em um telefone. Quando alguém sai, o relacionamento e o histórico vão junto.' },
  { icon: BarChart3, title: 'Decisão sem número', text: 'Falta saber onde o processo perde eficiência antes de decidir contratar ou investir mais em anúncio.' },
  { icon: Users, title: 'Empresa que depende de você', text: 'Se você se afasta, o ritmo cai. O negócio cresce e a sua liberdade diminui.' },
];

const MOVES = [
  ['Absorver', 'Entendemos seu negócio, seus clientes, as objeções, o conhecimento e os dados que você já tem.'],
  ['Estruturar', 'Desenhamos a esteira de pré-vendas, vendas e pós-vendas do seu jeito de vender.'],
  ['Potencializar', 'Sua equipe e os agentes de inteligência artificial trabalhando juntos.'],
  ['Mensurar', 'Atividades, metas e conversões acompanhadas dia a dia.'],
  ['Evoluir', 'Os dados viram decisão, correção de processo e o próximo passo.'],
];

// Em tela pequena cada item usa a versão de celular (ou um recorte legível), nunca a tela de computador encolhida.
const SCREENS: { id: string; label: string; title: string; text: string; desktop: string[]; mobile: string[] }[] = [
  { id: 'indicadores', label: 'Indicadores', title: 'Os gráficos que mostram onde decidir', text: 'O mês contra o anterior, onde o cliente para na jornada e quem está entregando na equipe.', desktop: ['dash-kpis', 'dash-funil', 'dash-receita', 'dash-equipe'], mobile: ['recorte-dash-numeros', 'recorte-dash-funil', 'recorte-dash-receita'] },
  { id: 'inicio', label: 'Início', title: 'O dia da sua operação em uma tela', text: 'Tarefas, agenda e os números que pedem atenção, assim que você entra.', desktop: ['inicio'], mobile: ['m-inicio'] },
  { id: 'conversas', label: 'Atendimento', title: 'Os números da empresa em um só ambiente', text: 'Conversas, tempo de espera e responsável por cada cliente, com o histórico guardado na empresa.', desktop: ['conversas'], mobile: ['m-conversas'] },
  { id: 'funil', label: 'Jornada comercial', title: 'Cada oportunidade no seu lugar', text: 'Veja quem chegou, quem está esperando resposta, quanto está em negociação e o que já fechou.', desktop: ['funil'], mobile: ['m-funil'] },
  { id: 'contratos', label: 'Contratos', title: 'Do sim do cliente ao contrato assinado', text: 'Etapas do fechamento, dados do contratante, plano de pagamento e a conversa com o cliente na mesma tela.', desktop: ['contratos', 'contrato-pagamento'], mobile: ['recorte-ficha', 'recorte-pagamento'] },
  { id: 'agenda', label: 'Agenda', title: 'Compromissos da equipe em um calendário', text: 'Reuniões, visitas e tarefas do mês, por pessoa e por unidade.', desktop: ['agenda'], mobile: ['m-agenda'] },
  { id: 'contatos', label: 'Contatos', title: 'Sua carteira em um lugar só', text: 'Cada pessoa com uma ficha que reúne atendimentos, contratos e vínculos.', desktop: ['contatos'], mobile: ['m-contatos'] },
];

const PHONES = [
  ['m-inicio', 'Seu dia', 'Pendências, equipe e vendas ao abrir.'],
  ['m-mensagens', 'Mensagens', 'Quem está esperando resposta e há quanto tempo.'],
  ['m-conversas', 'Conversa', 'Responda o cliente de onde estiver.'],
  ['m-indicadores', 'Indicadores', 'Conversão, ticket médio e tempo de resposta.'],
];

// Um dia ilustrativo: só o que o SDR, o Fiore e a equipe fazem na proposta
const DAY = [
  ['23:47', 'SDR de atendimento', 'Um cliente chama e é respondido na mesma conversa.'],
  ['23:50', 'SDR de atendimento', 'A reunião fica marcada na agenda.'],
  ['07:30', 'Você e o Fiore', 'Uma pergunta no WhatsApp mostra o que aconteceu à noite.'],
  ['09:00', 'Sua equipe', 'Começa o dia com a agenda pronta e sabendo quem precisa dela.'],
  ['15:00', 'Você, de onde estiver', 'Pergunta quantos orçamentos e reuniões já saíram.'],
  ['18:30', 'SDR de atendimento', 'Retoma quem parou de responder, conforme as regras combinadas.'],
];

const SDR_DOES = [
  { icon: MessageSquare, title: 'Atende quem chega', text: 'Responde o cliente sem esperar alguém da equipe ficar livre.' },
  { icon: Target, title: 'Entende e qualifica', text: 'Pergunta o que o cliente precisa e tira dúvidas com as respostas da sua empresa.' },
  { icon: CalendarDays, title: 'Agenda', text: 'Oferece horários e deixa o compromisso marcado para quem vai fechar.' },
  { icon: Repeat, title: 'Não deixa esfriar', text: 'Retoma a conversa com quem parou de responder, conforme as regras definidas.' },
  { icon: Users, title: 'Passa o bastão', text: 'Entrega para uma pessoa o que precisa de decisão humana.' },
  { icon: Layers, title: 'Registra tudo', text: 'A conversa e cada passo ficam na ficha do cliente.' },
];

const SDR_TALK: LiveMessage[] = [
  { side: 'left', time: '23:47', text: 'Boa noite, ainda consigo um orçamento para este mês?' },
  { side: 'right', time: '23:47', text: 'Boa noite! Consegue, sim. Qual data você tem em mente?' },
  { side: 'left', time: '23:49', text: 'Dia 18, para umas 60 pessoas.' },
  { side: 'right', time: '23:49', text: 'O dia 18 está livre. Posso marcar uma conversa amanhã às 10h ou às 15h?' },
  { side: 'left', time: '23:50', text: 'Às 15h fica ótimo.' },
  { side: 'right', time: '23:50', text: 'Marcado! Amanhã às 15h falamos.' },
  { side: 'event', text: 'Reunião na agenda: amanhã, 15h' },
  { side: 'left', time: '16:12', text: 'Gostei muito da reunião. Vamos fechar!' },
  { side: 'right', time: '16:13', text: 'Que ótimo! Já vamos preparar o seu contrato.' },
  { side: 'event', text: 'Venda fechada', won: true },
];

const MONTH_CHART: ChartData = { title: 'Vendas fechadas no mês', total: 'R$ 104.800', bars: [['Este mês', 5, '5 contratos'], ['Mês anterior', 2, '2 contratos']] };
const FUNNEL_CHART: ChartData = { title: 'Jornada do cliente no mês', bars: [['Contato', 21, '21'], ['Qualificação', 18, '18'], ['Reunião', 14, '14'], ['Orçamento', 11, '11'], ['Negociação', 7, '7'], ['Fechado', 4, '4']] };

const FIORE_TALK: LiveMessage[] = [
  { side: 'right', time: '07:30', text: 'Bom dia, Fiore. Como foi a noite?' },
  { side: 'left', time: '07:30', text: 'Chegaram 6 clientes novos. O SDR respondeu todos e marcou 2 reuniões para hoje.' },
  { side: 'right', time: '07:31', text: 'E o mês, como está?' },
  { side: 'left', time: '07:31', text: 'Melhor que o anterior. Olha só.', chart: MONTH_CHART },
  { side: 'right', time: '07:32', text: 'Onde estamos perdendo cliente?' },
  { side: 'left', time: '07:32', text: 'Na negociação: só 57% fecham. Vale olhar essas conversas hoje.', chart: FUNNEL_CHART },
];

const src = (name: string) => `/landing/${name}.jpg`;

const METRICS = [
  'Mensagens enviadas e recebidas por pessoa', 'Tempo de primeira resposta e tempo médio', 'Quem está online, entradas e saídas',
  'Agendamentos, propostas e reuniões', 'Contratos e taxas de conversão', 'Metas individuais e da equipe',
];

const QUESTIONS = [
  { q: 'Quantos agendamentos fizemos hoje?', a: <>Hoje foram <b>4 agendamentos</b>: 3 feitos pelo agente virtual e 1 pela Ana.</>, meta: 'Hoje, unidade Centro, agenda' },
  { q: 'Quantos orçamentos saíram esta semana?', a: <>Nesta semana saíram <b>11 orçamentos</b>. Quatro ainda não tiveram resposta do cliente.</>, meta: 'Semana atual, unidade Centro, funil comercial' },
  { q: 'Quantos contratos fechamos no mês?', a: <>No mês, <b>5 contratos aprovados</b>, somando <b>R$ 104.800</b>.</>, meta: 'Mês atual, unidade Centro, contratos', chart: MONTH_CHART },
  { q: 'Onde estamos perdendo cliente?', a: <>Na negociação: só <b>57%</b> fecham. Vale olhar essas conversas.</>, meta: 'Mês atual, unidade Centro, jornada comercial', chart: FUNNEL_CHART },
  { q: 'Que horas a SDR 1 entrou e saiu?', a: <>A SDR 1 entrou às <b>08:02</b> e saiu às <b>18:11</b>.</>, meta: 'Hoje, registro de acesso' },
  { q: 'Quantas mensagens a SDR 2 enviou?', a: <>A SDR 2 enviou <b>64 mensagens</b> hoje e marcou <b>2 agendamentos</b>.</>, meta: 'Hoje, atendimento' },
];

const IMPLEMENTATION = [
  ['Você conta seu negócio', 'Explica por áudio, do seu jeito, ao seu ChatGPT e reúne tudo em um documento: produtos, objeções, regras e exemplos de atendimento.'],
  ['A F5 estrutura', 'Analisamos o material, fazemos as perguntas que faltam e desenhamos a esteira e a narrativa do agente.'],
  ['Treinamento do agente', 'Treinamento inicial do agente principal previsto para sete dias, conforme as condições do projeto.'],
  ['Sua equipe aprende', 'Implantação com vídeos e treinamento online, de acordo com o tamanho da equipe e o pacote.'],
  ['Entrega e evolução', 'Acompanhamento humano e correções contínuas, que você mesmo pede pelo WhatsApp.'],
];

const FAQ = [
  ['Qual será o meu retorno?', 'A F5 System busca melhorar o aproveitamento comercial e reduzir ineficiências. O resultado depende da sua demanda, da conversão, da capacidade de entrega e da execução, por isso não prometemos um número. Use os simuladores e, no diagnóstico, trabalhamos com os dados reais da sua operação.'],
  ['A inteligência artificial vai entender o meu negócio?', 'O agente é estruturado a partir do seu material, de perguntas complementares e de um treinamento inicial. Depois disso você continua corrigindo e ensinando pelo WhatsApp.'],
  ['Quanto controle eu ganho?', 'Indicadores consolidados de atividades, horários, mensagens, agendamentos, reuniões, propostas, contratos e conversões. O Fiore permite consultar e receber avisos conforme a configuração.'],
  ['Preciso mudar a empresa inteira?', 'Não de uma vez. A implantação é progressiva, com a operação em andamento.'],
  ['Preciso demitir minha equipe?', 'Não. A proposta combina agentes e pessoas. Recomendamos apoio humano, principalmente no começo e nas situações que a inteligência artificial não resolve.'],
  ['Funciona se eu vendo sozinho?', 'Sim, a estruturação comercial também vale para quem faz todas as etapas. O pacote é definido no diagnóstico.'],
  ['E se um vendedor sair?', 'O atendimento feito pelo número da empresa continua com a empresa, com o histórico guardado. Conversas em telefone pessoal não vinculado ficam fora do controle.'],
  ['A F5 cuida do meu marketing?', 'Não. O tráfego continua com a sua agência ou gestor. A F5 atua na operação comercial e no aproveitamento da demanda que chega.'],
  ['Existe pós-venda?', 'Sim, a esteira de pós-venda pode ser estruturada. Agentes dedicados a essa etapa estão disponíveis em determinados planos.'],
  ['Consigo prever o faturamento?', 'Os dados melhoram a base do planejamento, mas não garantem resultados futuros. Os simuladores desta página são cenários matemáticos.'],
  ['Quanto custa?', 'Há uma taxa de implementação e pacotes diferentes. O diagnóstico indica o mais adequado para o tamanho da sua operação.'],
];

// `accent` é a segunda metade do título, sempre em linha própria, para a quebra nunca cair no meio da frase
const Head: React.FC<{ eyebrow: string; title: string; accent?: string; text?: string }> = ({ eyebrow, title, accent, text }) => (
  <header className="lp-head">
    <span className="lp-eyebrow">{eyebrow}</span>
    <h2>{title}{accent && <> <span>{accent}</span></>}</h2>
    {text && <p>{text}</p>}
  </header>
);

const Cta: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <a className="lp-btn" href="#diagnostico">{children} <ArrowRight size={16} /></a>
);

const CAPTION = 'Tela do F5 System com empresa e dados fictícios de demonstração.';

const Shot: React.FC<{ name: string; alt: string; onZoom: (src: string) => void; className?: string; eager?: boolean }> = ({ name, alt, onZoom, className = 'lp-shot', eager }) => (
  <button type="button" className={className} onClick={() => onZoom(src(name))} aria-label={`Ampliar: ${alt}`}>
    <img src={src(name)} alt={alt} loading={eager ? 'eager' : 'lazy'} />
    <span className="lp-zoom"><ZoomIn size={14} /> Ampliar</span>
  </button>
);

const Phone: React.FC<{ name: string; alt: string; onZoom: (src: string) => void; eager?: boolean }> = props => <Shot {...props} className="lp-phone" />;

const Fiore: React.FC = () => {
  const [open, setOpen] = useState(0);
  const [typing, setTyping] = useState(false);
  const item = QUESTIONS[open];
  useEffect(() => {
    if (!typing) return;
    const timer = window.setTimeout(() => setTyping(false), 800);
    return () => window.clearTimeout(timer);
  }, [typing, open]);
  return (
    <div className="lp-fiore">
      <div className="lp-chat">
        <div className="lp-chat-head">
          <span className="lp-avatar"><Sparkles size={18} /></span>
          <div><strong>Fiore</strong><small>Seu assessor empresarial</small></div>
        </div>
        <div className="lp-chat-body" aria-live="polite">
          <div className="lp-msg is-fiore">Prazer, eu sou o Fiore. Pergunte o que quiser sobre a sua empresa.</div>
          <div className="lp-msg is-me">{item.q}</div>
          {typing ? <Typing side="left" /> : (
            <div className={item.chart ? 'lp-msg is-fiore has-chart' : 'lp-msg is-fiore'}>
              {item.chart && <MiniChart data={item.chart} />}
              {item.a}<small>{item.meta}</small>
            </div>
          )}
          <div className="lp-msg is-me">Quando perguntarem sobre prazo, explique primeiro como funciona a reserva.</div>
          <div className="lp-msg is-fiore">Anotado. Vou registrar essa orientação para o treinamento do agente.</div>
        </div>
      </div>
      <div className="lp-fiore-side">
        <p>Toque em uma pergunta e veja como a resposta chega.</p>
        {QUESTIONS.map((x, i) => (
          <button type="button" key={x.q} aria-pressed={open === i} onClick={() => { setOpen(i); setTyping(i !== open); }}><MessageSquare size={15} /> {x.q}</button>
        ))}
        <ul className="lp-list">
          <li><Check size={16} /> Avisos de novo orçamento ou agendamento, ligados ou desligados por você.</li>
          <li><Check size={16} /> Indica se foi feito por uma pessoa ou pelo agente virtual.</li>
          <li><Check size={16} /> Recebe suas correções por mensagem para treinar os agentes.</li>
          <li><Check size={16} /> Incluído desde a proposta F5 System 1.0.</li>
        </ul>
      </div>
    </div>
  );
};

const LeadForm: React.FC = () => {
  const [sent, setSent] = useState(false);
  // Sem backend e sem número oficial: nada é enviado nem guardado.
  return (
    <form className="lp-form" onSubmit={e => { e.preventDefault(); setSent(true); }} onChange={() => setSent(false)}>
      <label className="lp-field"><span>Seu nome</span><div className="lp-input"><input required autoComplete="name" /></div></label>
      <label className="lp-field"><span>Empresa</span><div className="lp-input"><input required autoComplete="organization" /></div></label>
      <label className="lp-field"><span>Segmento</span><div className="lp-input"><input required /></div></label>
      <label className="lp-field"><span>WhatsApp</span><div className="lp-input"><input required type="tel" autoComplete="tel" pattern="[0-9\s()+\-]{10,20}" title="Informe DDD e número" /></div></label>
      <label className="lp-field"><span>Faturamento anual (opcional)</span><div className="lp-input"><input /></div></label>
      <label className="lp-field"><span>Tamanho da equipe (opcional)</span><div className="lp-input"><input /></div></label>
      <label className="lp-field is-wide"><span>Seu principal desafio hoje</span><div className="lp-input"><textarea required rows={3} /></div></label>
      <label className="lp-check is-wide"><input type="checkbox" required /> Autorizo o contato da F5 System sobre o diagnóstico. Meus dados serão usados somente para isso.</label>
      <button type="submit" className="lp-btn is-wide">Agendar diagnóstico da minha empresa</button>
      {sent
        ? <p className="lp-ok is-wide" role="status">Modo demonstração: os campos estão corretos, mas nada foi enviado nem guardado.</p>
        : <p className="lp-note is-wide">Página em modo demonstração: o envio ainda não está conectado.</p>}
    </form>
  );
};

export default function LandingPage() {
  const [menu, setMenu] = useState(false);
  const [screen, setScreen] = useState(SCREENS[0].id);
  const [zoom, setZoom] = useState('');
  const [atForm, setAtForm] = useState(false);
  const current = SCREENS.find(s => s.id === screen) || SCREENS[0];

  useEffect(() => {
    document.title = 'F5 System | Inteligência e potencialização empresarial';
    const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    meta('description')?.setAttribute('content', 'Dados, processos e agentes de inteligência artificial para uma operação comercial mais eficiente e menos dependente do dono.');
    // O app trava o zoom; numa página de leitura ele precisa funcionar.
    meta('viewport')?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
  }, []);

  // O atalho fixo do celular some quando o formulário já está na tela
  useEffect(() => {
    const form = document.getElementById('diagnostico');
    if (!form) return;
    const observer = new IntersectionObserver(([entry]) => setAtForm(entry.isIntersecting), { rootMargin: '0px 0px -25% 0px' });
    observer.observe(form);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setZoom(''); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  return (
    <div className="lp">
      <nav className="lp-nav">
        <div className="lp-wrap">
          <a href="#inicio" aria-label="F5 System, início"><img src="/f5_logo.png" alt="F5 System" /></a>
          <div className={menu ? 'lp-links is-open' : 'lp-links'} onClick={() => setMenu(false)}>
            {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
            <a className="lp-btn is-small" href="#diagnostico">Agendar diagnóstico</a>
          </div>
          <button type="button" className="lp-burger" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu(m => !m)}>
            {menu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </nav>

      <main>
        {/* 1. Abertura */}
        <section id="inicio" className="lp-hero">
          <div className="lp-wrap">
            <span className="lp-eyebrow">Inteligência que potencializa negócios</span>
            <h1>Sua empresa precisa crescer. <span>Sua dependência dela, não.</span></h1>
            <p>Uma equipe de SDRs de inteligência artificial atendendo seus clientes 24 horas por dia, e o Fiore colocando a empresa inteira na palma da sua mão.</p>
            <div className="lp-actions">
              <Cta>Quero potencializar minha empresa</Cta>
              <a className="lp-btn is-ghost" href="#solucao">Ver como funciona</a>
            </div>
            <div className="lp-duo">
              <LiveChat icon={Bot} name="SDR de atendimento" role="Falando com o seu cliente" messages={SDR_TALK} />
              <LiveChat icon={Sparkles} name="Fiore" role="Falando com você" messages={FIORE_TALK} />
            </div>
          </div>
        </section>

        {/* 2. Identificação */}
        <section className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="O que ninguém mostra para você" title="Quanto dinheiro sua empresa" accent="deixa na mesa todos os dias?" text="Você investe para gerar oportunidades. Mas sabe quantas sua operação realmente aproveita?" />
            <div className="lp-grid lp-swipe">
              {PAINS.map(({ icon: Icon, title, text }) => (
                <article key={title} className="lp-card"><Icon size={22} /><h3>{title}</h3><p>{text}</p></article>
              ))}
            </div>
          </div>
        </section>

        {/* 3. A solução */}
        <section id="solucao" className="lp-section is-alt">
          <div className="lp-wrap">
            <Head eyebrow="A solução" title="Um assistente empresarial no bolso," accent="que vai com você para todo lugar." text="Atendimento, equipe e números ligados em um processo inteligente, que atende, acompanha e te presta contas." />
            <div className="lp-pillars">
              <article><Sparkles size={24} /><h3>Assistente no bolso</h3><p>O Fiore responde pelo WhatsApp o que aconteceu, o que está parado e como está a equipe.</p></article>
              <article><Bot size={24} /><h3>SDR de IA que atende</h3><p>Recebe, qualifica e agenda de forma automática, de dia, de noite e no fim de semana.</p></article>
              <article><Users size={24} /><h3>Time unificado</h3><p>Pessoas e agentes no mesmo ambiente, com o mesmo histórico e o mesmo processo.</p></article>
              <article><Smartphone size={24} /><h3>Aplicativo no celular</h3><p>A operação inteira com acesso pelo celular, onde você estiver.</p></article>
              <article><BarChart3 size={24} /><h3>Decisão com dados</h3><p>Gráficos do seu negócio real para decidir onde agir, investir e corrigir.</p></article>
              <article><Workflow size={24} /><h3>Processo inteligente</h3><p>Cada conversa, compromisso e venda segue uma jornada, do primeiro contato ao pós-venda.</p></article>
            </div>
            <h3 className="lp-subtitle">Um dia na sua empresa</h3>
            <ol className="lp-timeline">
              {DAY.map(([time, who, text]) => <li key={time}><time>{time}</time><strong>{who}</strong><p>{text}</p></li>)}
            </ol>
            <p className="lp-note is-center">Exemplo ilustrativo de rotina.</p>
            <ol className="lp-moves">
              {MOVES.map(([title, text], i) => <li key={title}><span>{i + 1}</span><h3>{title}</h3><p>{text}</p></li>)}
            </ol>
          </div>
        </section>

        {/* 4. SDRs de atendimento */}
        <section id="sdrs" className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="Atendimento com inteligência artificial" title="Seu cliente não escolhe horário" accent="para querer comprar." text="Seus anúncios trabalham 24 horas por dia. Seus SDRs de inteligência artificial acompanham esse ritmo, com o jeito de vender da sua empresa." />
            <div className="lp-grid lp-swipe">
              {SDR_DOES.map(({ icon: Icon, title, text }) => (
                <article key={title} className="lp-card"><Icon size={22} /><h3>{title}</h3><p>{text}</p></article>
              ))}
            </div>
            <div className="lp-split lp-team">
              <div>
                <h3>Uma equipe que trabalha junto com a sua</h3>
                <ul className="lp-list">
                  <li><Check size={16} /> Treinados com seus produtos, objeções, regras de orçamento e linguagem.</li>
                  <li><Check size={16} /> Seguem o mesmo processo em todas as conversas.</li>
                  <li><Check size={16} /> Uma pessoa pode assumir a conversa quando for preciso.</li>
                  <li><Check size={16} /> Cada erro encontrado vira ajuste no treinamento.</li>
                </ul>
                <p className="lp-note">Atendimento sujeito à disponibilidade técnica e aos canais conectados. A inteligência artificial pode errar e precisa de acompanhamento.</p>
              </div>
              <div className="lp-hours">
                {[{ label: 'Equipe em horário comercial', on: 12, text: '12 horas por dia' }, { label: 'Com os SDRs de IA', on: 24, text: '24 horas por dia' }].map(row => (
                  <div key={row.label}>
                    <div className="lp-bar-head"><span>{row.label}</span><strong>{row.text}</strong></div>
                    <div className="lp-day">{Array.from({ length: 24 }, (_, h) => <i key={h} className={row.on === 24 || (h >= 8 && h < 20) ? 'is-on' : ''} />)}</div>
                  </div>
                ))}
                <p className="lp-note">Exemplo de janela de disponibilidade. Não representa aumento de faturamento.</p>
              </div>
            </div>
            <div className="lp-center"><Cta>Quero SDRs atendendo minha empresa</Cta></div>
          </div>
        </section>

        {/* 6. Fiore */}
        <section id="fiore" className="lp-section lp-fiore-section is-alt">
          <div className="lp-wrap">
            <Head eyebrow="Fiore, seu assessor empresarial" title="Sua empresa na palma da mão," accent="direto no WhatsApp." text="Do comercial ao pós-venda, pergunte e receba a resposta sem abrir painel nem pedir relatório. Os SDRs cuidam dos seus clientes; o Fiore cuida de você." />
            <Fiore />
          </div>
        </section>

        {/* 4. Controle */}
        <section id="sistema" className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="Dados do seu negócio" title="Decida com números reais," accent="não com impressão." text="Tudo o que os SDRs e a sua equipe fazem vira gráfico e histórico, mesmo quando você não está lá. É daí que o Fiore tira as respostas." />
            <div className="lp-tabs" role="tablist">
              {SCREENS.map(s => <button type="button" role="tab" key={s.id} aria-selected={screen === s.id} onClick={() => setScreen(s.id)}>{s.label}</button>)}
            </div>
            <div className="lp-screen" role="tabpanel">
              <h3>{current.title}</h3>
              <p>{current.text}</p>
              <div className="lp-only-desktop lp-stack">
                {current.desktop.map(n => <Shot key={n} name={n} alt={current.title} onZoom={setZoom} />)}
              </div>
              <div className="lp-only-mobile lp-stack">
                {current.mobile.map(n => n.startsWith('m-')
                  ? <Phone key={n} name={n} alt={current.title} onZoom={setZoom} />
                  : <Shot key={n} name={n} alt={current.title} onZoom={setZoom} />)}
              </div>
              <p className="lp-caption">{CAPTION}</p>
            </div>
            <div className="lp-metrics is-after">
              {METRICS.map(m => <span key={m}><Check size={15} /> {m}</span>)}
            </div>
            <p className="lp-note is-center">Estar conectado não significa, sozinho, produzir bem. Os indicadores mostram onde olhar.</p>
            <div className="lp-center"><Cta>Quero conhecer meus números</Cta></div>
          </div>
        </section>

        {/* 7. Processo e performance */}
        <section className="lp-section is-alt">
          <div className="lp-wrap">
            <Head eyebrow="Acompanhamento" title="Transforme metas em ações" accent="e dados em decisões." text="Uma equipe que enxerga o próprio resultado corrige a rota mais cedo." />
            <div className="lp-pillars">
              <article><Target size={24} /><h3>Pré-vendas</h3><p>Recepção, qualificação e agendamento.</p></article>
              <article><LineChart size={24} /><h3>Vendas</h3><p>Reuniões, orçamentos, negociação e contratos.</p></article>
              <article><Repeat size={24} /><h3>Pós-vendas</h3><p>Relacionamento e novas oportunidades.</p></article>
            </div>
            <div className="lp-goal">
              <div>
                <h3>Exemplo de meta individual</h3>
                <p>60 agendamentos no mês, com meta de 50% de comparecimento para orçamento. Comparecimento não é o mesmo que contrato fechado.</p>
              </div>
              <div className="lp-stats">
                <div className="lp-stat"><span>Meta</span><strong>50% · 30</strong></div>
                <div className="lp-stat"><span>Realizado</span><strong>40% · 24</strong></div>
                <div className="lp-stat is-bad"><span>Abaixo da meta</span><strong>6 (10 p.p.)</strong></div>
              </div>
            </div>
          </div>
        </section>

        {/* App no celular */}
        <section id="celular" className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="No celular" title="Sua empresa no seu bolso." text="O sistema funciona no navegador do celular, com telas feitas para o toque, e pode ficar na tela inicial como um aplicativo." />
            <div className="lp-phones">
              {PHONES.map(([name, title, text]) => (
                <figure key={name}>
                  <Phone name={name} alt={`${title} no celular`} onZoom={setZoom} />
                  <figcaption><strong>{title}</strong><span>{text}</span></figcaption>
                </figure>
              ))}
            </div>
            <p className="lp-caption">{CAPTION}</p>
          </div>
        </section>

        {/* 8. Pós-venda */}
        <section className="lp-section">
          <div className="lp-wrap lp-split">
            <Head eyebrow="Pós-venda" title="Sua próxima venda pode estar" accent="na sua própria carteira." text="Você já investiu para conquistar esse cliente. Por que encerrar o relacionamento na primeira compra?" />
            <div>
              <ul className="lp-list">
                <li><Check size={16} /> Manutenção e revisão para quem presta serviço técnico.</li>
                <li><Check size={16} /> Renovação para quem vende recorrência.</li>
                <li><Check size={16} /> Serviços adicionais e upgrades para quem trabalha por contrato ou orçamento.</li>
                <li><Check size={16} /> Novos produtos para quem já confiou em você uma vez.</li>
              </ul>
              <p className="lp-note">Exemplos ilustrativos. A esteira e os agentes de pós-venda variam conforme o plano, sempre respeitando o consentimento e o descadastro do cliente.</p>
            </div>
          </div>
        </section>

        {/* 9. Simuladores */}
        <section id="simuladores" className="lp-section is-alt">
          <div className="lp-wrap">
            <Head eyebrow="Simuladores" title="E se você aproveitasse melhor" accent="o que já recebe?" text="Coloque os seus números. O cálculo acontece no seu navegador e nada é enviado." />
            <Simulators />
          </div>
        </section>

        {/* 10. Fundador */}
        <section id="fundador" className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="O fundador" title="Criada por quem vive" accent="os desafios de ser empresário." />
            <div className="lp-founder">
              <img src={src('fundador')} alt="Yuri Bonomo, fundador da F5 System" width={900} height={876} loading="lazy" />
              <div className="lp-story">
            <p>Tudo começou quando minhas empresas começaram a crescer. Quando faturávamos menos, eu conseguia acompanhar a operação de um jeito simples. Ao passar da marca de R$ 1 milhão em faturamento, percebi que precisava profissionalizar o comercial: criei o pré-vendas, transformei minhas vendedoras em especialistas de fechamento e estruturei o pós-vendas. Com mais gente veio a primeira grande dor: controlar tudo isso.</p>
            <p>Começamos a desenvolver um sistema para reunir vários telefones em um só ambiente. O atendimento, que era espalhado, passou a ter padrão. Então veio outra dor: eu treinava, explicava a abordagem, e nem sempre aquilo era aplicado. Foi quando começamos a criar agentes de inteligência artificial.</p>
            <blockquote>Meus anúncios funcionavam 24 horas por dia. Minha equipe não.</blockquote>
            <p>Na nossa operação, a média de primeira resposta não conseguia ficar abaixo de sete minutos, mesmo no expediente. Com agentes treinados passamos a atender o tempo todo e, pela minha experiência, a agendar mais do que só com pessoas. Os dados me permitiram sair do operacional. Em 2026 passei cerca de 25 dias na Europa e 18 nos Estados Unidos sem ver meu faturamento cair, com equipe estruturada e processos implantados.</p>
            <p>A F5 System nasceu dessa experiência. Quero entregar a outros empresários a estrutura e a inteligência que me ajudaram a crescer com mais controle.</p>
            <div className="lp-sign"><strong>Yuri Bonomo</strong><span>Empresário e fundador da F5 System</span></div>
            <p className="lp-note">Relato pessoal sobre a própria operação. Cada empresa tem um contexto e não há garantia de resultado igual.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 11. Implementação */}
        <section className="lp-section is-alt">
          <div className="lp-wrap">
            <Head eyebrow="Implementação" title="Sua empresa não precisa parar" accent="para evoluir." text="Nós entendemos seu negócio, estruturamos o processo e treinamos a inteligência com você." />
            <ol className="lp-moves">
              {IMPLEMENTATION.map(([title, text], i) => <li key={title}><span>{i + 1}</span><h3>{title}</h3><p>{text}</p></li>)}
            </ol>
            <div className="lp-center"><Cta>Quero conversar sobre minha operação</Cta></div>
          </div>
        </section>

        {/* 12. Dúvidas e fechamento */}
        <section id="duvidas" className="lp-section">
          <div className="lp-wrap lp-narrow">
            <Head eyebrow="Dúvidas" title="Perguntas que todo empresário faz" />
            {FAQ.map(([q, a]) => (
              <details key={q} className="lp-faq"><summary>{q} <ChevronDown size={18} /></summary><p>{a}</p></details>
            ))}
          </div>
        </section>

        <section id="diagnostico" className="lp-section lp-final">
          <div className="lp-wrap lp-narrow">
            <Head eyebrow="Diagnóstico" title="O próximo nível começa" accent="com as decisões de hoje." />
            <LeadForm />
            <p className="lp-privacy"><ShieldCheck size={15} /> Pedimos só o necessário para preparar o diagnóstico.</p>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <img src="/f5_logo.png" alt="F5 System" />
          <span><TrendingUp size={14} /> Transformamos dados em inteligência, inteligência em decisões e decisões em resultados.</span>
          <small><Layers size={12} /> As telas exibem dados fictícios. Recursos variam conforme o plano.</small>
        </div>
      </footer>

      {!atForm && <div className="lp-sticky"><Cta>Agendar diagnóstico</Cta></div>}

      {zoom && (
        <div className="lp-lightbox" role="dialog" aria-modal="true" aria-label="Tela ampliada" onClick={() => setZoom('')}>
          <button type="button" autoFocus aria-label="Fechar"><X size={22} /></button>
          <div><img className={/\/(m-|recorte)/.test(zoom) ? 'is-phone' : undefined} src={zoom} alt="Tela ampliada do F5 System" /></div>
        </div>
      )}
    </div>
  );
}
