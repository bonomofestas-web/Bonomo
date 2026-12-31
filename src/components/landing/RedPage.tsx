import { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, Bot, Check, GraduationCap, MessagesSquare, RefreshCw, Users, Workflow, X } from 'lucide-react';
import { ConversationForm } from '../public/ConversationForm';
import { SitePage, Title } from './SitePage';

// Conteúdo da apresentação comercial F5 RED. Condições de remuneração NÃO aparecem no site.
const INCLUDED = [
  { icon: Bot, title: 'Avatares ilimitados', text: 'A Luana, nosso Avatar de IA, e quantos mais a sua operação pedir, cada um treinado para a sua função.' },
  { icon: MessagesSquare, title: 'Leads e mensagens ilimitados', text: 'Atendimento digital em escala, 24 horas, respeitando a disponibilidade dos canais.' },
  { icon: Users, title: 'Usuários ilimitados', text: 'Sua equipe trabalha dentro de uma operação centralizada.' },
  { icon: Workflow, title: 'Funis e processos', text: 'Esteiras personalizadas, tarefas, histórico e organização dos atendimentos.' },
  { icon: RefreshCw, title: 'Follow-ups e resgate', text: 'Recuperação de oportunidades e retomada da base comercial.' },
  { icon: BarChart3, title: 'Fiore e dados', text: 'Relatórios, indicadores, gargalos e apoio às decisões do empresário.' },
  { icon: GraduationCap, title: 'Treinamento contínuo', text: 'Ajustes da Luana e dos demais Avatares conforme o conhecimento e as diretrizes do negócio.' },
  { icon: Check, title: 'Gestão diária', text: 'A equipe F5 acompanha os dados, o atendimento e a performance.' },
];

const FREE = ['Investimento inicial', 'Mensalidade obrigatória', 'Taxa de implementação', 'Carência'];

const HOW: [string, string][] = [
  ['Diagnóstico', 'Entendemos seu negócio, produtos, atendimento, equipe, funis e objetivos.'],
  ['Implementação', 'Organizamos canais, indicadores e processos. Treinamos a Luana conforme as regras da empresa.'],
  ['Operação ativa', 'Atendimento de novos leads, qualificação, follow-ups, recuperação da base e venda, junto com a equipe humana.'],
  ['Acompanhamento diário', 'Analisamos dados, propomos correções, aprimoramos a Luana e identificamos oportunidades.'],
  ['Decisões em conjunto', 'A F5 recomenda e executa campanhas de resgate e ofertas dentro dos limites que você aprovar.'],
];

const DUTIES = [
  { title: 'Centralização das vendas', text: 'Todo o atendimento comercial fica no F5 System. Sua equipe continua atuando junto com a Luana.' },
  { title: 'Transparência de dados', text: 'A F5 precisa dos indicadores comerciais e do acesso aos contratos fechados para validar as vendas e a participação.' },
  { title: 'Investimento em marketing', text: 'O tráfego pago, seus produtos, a estrutura e a capacidade de entrega continuam por sua conta.' },
  { title: 'Execução alinhada', text: 'As decisões estratégicas são suas. A F5 pode suspender ou encerrar uma parceria inviável ou que descumpra responsabilidades.' },
];

const SELECTION: [string, string][] = [
  ['Candidatura', 'Você aceita o termo, cadastra a empresa e responde às oito perguntas.'],
  ['Fila de espera', 'Os dados entram no processo de avaliação da F5.'],
  ['Pré-seleção', 'Nossa equipe avalia o potencial, a estrutura e a viabilidade comercial.'],
  ['Reunião exclusiva', 'Empresas pré-selecionadas são convidadas para conhecer as condições da parceria.'],
  ['Aprovação e entrada', 'A operação é implementada após o alinhamento, conforme a disponibilidade de vagas.'],
];

