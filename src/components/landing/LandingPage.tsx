import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  CheckCircle2, XCircle, MessageCircle, ArrowRight, BarChart3, Check, ChevronDown, Clock, Eye, FileSpreadsheet, Layers, Menu, MessageSquare, ShieldCheck, Smartphone,
  Target, TrendingUp, Users, X,
  LogIn,
} from 'lucide-react';
import { BrowserDemo } from './BrowserDemo';
import { AvatarStory } from './AvatarStory';
import { LeadChat } from './LeadChat';
import { smoothJump } from './hooks';
import { FioreSection, Marquee, PhoneDemo } from './Sections';
import { AI_PERSONA } from './demos';
import './landing.css';

import { APP_ORIGIN, isSiteHost } from '../../utils/siteHost';

const NAV = [
  ['#avatar', AI_PERSONA], ['#fiore', 'Fiore'],
  ['#fundador', 'Fundador'], ['#duvidas', 'Dúvidas'],
];

const CONS = [
  'Você desenha cada fluxo, condição e gatilho', 'Cliente fora do roteiro? O fluxo trava', 'Mensagens iguais para todo mundo',
  'Cada mudança exige alguém mexendo na ferramenta', 'Não entende o contexto nem o momento do cliente',
];
const PROS = [
  'Já nasce sabendo atender, sem montar fluxo', 'Decide lead a lead qual é o próximo passo', 'Conversa de forma natural, com o jeito da sua empresa',
  'Preenche a ficha, move o funil e cria tarefas sozinho', 'Trabalha 24 horas e passa o bastão com todo o contexto',
];

const PAINS = [
  { icon: Clock, title: 'Lead sem resposta', text: 'O cliente chama à noite ou no fim de semana e espera. Enquanto isso, ele fala com outra empresa.' },
  { icon: FileSpreadsheet, title: 'Planilha paralela', text: 'Cada pessoa com o seu controle. Ninguém sabe qual é a versão certa.' },
  { icon: Smartphone, title: 'WhatsApp no celular de cada um', text: 'Quando alguém sai, o relacionamento e o histórico vão junto.' },
  { icon: Eye, title: 'Follow-up que ninguém lembrou', text: 'A proposta foi enviada, o cliente sumiu e ninguém voltou a falar com ele.' },
  { icon: BarChart3, title: 'Número em que ninguém confia', text: 'Falta saber onde o processo perde venda antes de contratar ou investir mais em anúncio.' },
];

const IMPLEMENTATION = [
  ['Você conta seu negócio', 'Explica por áudio, do seu jeito, ao seu ChatGPT e reúne tudo em um documento: produtos, objeções, regras e exemplos de atendimento.'],
  ['A F5 estrutura', 'Analisamos o material, fazemos as perguntas que faltam e desenhamos a esteira e a narrativa do Avatar de IA.'],
  ['Treinamento do Avatar de IA', 'Treinamento inicial do Avatar de IA principal previsto para sete dias, conforme as condições do projeto.'],
  ['Sua equipe aprende', 'Implantação com vídeos e treinamento online, de acordo com o tamanho da equipe e o pacote.'],
  ['Entrega e evolução', 'Acompanhamento humano e correções contínuas, que você mesmo pede pelo WhatsApp.'],
];

