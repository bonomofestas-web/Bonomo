import { useState } from 'react';
import { ArrowRight, CalendarCheck, Check, MessageCircle, RefreshCw, UserCheck, X } from 'lucide-react';
import { LeadChat } from './LeadChat';
import { SitePage, Title } from './SitePage';

// LP de prospecção para o empresário: primeiro a dor dele, depois a Luana (o Avatar de IA) como solução.
// Sem estatística de mercado inventada: os fatos vêm da jornada de trabalho e da história do fundador.
const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

// Conversas paradas mostradas na primeira dobra (ilustração; trocar por foto quando houver).
const WAITING: [string, string, string][] = [
  ['Mariana', 'Oi, vocês têm data para o dia 14?', '22:47'],
  ['Carlos', 'Qual o valor? Preciso fechar hoje.', '12:31'],
  ['Renata', 'Alguém pode me atender?', 'Dom'],
  ['Felipe', 'Deixa, já fechei com outra empresa.', 'Seg'],
];

const DAY: [string, string, string][] = [
  ['07:10', 'Você acorda e já abre o WhatsApp.', 'Tem mensagem de ontem à noite sem resposta. Você responde de pijama, torcendo para a pessoa ainda querer.'],
  ['12:30', 'Sua equipe foi almoçar. O cliente também.', 'Só que ele está no intervalo dele, com o celular na mão, decidindo de quem vai comprar.'],
  ['15:00', 'Você pergunta: "e aquele orçamento?"', 'A resposta é "mandei, mas ele não respondeu". Ninguém chamou de novo. Ninguém anotou para chamar.'],
  ['18:05', 'O expediente acaba. O anúncio, não.', 'O dinheiro continua saindo para trazer gente que só vai ser atendida amanhã.'],
  ['22:47', 'No sofá, com a família, o celular acende.', 'Se você responde, perde a noite. Se não responde, perde o cliente. Todo dia você escolhe o que perder.'],
  ['Domingo', 'Folga para todo mundo, menos para a sua cabeça.', 'Você sabe que tem gente esperando. E descansa mal porque sabe.'],
];

const BLIND = [
  'Quantas pessoas chamaram a sua empresa na semana passada?',
  'Quantas foram respondidas em menos de cinco minutos?',
  'Quantas receberam uma segunda mensagem depois de sumir?',
  'Das que não compraram, você sabe dizer o motivo de cada uma?',
];

const HIRING: [string, string][] = [
  ['A vaga aberta', 'Anúncio, pilha de currículo, entrevista marcada e candidato que não aparece. São semanas suas, justamente as que você não tem.'],
  ['A conta antes da venda', 'Salário, encargos, 13º, férias, transporte, refeição, comissão, computador, celular e chip. Tudo começa a correr no primeiro dia, muito antes da primeira venda.'],
  ['O treinamento', 'Você ensina o produto, o preço, a objeção, o jeito de falar. Enquanto ensina, não vende. E quem atende ainda está aprendendo com o seu cliente.'],
  ['O padrão que não fica', 'Na frente de você, segue o roteiro. Na correria, manda "bom dia, segue a tabela" e espera o cliente se virar.'],
  ['A saída', 'Quando a pessoa finalmente pega o jeito, pede para sair. Leva junto tudo o que aprendeu. E você volta para a vaga aberta.'],
  ['O que sobra', 'Mais uma pessoa para acompanhar, cobrar e cobrir nas férias. E o celular continua tocando às dez da noite, para você.'],
];

const LUANA = [
  { icon: MessageCircle, pain: 'Cliente esperando', title: 'Responde na hora', text: 'De madrugada, no almoço, no feriado. A conversa começa enquanto o interesse ainda está quente, e várias pessoas podem ser atendidas ao mesmo tempo.' },
  { icon: UserCheck, pain: 'Vendedor perdendo tempo', title: 'Pergunta e qualifica', text: 'Descobre o que a pessoa precisa, para quando e com que intenção. Registra na ficha e entrega ao seu time uma conversa pronta para negociar.' },
  { icon: CalendarCheck, pain: 'Vai e volta sem fim', title: 'Marca o próximo passo', text: 'Agenda a visita ou a reunião e avisa a equipe. O interesse vira compromisso com data, não "depois eu vejo".' },
  { icon: RefreshCw, pain: 'Orçamento esquecido', title: 'Chama quem sumiu', text: 'Retoma a conversa nas primeiras 72 horas, sem depender de alguém lembrar. Nos planos Gold e Black, segue acompanhando até o dia 30.' },
];

const VERSUS: [string, string, string][] = [
  ['Noite, fim de semana e feriado', 'Hora extra, plantão ou silêncio', 'Atendimento 24 horas'],
  ['Muitos clientes de uma vez', 'Fila', 'Conversa com todos'],
  ['O que foi ensinado', 'Vai embora com quem sai', 'Fica na sua empresa'],
  ['Follow-up', 'Depende de memória e de boa vontade', 'Faz parte do atendimento'],
  ['O que foi conversado', 'No celular de cada um', 'No histórico da empresa'],
];