// /red: parceria por performance, só para empresas selecionadas
export default function RedPage() {
  const [step, setStep] = useState<'' | 'termo' | 'form'>('');
  const [agreed, setAgreed] = useState(false);
  const apply = () => setStep('termo');
  const cta = <button type="button" className="lp-btn rd-cta" onClick={apply}>Quero ser avaliado <ArrowRight size={19} /></button>;

  useEffect(() => {
    if (step !== 'termo') return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setStep(''); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = before; window.removeEventListener('keydown', onKey); };
  }, [step]);

  return (
    <SitePage title="F5 RED, parceria por seleção" path="/red" description="Parceria comercial para empresas selecionadas: a F5 investe em tecnologia, implementação e gestão, e a remuneração vem das vendas. Candidate-se." className="pg-red" cta="Candidatar" onCta={apply}>
      <section className="lp-section lp-dark rd-fold">
        <div className="lp-wrap">
          <div>
            <span className="rd-tag">F5 RED · Acesso restrito</span>
            <h1>Nem toda empresa <span>entra aqui.</span></h1>
            <p>No F5 RED, a F5 coloca o próprio investimento dentro do seu comercial: tecnologia, implementação e gestão. A nossa remuneração vem das vendas. Por isso, escolhemos a dedo com quem trabalhar.</p>
            {cta}
            <small>Candidatura sujeita à aprovação.</small>
          </div>
          <div className="rd-card" aria-hidden="true">
            <img src="/f5_mark.webp" alt="" />
            <strong>RED</strong>
            <span>Somente por seleção</span>
          </div>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="O privilégio" title="Seu crescimento." accent="Nosso investimento." text="Quem é selecionado não paga para começar. O que você não paga à F5:" />
          <ul className="rd-free">{FREE.map(t => <li key={t}><s>{t}</s><b>Zero</b></li>)}</ul>
          <p className="pg-note">Tráfego pago e demais custos da sua empresa continuam sob sua responsabilidade. Leads sem resposta, follow-ups esquecidos e falta de dados comprometem vendas que já estão ao seu alcance: é nelas que entramos.</p>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="O que está incluso" title="Uma operação comercial" accent="completa." />
          <ul className="pg-grid">{INCLUDED.map(({ icon: Icon, title, text }) => <li key={title}><Icon size={22} /><h3>{title}</h3><p>{text}</p></li>)}</ul>
          <p className="pg-note">Identidade visual personalizada e recursos completos. As funções avançadas do Fiore Master Creator estão sujeitas a validação. O pós-venda fica disponível no sistema; a gestão ativa e o Avatar dedicado de pós-venda não integram o lançamento.</p>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="Como funciona" title="Da implementação" accent="ao resultado." />
          <ol className="pg-steps">{HOW.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol>
          <p className="pg-note">Parceria sem carência. A continuidade depende da viabilidade e do cumprimento das responsabilidades. Se quiser sair do RED, você pode migrar para um dos planos regulares da F5.</p>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="Responsabilidades" title="O que esperamos de uma" accent="parceria." />
          <ul className="pg-grid">{DUTIES.map(d => <li key={d.title}><h3 style={{ marginTop: 0 }}>{d.title}</h3><p>{d.text}</p></li>)}</ul>
          <p className="pg-note">As condições de remuneração e eventual exclusividade regional são tratadas somente na reunião privada, após a pré-seleção. Não há promessa de faturamento.</p>
        </div>
      </section>

      <section className="lp-section lp-dark">
        <div className="lp-wrap">
          <Title eyebrow="Processo de seleção" title="Não basta" accent="querer contratar." />
          <ol className="pg-steps">{SELECTION.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol>
          <p className="pg-note">Enviar não garante aprovação. A fila de espera não representa posição garantida, prazo de resposta ou aprovação automática.</p>
        </div>
      </section>

      <section className="lp-section lp-dark rd-end">
        <div className="lp-wrap">
          <h2>Poucas empresas vão passar daqui. <span>A sua é uma delas?</span></h2>
          {cta}
        </div>
      </section>

      {step === 'termo' && (
        <div className="rd-pop" role="dialog" aria-modal="true" aria-label="Candidatura F5 RED">
          <button type="button" className="rd-x" onClick={() => setStep('')} aria-label="Fechar"><X size={20} /></button>
          <div className="pg-term">
            <span className="rd-tag">F5 RED · Candidatura</span>
            <h2>Grandes parcerias começam com <span>transparência.</span></h2>
            <p>Seus dados serão tratados com confidencialidade e usados para avaliar sua candidatura ao F5 RED. Em troca, pedimos que todas as informações sejam verdadeiras.</p>
            <label>
              <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
              <span>Li e concordo com o termo e com a <a href="/privacidade" target="_blank" rel="noopener noreferrer">Política de Privacidade</a>.</span>
            </label>
            <button type="button" className="lp-btn rd-cta" disabled={!agreed} onClick={() => setStep('form')}>Iniciar minha candidatura <ArrowRight size={19} /></button>
          </div>
        </div>
      )}

      {step === 'form' && <ConversationForm slug="red" overlay dark accent="#c01f38" consented intent="F5 RED" onClose={() => setStep('')}
        brand={{ title: 'F5 RED', subtitle: 'Candidatura sujeita à aprovação', logo: '/f5_mark.webp' }} />}
    </SitePage>
  );
}
