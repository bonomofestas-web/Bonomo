import React, { useState } from 'react';
import { ArrowRight, Bot, Building2, CalendarClock, LayoutTemplate, Check, Contact, Lock, MessageCircle, MessagesSquare, Sparkles, Target, Users, X } from 'lucide-react';
import { CAPACITY, PLANS, type Agent, type Billing, type Plan } from './plans';
import './pricing.css';

export const BillingSwitch: React.FC<{ value: Billing; onChange: (v: Billing) => void }> = ({ value, onChange }) => (
  <div className="pr-switch" role="group" aria-label="Forma de pagamento">
    <button type="button" className={value === 'mensal' ? 'is-on' : ''} aria-pressed={value === 'mensal'} onClick={() => onChange('mensal')}>Mensal</button>
    <button type="button" className={value === 'anual' ? 'is-on' : ''} aria-pressed={value === 'anual'} onClick={() => onChange('anual')}>Anual <small>12x sem juros</small></button>
  </div>
);

export const Price: React.FC<{ plan: Plan; billing: Billing }> = ({ plan, billing }) => (
  <div className="pr-price">
    <span className="pr-when">{billing === 'mensal' ? 'Nos 3 primeiros meses' : 'Plano anual no cartão'}</span>
    <strong>
      <i>{billing === 'mensal' ? 'R$' : '12x R$'}</i>
      {billing === 'mensal' ? plan.monthly : plan.annual}
      {billing === 'mensal' && <em>/mês</em>}
    </strong>
    <span className="pr-after">{billing === 'mensal' ? `Depois, R$ ${plan.regular}/mês` : `Total de R$ ${plan.annualTotal}`}</span>
    <span className="pr-setup">{billing === 'mensal' ? plan.setup : plan.id === 'silver' ? plan.setup : 'Implementação grátis'}</span>
    {billing === 'anual' && <span className="pr-save">Economia de R$ {plan.saving} no 1º ano</span>}
  </div>
);

const CAPACITY_ICONS = [CalendarClock, Building2, LayoutTemplate, MessageCircle, Users, Contact, Target, MessagesSquare];

const AgentRow: React.FC<{ agent: Agent }> = ({ agent }) => (
  <li className={[agent.many && 'is-many', agent.locked && 'is-locked'].filter(Boolean).join(' ') || undefined}>
    {agent.many
      ? <span className="pr-stack" aria-hidden="true">{Array.from({ length: agent.many }, (_, i) => <i key={i} className="pr-ava">{agent.locked ? <Lock size={14} /> : <Bot size={15} />}</i>)}</span>
      : agent.photo
        ? <img className="pr-ava" src={agent.photo} alt="" width={46} height={46} loading="lazy" />
        : <i className="pr-ava is-fiore" aria-hidden="true"><Sparkles size={18} /></i>}
    <span><b>{agent.name}</b><small>{agent.role}</small></span>
  </li>
);

export const PlanCards: React.FC<{ billing: Billing; onPick: (plan: Plan) => void }> = ({ billing, onPick }) => (
  <div className="pr-cards">
    {PLANS.map(plan => (
      <article key={plan.id} className={`pr-card is-${plan.id}${plan.featured ? ' is-featured' : ''}`}>
        {plan.featured && <span className="pr-badge">Mais escolhido</span>}
        <header><h3>{plan.name}</h3><p>{plan.tagline}</p></header>
        <Price plan={plan} billing={billing} />
        <button type="button" className={plan.featured ? 'lp-btn pr-pick' : 'lp-btn pr-pick is-outline'} onClick={() => onPick(plan)}>Quero o {plan.name} <ArrowRight size={16} /></button>
        <div className="pr-block">
          <span className="pr-label">Seu time de IA</span>
          <ul className="pr-team">{plan.team.map(a => <AgentRow key={a.name} agent={a} />)}</ul>
        </div>
        <div className="pr-block">
          <span className="pr-label">Capacidade</span>
          <dl className="pr-specs">
            {CAPACITY.map((label, i) => {
              const Icon = CAPACITY_ICONS[i];
              return <div key={label}><dt><Icon size={15} /> {label}</dt><dd>{plan.capacity[i]}</dd></div>;
            })}
          </dl>
        </div>
        <div className="pr-block">
          <span className="pr-label">{plan.includes}</span>
          <ul className="pr-list">
            {plan.highlights.map(x => <li key={x}><Check size={16} /> {x}</li>)}
            {plan.missing.map(x => <li key={x} className="is-missing"><X size={16} strokeWidth={3} aria-label="Não incluso:" /> {x}</li>)}
          </ul>
        </div>
      </article>
    ))}
  </div>
);

// Janelas do acompanhamento: no Silver a Luana trabalha só os 3 primeiros dias; no Gold e no Black ela vai até o 30 e a Carolina até o 180
const PHASES = [
  { id: 'janela', who: 'luana', name: 'Luana', days: 'Primeiros 3 dias', plans: 'Silver, Gold e Black', items: ['Atende 24 horas', 'Recupera o lead nas primeiras 72 horas', 'Aproveita a janela mais quente'] },
  { id: 'mes', who: 'luana', name: 'Luana', days: 'Do dia 3 ao 30', plans: 'Gold e Black', items: ['Segue com o mesmo lead', 'Recuperação e novas tentativas', 'Trabalha a decisão até o dia 30'] },
  { id: 'base', who: 'carolina', name: 'Carolina', days: 'Do dia 30 ao 180', plans: 'Gold e Black', items: ['Assume quem ainda não fechou', 'Mantém o contato até o dia 180', 'Devolve à Luana quem reativar'] },
];

export const Journey: React.FC = () => (
  <div className="pr-journey">
    <h3>Cada lead acompanhado por até <span>180 dias.</span></h3>
    <p>Cada Avatar cuida de uma janela, para a operação não sobrecarregar.</p>
    <ol className="pr-line">
      {PHASES.map(p => (
        <li key={p.id} className={`is-${p.id}`}>
          <header><img src={`/landing/avatar-${p.who}.webp`} alt="" width={46} height={46} loading="lazy" /><span><b>{p.name}</b><small>{p.days}</small></span></header>
          <i aria-hidden="true" />
          <em>{p.plans}</em>
          <ul>{p.items.map(x => <li key={x}>{x}</li>)}</ul>
        </li>
      ))}
    </ol>
  </div>
);

export const PricingSection: React.FC<{ onPick: (plan: Plan) => void }> = ({ onPick }) => {
  const [billing, setBilling] = useState<Billing>('mensal');
  return (
    <section id="planos" className="lp-section lp-dark pr-section">
      <div className="lp-wrap">
        <header className="lp-head">
          <span className="lp-eyebrow">Planos</span>
          <h2>Escolha o seu <span>próximo nível.</span></h2>
          <p>Menos que uma contratação, com atendimento que não tira folga.</p>
        </header>
        <BillingSwitch value={billing} onChange={setBilling} />
        <PlanCards billing={billing} onPick={onPick} />
        <Journey />
        <div className="lp-center"><a className="lp-btn is-ghost" href="/planos">Comparar tudo o que cada plano entrega <ArrowRight size={16} /></a></div>
      </div>
    </section>
  );
};
