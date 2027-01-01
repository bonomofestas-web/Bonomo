import { useState } from 'react';
import { ArrowRight, BarChart3, CalendarCheck, Check, Handshake, HeartHandshake, Landmark, MessageCircle, Network, RefreshCw, RotateCcw, Scale, Swords, UserCheck, UserMinus, UserX, X } from 'lucide-react';
import { HeroBlocks } from './HeroBlocks';
import { LeadChat } from './LeadChat';
import { SitePage, Title } from './SitePage';

// LP de prospecção para o empresário, em jornada do herói: alerta, para quem é, o fundador, os vilões e o resgate com a Luana.
// Sem estatística de mercado inventada: os fatos vêm da jornada de trabalho e da história do fundador.
const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

const DAY: [string, string, string][] = [
  ['07:10', 'Você acorda e já abre o WhatsApp.', 'Tem mensagem de ontem à noite sem resposta. Você responde de pijama, torcendo para a pessoa ainda querer.'],
  ['12:30', 'Sua equipe foi almoçar. O cliente também.', 'Só que ele está no intervalo dele, com o celular na mão, decidindo de quem vai comprar.'],
  ['15:00', 'Você pergunta: "e aquele orçamento?"', 'A resposta é "mandei, mas ele não respondeu". Ninguém chamou de novo. Ninguém anotou para chamar.'],
  ['22:47', 'No sofá, com a família, o celular acende.', 'Se você responde, perde a noite. Se não responde, perde o cliente. Todo dia você escolhe o que perder.'],
];

const TRIPS: [string, string][] = [['paris', 'Paris'], ['barcelona', 'Barcelona'], ['orlando', 'Orlando'], ['noite', 'Nova York']];

const LUANA = [
  { icon: MessageCircle, pain: 'Cliente esperando', title: 'Responde na hora', text: 'De madrugada, no almoço, no feriado. A conversa começa enquanto o interesse ainda está quente, e várias pessoas podem ser atendidas ao mesmo tempo.' },
  { icon: UserCheck, pain: 'Vendedor perdendo tempo', title: 'Pergunta e qualifica', text: 'Descobre o que a pessoa precisa, para quando e com que intenção. Registra na ficha e entrega ao seu time uma conversa pronta para negociar.' },
  { icon: CalendarCheck, pain: 'Vai e volta sem fim', title: 'Marca o próximo passo', text: 'Agenda a visita ou a reunião e avisa a equipe. O interesse vira compromisso com data, não "depois eu vejo".' },
  { icon: RefreshCw, pain: 'Orçamento esquecido', title: 'Chama quem sumiu', text: 'Retoma a conversa nas primeiras 72 horas, sem depender de alguém lembrar. Nos planos Gold e Black, segue acompanhando até o dia 30.' },
];

// Só quem a gente procura: empresa em crescimento, com volume, que já tentou e não teve resultado.
const FIT: [string, string][] = [
  ['Está em fase de crescimento', 'E precisa que o atendimento acompanhe o ritmo, sem travar as vendas.'],
  ['Recebe mais de 100 leads por mês', 'Com 100, 150 ou mais contatos, cada conversa esquecida já é dinheiro perdido.'],
  ['Já tentou um CRM e não vingou', 'A ferramenta ficou lá, a equipe não alimentou e o resultado não veio.'],
  ['Já testou IA ou agente de IA', 'E não saiu do teste, principalmente quando tentou implementar por conta própria.'],
  ['Vive no mundo das planilhas', 'Junta dados na mão e pede ajuda ao ChatGPT ou ao Claude para conseguir analisar.'],
  ['Quer decidir com número na mão', 'Sem esperar o fim do mês para descobrir onde a venda se perdeu.'],
];

// Por que dá para confiar: é implementação, não truque.
const SERIOUS = [
  { icon: Network, title: 'Dentro da sua operação', text: 'A IA trabalha no que acontece de verdade na empresa, do primeiro contato ao pós-venda. Não fica solta num canto.' },
  { icon: Handshake, title: 'Implementada com você', text: 'Nossa equipe entende como você vende, monta junto e ajusta. Você testa antes de qualquer cliente falar com ela.' },
  { icon: BarChart3, title: 'Medida pelo resultado', text: 'Tempo de resposta, etapa em que a venda para e motivo de cada perda. Você decide olhando número, não impressão.' },
];

// O que a ferramenta mostra para achar o gargalo.
const BOTTLENECKS = ['Quanto tempo o cliente espera a primeira resposta', 'Em que etapa do funil as vendas param', 'Quem precisa de follow-up e não recebeu', 'Por que cada venda foi perdida'];