const FIT = [
  'Sua empresa já saiu do começo: cliente chama todo dia',
  'Você investe em anúncio e quer retorno de cada contato',
  'Está para contratar ou terceirizar o atendimento',
  'Sua equipe não dá conta e você ainda responde fora de hora',
  'Quer padrão, follow-up e número na mão para decidir',
  'Quer voltar a cuidar da empresa, não do WhatsApp',
];

const NOT_FIT = [
  'Você ainda atende tudo sozinho no seu celular e dá conta',
  'Ainda não recebe contatos de possíveis clientes',
  'Caderno e planilha ainda resolvem o seu comercial',
  'Procura um robô de "digite 1 para vendas"',
  'Espera venda garantida sem mexer no processo',
];

const START: [string, string][] = [
  ['Você conta como sua empresa vende', 'Produtos, preços, as perguntas de sempre, as objeções e o que pode ou não ser prometido. O que hoje só existe na sua cabeça.'],
  ['Você testa antes do seu cliente', 'Conversa com a Luana como se fosse um comprador difícil. Ajusta o que precisar até soar como a sua empresa.'],
  ['Ela assume a linha de frente', 'Sua equipe acompanha as conversas, entra quando quiser e usa o tempo para negociar e fechar.'],
];

const DOUBTS: [string, string][] = [
  ['Meu cliente vai perceber que é um robô?', 'Robô de menu irrita porque não entende o que a pessoa escreveu. A Luana conversa: lê, responde o que foi perguntado e faz a próxima pergunta. Antes de ir para o cliente, você testa e julga com os próprios olhos.'],
  ['E se ela prometer o que eu não posso cumprir?', 'Quem define o que pode ser dito é você. A equipe acompanha as conversas e assume quando quiser, e o que precisar de correção vira ajuste no treinamento.'],
  ['Vou ter que mandar minha equipe embora?', 'Não é a proposta. A Luana fica com a primeira resposta, a pergunta repetida e o follow-up. As pessoas ficam com o que pede gente: negociar, resolver e fechar.'],
  ['Não tenho tempo para implantar mais um sistema.', 'É a objeção de quem mais precisa. Você vai investir um tempo no começo para ensinar o seu jeito de vender. A diferença é que ensina uma vez, e não a cada pessoa que entra.'],
  ['Funciona no meu ramo?', 'Se o seu cliente chama no WhatsApp, pergunta antes de comprar e às vezes some, o problema é o mesmo. O que muda é o que ela precisa aprender sobre a sua empresa. Na conversa com a nossa equipe avaliamos o seu caso.'],
];