const FAQ = [
  ['Qual será o meu retorno?', 'A F5 System busca melhorar o aproveitamento comercial e reduzir ineficiências. O resultado depende da sua demanda, da conversão, da capacidade de entrega e da execução, por isso não prometemos um número. No diagnóstico, trabalhamos com os dados reais da sua operação.'],
  ['A inteligência artificial vai entender o meu negócio?', 'O Avatar de IA é estruturado a partir do seu material, de perguntas complementares e de um treinamento inicial. Depois disso você continua corrigindo e ensinando pelo WhatsApp.'],
  ['Quanto controle eu ganho?', 'Indicadores consolidados de atividades, horários, mensagens, agendamentos, reuniões, propostas, contratos e conversões. O Fiore permite consultar e receber avisos conforme a configuração.'],
  ['Preciso mudar a empresa inteira?', 'Não de uma vez. A implantação é progressiva, com a operação em andamento.'],
  ['Preciso demitir minha equipe?', 'Não. A proposta combina Avatares de IA e pessoas. Recomendamos apoio humano, principalmente no começo e nas situações que a inteligência artificial não resolve.'],
  ['Funciona se eu vendo sozinho?', 'Sim, a estruturação comercial também vale para quem faz todas as etapas. O pacote é definido no diagnóstico.'],
  ['E se um vendedor sair?', 'O atendimento feito pelo número da empresa continua com a empresa, com o histórico guardado. Conversas em telefone pessoal não vinculado ficam fora do controle.'],
  ['A F5 cuida do meu marketing?', 'Não. O tráfego continua com a sua agência ou gestor. A F5 atua na operação comercial e no aproveitamento da demanda que chega.'],
  ['Existe pós-venda?', 'Sim, a esteira de pós-venda pode ser estruturada. Avatares de IA dedicados a essa etapa estão disponíveis em determinados planos.'],
  ['Consigo prever o faturamento?', 'Os dados melhoram a base do planejamento, mas não garantem resultados futuros.'],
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

const ChatCtx = createContext<() => void>(() => undefined);
const CTA_LABEL = 'Quero entender o potencial para minha empresa';

const Cta: React.FC<{ children?: React.ReactNode; className?: string }> = ({ children = CTA_LABEL, className = 'lp-btn' }) => {
  const open = useContext(ChatCtx);
  return <button type="button" className={className} onClick={open}>{children} <ArrowRight size={16} /></button>;
};

// Quem já entrou no sistema: lê o que o próprio sistema guarda no navegador (a página pública não consulta o banco).
// Exige o token de sessão do Supabase junto, para não mostrar um nome que sobrou depois de sair.
const readSession = (): { name: string; avatar?: string } | null => {
  try {
    if (!Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))) return null;
    const user = JSON.parse(localStorage.getItem('bonomo_admin_user_v7') || 'null');
    if (!user || typeof user.name !== 'string' || !user.name.trim()) return null;
    const avatar = typeof user.avatarUrl === 'string' && /^https:\/\//.test(user.avatarUrl) ? user.avatarUrl : undefined;
    return { name: user.name.trim(), avatar };
  } catch { return null; }
};

const LoginButton: React.FC = () => {
  const [session] = useState(readSession);
  // no domínio principal o sistema fica em app.; em desenvolvimento e no próprio app., na raiz
  const href = isSiteHost(window.location.host) ? `${APP_ORIGIN}/` : '/';
  if (!session) return <a className="lp-login" href={href}><LogIn size={16} /> Entrar<span>no sistema</span></a>;
  const first = session.name.split(/\s+/)[0];
  const initials = session.name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('');
  return (
    <a className="lp-login is-user" href={href} aria-label={`Entrar no sistema como ${session.name}`}>
      {session.avatar ? <img src={session.avatar} alt="" referrerPolicy="no-referrer" /> : <i>{initials}</i>}
      Entrar<span>como {first}</span>
      <LogIn size={16} />
    </a>
  );
};