// Os adversários do empresário nesta jornada: situações, não pessoas.
const VILLAINS = [
  { icon: Landmark, title: 'O governo', text: 'Imposto na venda, guia vencendo. Ele recebe a parte dele mesmo no mês em que você não tira a sua.' },
  { icon: Scale, title: 'A CLT', text: 'Salário, encargos, 13º, férias, transporte e o risco de um processo. Tudo corre desde o primeiro dia, muito antes da primeira venda.' },
  { icon: UserMinus, title: 'A porta giratória', text: 'Vaga aberta, currículo, entrevista, semanas de treinamento. Quando a pessoa pega o jeito, pede para sair e leva o que aprendeu.' },
  { icon: UserX, title: 'O colaborador que não veste a camisa', text: 'Na correria, manda "bom dia, segue a tabela" e deixa o seu cliente se virar.' },
  { icon: Swords, title: 'O concorrente', text: 'Ele não precisa ser melhor que você. Só precisa responder primeiro.' },
];

// Até onde os Avatares chegam. `plan` segue o catálogo de planos.
const REACH = [
  { icon: RotateCcw, area: 'Resgate da base', who: 'Carolina', photo: '/landing/avatar-carolina.webp', plan: 'A partir do Gold', text: 'Do dia 30 ao 180, volta em quem você já pagou para trazer e deixou esfriar.' },
  { icon: HeartHandshake, area: 'Pós-venda e recompra', who: 'Rafaela', photo: '/landing/avatar-rafaela.webp', plan: 'A partir do Gold', text: 'Cuida de quem comprou, pede avaliação e indicação e oferece o próximo passo. Cliente satisfeito vira venda de novo.' },
  { icon: BarChart3, area: 'Gestão', who: 'Fiore', plan: 'A partir do Gold', text: 'É o gerente de IA: relatórios, alertas e gargalos no seu WhatsApp. No Black, também configura o sistema com a sua aprovação.' },
];

// O Avatar como colaborador: ensina, conversa, corrige. É o que separa de um robô de menu.
const START: [string, string][] = [
  ['Você ensina como sua empresa vende', 'Produtos, preços, as perguntas de sempre, as objeções e o que pode ou não ser prometido.'],
  ['Você conversa com ela', 'Fala com a Luana como falaria com alguém do time. Antes de ir para o cliente, testa como um comprador difícil.'],
  ['Viu uma abordagem ruim? Mande o print', 'Diga o que não gostou e como deveria ser. A orientação entra no jeito dela de atender.'],
];

const DOUBTS: [string, string][] = [
  ['Meu cliente vai perceber que é um robô?', 'Robô de menu irrita porque não entende o que a pessoa escreveu. A Luana conversa: lê, responde o que foi perguntado e faz a próxima pergunta. Antes de ir para o cliente, você testa e julga com os próprios olhos.'],
  ['E se ela prometer o que eu não posso cumprir?', 'Quem define o que pode ser dito é você. A equipe acompanha as conversas e assume quando quiser, e o que precisar de correção vira ajuste no treinamento.'],
  ['Vou ter que mandar minha equipe embora?', 'Não é a proposta. A Luana fica com a primeira resposta, a pergunta repetida e o follow-up. As pessoas ficam com o que pede gente: negociar, resolver e fechar.'],
  ['Funciona no meu ramo?', 'Se o seu cliente chama no WhatsApp, pergunta antes de comprar e às vezes some, o problema é o mesmo. O que muda é o que ela precisa aprender sobre a sua empresa. Na conversa com a nossa equipe avaliamos o seu caso.'],
];