export default function PainPage() {
  const [open, setOpen] = useState(false);
  const talk = () => setOpen(true);
  const cta = (label = 'Quero a Luana na minha empresa') => <button type="button" className="lp-btn pg-big" onClick={talk}>{label} <ArrowRight size={19} /></button>;
  return (
    <SitePage title="Pare de perder cliente sem resposta" path="/atendimento" description="Seu cliente chama fora do horário e fecha com o concorrente? Veja como a Luana, o Avatar de IA da F5, atende, qualifica e agenda pelo WhatsApp 24 horas." cta="Quero a Luana" onCta={talk}>
      <section className="lp-section lp-dark pg-fold">
        <div className="lp-wrap">
          <div>
            <span className="lp-eyebrow">Para o dono que ainda é o plantão da própria empresa</span>
            <h1>Seu cliente chamou às 22h47. <span>Quem respondeu foi o concorrente.</span></h1>
            <p>Você paga o anúncio, constrói o nome, faz a pessoa levantar a mão. E a venda morre no silêncio. Antes de abrir mais uma vaga, coloque a Luana para atender, qualificar e agendar 24 horas por dia, do jeito da sua empresa.</p>
            {cta('Quero parar de perder cliente')}
            <small>Preencha o formulário, fale com a nossa equipe e teste de graça.</small>
          </div>
          <figure className="pg-phone" aria-label="Exemplo de mensagens de clientes sem resposta">
            <figcaption><strong>WhatsApp da empresa</strong><em>4 sem resposta</em></figcaption>
            <ul>
              {WAITING.map(([name, text, time]) => <li key={name}><b>{name[0]}</b><div><strong>{name}</strong><span>{text}</span></div><time>{time}</time></li>)}
            </ul>
          </figure>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="Um dia qualquer" title="A empresa é sua." accent="O descanso, não." text="Você abriu o negócio para ter liberdade. Veja se este dia é parecido com o seu." />
          <ol className="pg-day">{DAY.map(([time, title, text]) => <li key={time}><time>{time}</time><div><strong>{title}</strong><p>{text}</p></div></li>)}</ol>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="O prejuízo que não aparece" title="Venda perdida não manda boleto." accent="Por isso você não vê." text="Ninguém liga para avisar que desistiu. O contato só esfria, desce na lista e some. Responda de cabeça:" />
          <ul className="pg-blind">{BLIND.map(t => <li key={t}>{t}</li>)}</ul>
          <p className="pg-lead">Se você travou em alguma, o problema não é a sua equipe ser ruim. É que a sua empresa vende no escuro.</p>
        </div>
      </section>

      <section className="lp-section is-alt">
        <div className="lp-wrap">
          <Title eyebrow="A conta da escala 5x2" title="Seu anúncio trabalha a semana inteira." accent="Sua equipe, um quarto dela." />
          <div className="pg-week">
            <div aria-label="Cinco dias com atendimento em horário comercial, dois sem ninguém">{DAYS.map((d, i) => <span key={d} className={i < 5 ? 'on' : ''}>{d}</span>)}</div>
            <p>A semana tem 168 horas. Uma jornada cheia cobre 44. <strong>Sobram 124 horas sem ninguém</strong>: as noites, o almoço, o sábado, o domingo. Justamente quando o seu cliente saiu do trabalho e tem tempo para pesquisar e comprar.</p>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="Então você pensa: vou contratar" title="E o que era para tirar peso" accent="vira mais um." />
          <ul className="pg-grid is-3">{HIRING.map(([title, text], i) => <li key={title}><b className="pg-num">{String(i + 1).padStart(2, '0')}</b><h3>{title}</h3><p>{text}</p></li>)}</ul>
        </div>
      </section>

      <section className="pg-shout">
        <div className="lp-wrap"><p>Contratar aumenta a folha no primeiro dia. <span>Não garante que o cliente das 22h47 vai ser atendido.</span></p></div>
      </section>

      <section className="lp-section is-alt">
        <div className="lp-wrap">
          <div className="pg-story">
            <img src="/landing/fundador.jpg" alt="Yuri Bonomo, fundador da F5 System" width={900} height={876} loading="lazy" />
            <div>
              <span className="lp-eyebrow">Eu já estive aí</span>
              <blockquote>Meus anúncios funcionavam 24 horas por dia. Minha equipe não.</blockquote>
              <p>Quando minhas empresas cresceram, profissionalizei o comercial: criei o pré-vendas, transformei vendedoras em especialistas de fechamento e estruturei o pós-vendas. Com mais gente, veio a dor de controlar tudo.</p>
              <p>Eu treinava, explicava a abordagem, e nem sempre aquilo era aplicado. A média de primeira resposta não ficava abaixo de sete minutos, mesmo no expediente.</p>
              <p>Foi por isso que começamos a criar atendentes de inteligência artificial. Não para vender tecnologia: para resolver o meu problema.</p>
              <p><strong>Yuri Bonomo</strong>, empresário e fundador da F5 System</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-dark pg-ask">
        <div className="lp-wrap">
          <h2>Se nada mudar, quem vai responder o seu cliente <span>hoje à noite?</span></h2>
          {cta()}
        </div>
      </section>

      <section id="luana" className="lp-section lp-dark">
        <div className="lp-wrap">
          <img className="pg-luana" src="/landing/avatar-luana.webp" alt="Luana, o Avatar de IA da F5 System" width={120} height={120} />
          <Title eyebrow="Existe outra saída" title="Essa é a Luana." accent="O seu plantão que não cansa." text="Ela é o nosso Avatar de IA. Aprende como a sua empresa vende e assume a linha de frente do WhatsApp. Não é um menu de opções: ela conversa." />
          <ul className="pg-grid">
            {LUANA.map(({ icon: Icon, pain, title, text }) => <li key={title}><em>{pain}</em><Icon size={24} /><h3>{title}</h3><p>{text}</p></li>)}
          </ul>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="Antes de decidir" title="Mais uma vaga" accent="ou a Luana na frente?" />
          <table className="pg-versus">
            <thead><tr><th scope="col"><span className="pg-sr">Situação</span></th><th scope="col">Só contratando</th><th scope="col">Com a Luana</th></tr></thead>
            <tbody>{VERSUS.map(([what, hire, luana]) => <tr key={what}><th scope="row">{what}</th><td data-label="Só contratando">{hire}</td><td data-label="Com a Luana">{luana}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className="lp-section is-alt">
        <div className="lp-wrap">
          <Title eyebrow="Seja sincero" title="Para quem é o Avatar de IA" accent="e para quem não é." />
          <div className="pg-fit">
            <div><h3>É para você se</h3><ul>{FIT.map(t => <li key={t}><Check size={17} />{t}</li>)}</ul></div>
            <div className="is-no"><h3>Não é para você se</h3><ul>{NOT_FIT.map(t => <li key={t}><X size={17} />{t}</li>)}</ul></div>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <Title eyebrow="Como começa" title="Você ensina uma vez." accent="Ela repete com padrão." />
          <ol className="pg-steps is-light">{START.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol>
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