export default function LandingPage() {
  const [menu, setMenu] = useState(false);
  const [chat, setChat] = useState(false);
  const [chatMode, setChatMode] = useState<'diagnostico' | 'teste'>('diagnostico');
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 900px)');
    const on = () => setNarrow(q.matches);
    on();
    q.addEventListener('change', on);
    window.addEventListener('resize', on);
    return () => { q.removeEventListener('change', on); window.removeEventListener('resize', on); };
  }, []);
  // Links de âncora descem com rolagem suave, sem animar as seções presas à rolagem no caminho
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.('.lp a[href^="#"]') as HTMLAnchorElement | null;
      if (!link || link.getAttribute('href') === '#') return;
      const target = document.querySelector(link.getAttribute('href') as string);
      if (!target) return;
      e.preventDefault();
      setMenu(false);
      history.replaceState(null, '', link.getAttribute('href'));
      smoothJump(target);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    document.title = 'F5 System | Inteligência e potencialização empresarial';
    const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    meta('description')?.setAttribute('content', 'Dados, processos e agentes de inteligência artificial para uma operação comercial mais eficiente e menos dependente do dono.');
    // O app trava o zoom; numa página de leitura ele precisa funcionar.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    viewport?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
    try { localStorage.removeItem('f5lp-desktop'); } catch { /* sem armazenamento */ }
  }, []);

  return (
    <ChatCtx.Provider value={() => { setChatMode('diagnostico'); setChat(true); }}>
    <div className="lp">
      <nav className="lp-nav">
        <div className="lp-wrap">
          <a href="#inicio" aria-label="F5 System, início"><img src="/f5_logo.png" alt="F5 System" /></a>
          <div className={menu ? 'lp-links is-open' : 'lp-links'} onClick={() => setMenu(false)}>
            {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
            <button type="button" className="lp-btn is-small" onClick={() => setChat(true)}>Agendar diagnóstico</button>
          </div>
          <LoginButton />
          <button type="button" className="lp-burger" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu(m => !m)}>
            {menu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </nav>

      <main>
        <section id="inicio" className="lp-hero">
          <div className="lp-wrap">
            <span className="lp-eyebrow"><span className="lp-d">F5 System: o </span><span className="lp-m">O </span>reset que o seu comercial precisava</span>
            <h1>Atende, analisa e vende como uma pessoa, <span>24 horas por dia.</span></h1>
            <p>Sem fluxo para desenhar e sem programação. O F5 System reúne funil, conversas, agenda e números, com {AI_PERSONA} trabalhando ao lado da sua equipe e o Fiore, seu assessor empresarial, no seu WhatsApp.</p>
            <div className="lp-actions">
              <Cta />
              <a className="lp-btn is-ghost" href="#avatar">Ver o Avatar trabalhando</a>
            </div>
          </div>
          <div className="lp-wrap lp-hero-demo" id="sistema"><BrowserDemo compact={narrow} /></div>
        </section>

        <section className="lp-strip">
          <div className="lp-wrap"><p>Tudo o que o sistema conecta</p></div>
          <Marquee />
        </section>

        <section className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="O que ninguém mostra para você" title="A bagunça não manda boleto." accent="Mas custa venda todo mês." text="Quando o comercial depende de memória, planilha e boa vontade, a oportunidade se perde no meio do caminho." />
            <div className="lp-pains">
              {PAINS.map(({ icon: Icon, title, text }, i) => (
                <article key={title} className="lp-pain"><span className="lp-pain-n">0{i + 1}</span><Icon size={22} /><h3>{title}</h3><p>{text}</p></article>
              ))}
            </div>
          </div>
        </section>

        <section id="avatar" className="lp-section lp-dark lp-story-sec">
          <div className="lp-wrap">
            <Head eyebrow={AI_PERSONA} title="Ele não segue fluxo." accent="Ele pensa o atendimento como uma pessoa." text="Automação tradicional exige que alguém desenhe cada caminho. O Avatar de IA já nasce com o conhecimento de um SDR de atendimento e decide, lead a lead, o que fazer. Veja o que ele faz dentro do sistema." />
            <div className="lp-versus">
              <div>
                <b>Automação comum</b>
                <ul>{CONS.map(x => <li key={x}><XCircle size={16} /> {x}</li>)}</ul>
              </div>
              <div className="is-ai">
                <b>{AI_PERSONA}</b>
                <ul>{PROS.map(x => <li key={x}><CheckCircle2 size={16} /> {x}</li>)}</ul>
              </div>
            </div>
            <div className="lp-center"><a className="lp-btn" href="#avatar-passos">Ver como um Avatar de IA trabalha <ArrowRight size={16} /></a></div>
          </div>
          <div className="lp-wrap lp-wide" id="avatar-passos"><AvatarStory onCta={() => setChat(true)} /></div>
        </section>

        <section id="fiore" className="lp-section lp-fiore-section">
          <div className="lp-wrap">
            <header className="lp-head lp-fiore-head">
              <h2 className="lp-fiore-name"><span>Fiore</span>, seu assessor empresarial</h2>
              <h3>Um analista sênior no seu bolso, dentro do WhatsApp.</h3>
              <p>O Fiore olha os dados do seu sistema, mostra onde estão os gargalos e aponta a melhor ação para a empresa crescer. Além de responder o que aconteceu, ele ajuda você a decidir o que fazer.</p>
            </header>
            <FioreSection />
          </div>
        </section>

        <section id="celular" className="lp-section">
          <div className="lp-wrap lp-split">
            <div>
              <Head eyebrow="No celular" title="Sua operação" accent="no seu bolso." text="O sistema funciona no navegador do celular, com telas feitas para o toque, e avisa quando algo importa." />
              <ul className="lp-list">
                <li><Check size={16} /> Aviso de novo contato, venda fechada e cliente esperando.</li>
                <li><Check size={16} /> Responda o cliente de onde estiver.</li>
                <li><Check size={16} /> Agenda e indicadores sempre à mão.</li>
              </ul>
            </div>
            <PhoneDemo />
          </div>
        </section>

        <section className="lp-section is-alt">
          <div className="lp-wrap">
            <Head eyebrow="Time unificado" title="Pessoas e IA no mesmo processo," accent="com metas que todo mundo enxerga." text="Uma equipe que enxerga o próprio resultado corrige a rota mais cedo." />
            <div className="lp-pillars">
              <article><Target size={24} /><h3>Pré-vendas</h3><p>Recepção, qualificação e agendamento.</p></article>
              <article><MessageSquare size={24} /><h3>Vendas</h3><p>Reuniões, orçamentos, negociação e contratos.</p></article>
              <article><Users size={24} /><h3>Pós-vendas</h3><p>Relacionamento, indicação e recompra.</p></article>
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

        <section id="fundador" className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="O fundador" title="Criada por quem vive" accent="os desafios de ser empresário." />
            <div className="lp-founder">
              <img src="/landing/fundador.jpg" alt="Yuri Bonomo, fundador da F5 System" width={900} height={876} loading="lazy" />
              <div className="lp-story">
            <p>Tudo começou quando minhas empresas começaram a crescer. Quando faturávamos menos, eu conseguia acompanhar a operação de um jeito simples. Ao passar da marca de R$ 1 milhão em faturamento, percebi que precisava profissionalizar o comercial: criei o pré-vendas, transformei minhas vendedoras em especialistas de fechamento e estruturei o pós-vendas. Com mais gente veio a primeira grande dor: controlar tudo isso.</p>
            <p>Começamos a desenvolver um sistema para reunir vários telefones em um só ambiente. O atendimento, que era espalhado, passou a ter padrão. Então veio outra dor: eu treinava, explicava a abordagem, e nem sempre aquilo era aplicado. Foi quando começamos a criar atendentes de inteligência artificial.</p>
            <blockquote>Meus anúncios funcionavam 24 horas por dia. Minha equipe não.</blockquote>
            <p>Na nossa operação, a média de primeira resposta não conseguia ficar abaixo de sete minutos, mesmo no expediente. Com Avatares de IA treinados passamos a atender o tempo todo e, pela minha experiência, a agendar mais do que só com pessoas. Os dados me permitiram sair do operacional. Em 2026 passei cerca de 25 dias na Europa e 18 nos Estados Unidos sem ver meu faturamento cair, com equipe estruturada e processos implantados.</p>
            <p>A F5 System nasceu dessa experiência. Quero entregar a outros empresários a estrutura e a inteligência que me ajudaram a crescer com mais controle.</p>
            <div className="lp-sign"><strong>Yuri Bonomo</strong><span>Empresário e fundador da F5 System</span></div>
            <p className="lp-note">Relato pessoal sobre a própria operação. Cada empresa tem um contexto e não há garantia de resultado igual.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap">
            <Head eyebrow="Implementação" title="Sua empresa não precisa parar" accent="para evoluir." text="Nós entendemos seu negócio, estruturamos o processo e treinamos a inteligência com você." />
            <ol className="lp-moves">
              {IMPLEMENTATION.map(([title, text], i) => <li key={title}><span>{i + 1}</span><h3>{title}</h3><p>{text}</p></li>)}
            </ol>
            <div className="lp-center"><Cta>Quero conversar sobre minha operação</Cta></div>
          </div>
        </section>

        <section id="duvidas" className="lp-section">
          <div className="lp-wrap lp-narrow">
            <Head eyebrow="Dúvidas" title="Perguntas que todo empresário faz" />
            {FAQ.map(([q, a]) => (
              <details key={q} className="lp-faq"><summary>{q} <ChevronDown size={18} /></summary><p>{a}</p></details>
            ))}
          </div>
        </section>

        <section id="diagnostico" className="lp-section lp-final lp-dark">
          <div className="lp-wrap lp-narrow lp-final-in">
            <Head eyebrow="Diagnóstico" title="Dê um F5 no seu comercial" accent="e recomece com impulso." text="F5 é a tecla que reinicia tudo e recomeça do jeito certo. Responda poucas perguntas e a nossa equipe prepara o diagnóstico da sua empresa." />
            <Cta />
            <p className="lp-privacy"><ShieldCheck size={15} /> Pedimos só o necessário para preparar o diagnóstico.</p>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <img src="/f5_logo.png" alt="F5 System" />
          <span><TrendingUp size={14} /> F5 System: o reset que o seu comercial precisava.</span>
          <small><Layers size={12} /> As telas exibem dados fictícios. Recursos variam conforme o plano.</small>
        </div>
      </footer>

      {!chat && (
        <button type="button" className="lp-fab" onClick={() => { setChatMode('teste'); setChat(true); }} aria-label="Colocar um Avatar de IA na sua operação comercial: fale com a nossa equipe">
          <span className="lp-fab-tip"><b>Coloque um Avatar de IA na sua operação</b><small>Fale com a nossa equipe e teste de graça</small></span><span className="lp-fab-go"><ArrowRight size={18} /></span><MessageCircle size={26} />
        </button>
      )}
      <LeadChat open={chat} mode={chatMode} onClose={() => setChat(false)} />
    </div>
    </ChatCtx.Provider>
  );
}