export default function PainPage() {
  const [open, setOpen] = useState(false);
  const talk = () => setOpen(true);
  const cta = (label = 'Quero a Luana na minha empresa') => <button type="button" className="lp-btn pg-big" onClick={talk}>{label} <ArrowRight size={19} /></button>;
  return (
    <SitePage title="Inteligência Artificial no seu negócio" path="/atendimento" description="Implemente Inteligência Artificial na sua empresa de forma profissional: Avatares de IA que atendem, qualificam e agendam pelo WhatsApp, ligados ao seu processo de venda." cta="Quero a Luana" onCta={talk} className="pg-pain">
      <section className="lp-section lp-dark pg-fold">
        <div className="lp-wrap">
          <div className="pg-pitch">
            <h1><b>Empresas que lideram</b> <b>em Inteligência Artificial</b> <span>crescem 70% mais rápido.</span></h1>
            <p><strong>Empresário, se a sua empresa ainda não está implementando IA, ela pode ficar para trás no mercado nos próximos 6 meses.</strong> A F5 implementa com você, de forma profissional, para dar lucro.</p>
            {cta('Não quero ficar para trás')}
            <small>Crescimento de receita das empresas líderes em IA frente às atrasadas. <a href="https://www.bcg.com/press/30september2025-ai-leaders-outpace-laggards-revenue-growth-cost-savings" target="_blank" rel="noopener noreferrer">Fonte: BCG, 2025</a>.</small>
          </div>
          <HeroBlocks core="F5 IA" names={['Resgate', 'Atendimento', 'Vendas', 'Gestão', 'Pós-venda']} label="A Inteligência Artificial da F5 ligada a atendimento, vendas, resgate, gestão e pós-venda" />
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="O presente e o futuro no mesmo lugar" title="Antes, quem não estava nas redes sociais não existia." accent="Hoje é assim com a Inteligência Artificial." text="Quem não usa a IA a seu favor já está para trás. Só que um negócio sério não se resolve com truque de internet: precisa de implementação de verdade, pensada para dar lucro." />
          <ul className="pg-grid is-3 pg-serious">{SERIOUS.map(({ icon: Icon, title, text }) => <li key={title}><Icon size={26} /><h3>{title}</h3><p>{text}</p></li>)}</ul>
        </div>
      </section>

      <section className="lp-section is-alt">
        <div className="lp-wrap">
          <Title eyebrow="Quem estamos procurando" title="Você não precisa investir mais em anúncio" accent="para vender mais." text="Muito provavelmente, o que falta é organização e uma visão clara de onde estão os seus gargalos." />
          <h3 className="pg-seek">Procuramos empresas que</h3>
          <ul className="pg-grid is-3 pg-fit">{FIT.map(([title, text]) => <li key={title}><Check size={22} /><h3>{title}</h3><p>{text}</p></li>)}</ul>
          <div className="pg-gaps">
            <p>Com a F5, tudo isso fica automático, na palma da sua mão, em um lugar só. Você enxerga:</p>
            <ul>{BOTTLENECKS.map(t => <li key={t}><BarChart3 size={18} />{t}</li>)}</ul>
          </div>
          <div className="lp-center">{cta('Quero vender mais')}</div>
        </div>
      </section>

      <section className="lp-section lp-dark lp-founder-sec">
        <div className="lp-wrap">
          <Title eyebrow="Eu já estive aí" title="Antes de pedir a sua confiança," accent="deixa eu contar onde eu estava." />
          <div className="lp-founder">
            <ul className="lp-collage">
              {TRIPS.map(([file, place]) => <li key={file}><img src={`/landing/yuri-${file}.webp`} alt={`Yuri Bonomo, fundador da F5 System, em ${place}`} width={600} height={800} loading="lazy" /><span>{place}</span></li>)}
            </ul>
            <div className="lp-story">
              <p>Quando minhas empresas faturavam menos, eu acompanhava a operação de um jeito simples. Ao passar da marca de R$ 1 milhão em faturamento, precisei profissionalizar o comercial: criei o pré-vendas, transformei minhas vendedoras em especialistas de fechamento e estruturei o pós-vendas. Com mais gente veio a primeira grande dor: controlar tudo isso.</p>
              <p>Eu treinava, explicava a abordagem, e nem sempre aquilo era aplicado. A média de primeira resposta não ficava abaixo de sete minutos, mesmo no expediente.</p>
              <blockquote>Meus anúncios funcionavam 24 horas por dia. Minha equipe não.</blockquote>
              <p>Foi quando começamos a criar atendentes de inteligência artificial. Passamos a atender o tempo todo e, pela minha experiência, a agendar mais do que só com pessoas. Em 2026 passei cerca de 25 dias na Europa e 18 nos Estados Unidos sem ver meu faturamento cair, com equipe estruturada e processos implantados.</p>
              <p>A F5 System nasceu para entregar essa saída a outro empresário que está onde eu estive.</p>
              <div className="lp-sign"><strong>Yuri Bonomo</strong><span>Empresário e fundador da F5 System</span></div>
              <p className="lp-note">Relato pessoal sobre a própria operação. Cada empresa tem um contexto e não há garantia de resultado igual.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="A sua jornada" title="Você abriu a empresa para ser livre." accent="Veja onde foi parar." />
          <ol className="pg-day">{DAY.map(([time, title, text]) => <li key={time}><time>{time}</time><div><strong>{title}</strong><p>{text}</p></div></li>)}</ol>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="Contra quem você está lutando" title="Todo mundo quer um pedaço." accent="Quem está do seu lado?" text="Aí você pensa em contratar para aliviar, e a luta só aumenta." />
          <ul className="pg-grid is-3 pg-villains">{VILLAINS.map(({ icon: Icon, title, text }) => <li key={title}><Icon size={24} /><h3>{title}</h3><p>{text}</p></li>)}</ul>
        </div>
      </section>

      <section className="lp-section is-alt">
        <div className="lp-wrap">
          <Title eyebrow="A conta da semana" title="A semana tem 168 horas." accent="Sua equipe cobre um quarto." />
          <div className="pg-cal">
            <h3><X size={18} /> Só com a equipe</h3>
            <ul className="is-team">{DAYS.map((d, i) => <li key={d} className={i < 5 ? 'on' : ''}><b>{d}</b>{i < 5 ? <Check size={22} /> : <X size={22} />}<span>{i < 5 ? 'Comercial' : 'Ninguém'}</span></li>)}</ul>
            <p>Uma jornada cheia cobre 44. <strong>Sobram 124 horas sem ninguém</strong>: as noites, o almoço, o sábado, o domingo. Justamente quando o seu cliente tem tempo para pesquisar e comprar.</p>
            <h3 className="is-ok"><Check size={18} /> Com a Luana, Avatar de IA</h3>
            <ul>{DAYS.map(d => <li key={d} className="on"><b>{d}</b><Check size={22} /><span>24 horas</span></li>)}</ul>
          </div>
        </div>
      </section>

      <section className="pg-shout">
        <div className="lp-wrap"><p>Você não precisa lutar sozinho. <span>A gente veio buscar você.</span></p></div>
      </section>

      <section id="luana" className="lp-section lp-dark">
        <div className="lp-wrap">
          <img className="pg-luana" src="/landing/avatar-luana.webp" alt="Luana, o Avatar de IA da F5 System" width={120} height={120} />
          <Title eyebrow="O resgate" title="Essa é a Luana." accent="Ela assume o plantão que era seu." text="Ela é o nosso Avatar de IA. Aprende como a sua empresa vende e assume a linha de frente do WhatsApp. Não é um menu de opções: ela conversa." />
          <ul className="pg-grid">
            {LUANA.map(({ icon: Icon, pain, title, text }) => <li key={title}><em>{pain}</em><Icon size={24} /><h3>{title}</h3><p>{text}</p></li>)}
          </ul>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="Até onde eles chegam" title="A Luana é o começo." accent="Os Avatares vão até o fim da jornada." text="Do resgate à recompra, cada área pode ter o seu Avatar. Colocar um para trabalhar em cima dos contatos que você já recebe e não ver retorno é quase impossível." />
          <ol className="pg-reach">
            {REACH.map(({ icon: Icon, area, who, photo, plan, text }) => (
              <li key={who}>
                {photo ? <img src={photo} alt="" width={64} height={64} loading="lazy" /> : <i><Icon size={28} /></i>}
                <div><em>{area}</em><h3>{who}</h3><p>{text}</p></div>
                <span>{plan}</span>
              </li>
            ))}
          </ol>
          <p className="pg-lead">No plano Black são até 6 Avatares sob medida, desenhados para as áreas da sua operação.</p>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="Ela trabalha como gente do seu time" title="Você orienta como um colaborador." accent="E ela melhora a cada conversa." />
          <ol className="pg-steps is-light">{START.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol>
          <p className="pg-lead">Gente orientada costuma errar de novo. Com o Avatar, o erro corrigido uma vez muito provavelmente foi o último daquele tipo.</p>
        </div>
      </section>

      <section className="lp-section is-alt">
        <div className="lp-wrap">
          <Title eyebrow="O que você deve estar pensando" title="Pode perguntar." accent="A gente responde." />
          <div className="pg-faq">{DOUBTS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
      </section>

      <section className="lp-section lp-dark pg-ask">
        <div className="lp-wrap">
          <h2>Hoje à noite alguém vai chamar a sua empresa. <span>Que essa pessoa não fique esperando.</span></h2>
          <p>Conte como é o seu atendimento hoje. A conversa com a nossa equipe já começa no seu caso, não em uma apresentação pronta.</p>
          {cta('Quero parar de perder cliente')}
        </div>
      </section>

      <LeadChat open={open} onClose={() => setOpen(false)} intent="LP do empresário" />
    </SitePage>
  );
}
