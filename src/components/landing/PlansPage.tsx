import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Clock, X } from 'lucide-react';
import { applySeo } from '../../utils/seo';
import { CompanyFooter } from '../public/CompanyFooter';
import { BillingSwitch, Journey, PlanCards } from './Pricing';
import { LeadChat } from './LeadChat';
import { ADDONS, GROUPS, PLANS, type Billing, type Cell, type Plan } from './plans';
import './landing.css';
import './pricing.css';

const WEEKS: [string, string][] = [
  ['Semana 1', 'Diagnóstico do negócio, das regras, da equipe e do conhecimento comercial.'],
  ['Semana 2', 'Estruturação de funis, processos, metas, canais e indicadores.'],
  ['Semana 3', 'Treinamento personalizado dos Avatares e ajustes do atendimento.'],
  ['Semana 4', 'Treinamento da equipe, consolidação de dados e revisão de processos.'],
  ['Da 5ª em diante', 'Análise estratégica, correções e previsibilidade com dados reais.'],
];

const value = (cell: Cell) => {
  if (cell === true) return <span className="pr-yes"><Check size={18} aria-label="Incluso" /></span>;
  if (cell === false) return <span className="pr-no"><X size={17} strokeWidth={3} aria-label="Não incluso" /></span>;
  if (cell === 'soon') return <span className="pr-soon"><Clock size={13} /> Em breve</span>;
  return <b>{cell}</b>;
};

// Comparativo completo (/planos): público, sem login e sem acesso ao banco
export default function PlansPage() {
  const [billing, setBilling] = useState<Billing>('mensal');
  const [picked, setPicked] = useState<string | null>(null);
  const pick = (plan: Plan) => setPicked(`Interesse no plano ${plan.name} (${billing})`);

  useEffect(() => {
    applySeo({ title: 'Planos e preços do CRM com Avatar de IA | F5 System', description: 'Compare os planos Silver, Gold e Black do F5 System: CRM com Avatar de IA no WhatsApp, a partir de R$ 197 por mês nos três primeiros meses.', path: '/planos' });
    document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
  }, []);

  return (
    <div className="lp pr-page">
      <nav className="lp-nav">
        <div className="lp-wrap">
          <a href="/conheca" aria-label="F5 System, início"><img src="/f5_logo.webp" alt="F5 System" /></a>
          <a className="pr-back" href="/conheca#planos"><ArrowLeft size={16} /> Voltar ao site</a>
        </div>
      </nav>

      <main>
        <section className="lp-section lp-dark pr-section pr-top">
          <div className="lp-wrap">
            <header className="lp-head">
              <span className="lp-eyebrow">Planos e comparativo</span>
              <h1>Compare os planos <span>lado a lado.</span></h1>
              <p>Veja o que muda de um plano para o outro e escolha o do tamanho da sua operação.</p>
            </header>
            <BillingSwitch value={billing} onChange={setBilling} />
            <PlanCards billing={billing} onPick={pick} />
            <Journey />
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap">
            <div className="pr-table">
              <div className="pr-head">
                <span>Recurso</span>
                {PLANS.map(p => (
                  <button key={p.id} type="button" className={p.featured ? 'is-featured' : ''} onClick={() => pick(p)}>
                    <b>{p.name}</b><small>{billing === 'mensal' ? `R$ ${p.monthly}` : `12x R$ ${p.annual}`}</small>
                  </button>
                ))}
              </div>
              {GROUPS.map(group => (
                <section key={group.title} aria-label={group.title}>
                  <h2>{group.title}</h2>
                  {group.rows.map(([label, silver, gold, black]) => (
                    <div key={label} className="pr-row">
                      <div>{label}</div>
                      <div>{value(silver)}</div>
                      <div className="is-featured">{value(gold)}</div>
                      <div>{value(black)}</div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
            <p className="pr-note">Atendimento 24h respeita as franquias e a disponibilidade do canal. O consumo de ligações não está incluso. “Em breve” indica função prevista, ainda sem data, que não faz parte da entrega atual. A economia compara o primeiro ano no mensal, com implementação, com o plano anual.</p>
          </div>
        </section>

        <section className="lp-section is-alt">
          <div className="lp-wrap pr-extra">
            <div>
              <h2>Implantação no Gold e no Black</h2>
              <ol>{WEEKS.map(([w, t]) => <li key={w}><b>{w}</b><span>{t}</span></li>)}</ol>
              <p className="pr-note">No Silver a configuração é feita pelo próprio cliente, sem taxa. O cronograma é ajustado ao projeto.</p>
            </div>
            <div>
              <h2>Adicionais</h2>
              <ul>{ADDONS.map(([label, price]) => <li key={label}><span>{label}</span><b>{price}</b></li>)}</ul>
              <h2>Condições</h2>
              <p className="pr-note">A mensalidade regular começa no quarto mês. O anual é uma contratação de 12 meses, em até 12x sem juros no cartão. As franquias de leads e mensagens são mensais, individuais por Avatar e não transferíveis; ao atingir o limite o funcionamento segue em pausas progressivas, com as regras confirmadas na contratação. Não há garantia de faturamento ou de resultado comercial específico.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <img src="/f5_logo.webp" alt="F5 System" />
          <small><a href="/termos" style={{ color: 'inherit' }}>Termos de Uso</a><a href="/privacidade" style={{ color: 'inherit' }}>Política de Privacidade</a></small>
          <CompanyFooter className="lp-company" style={{ fontSize: '0.64rem', color: '#566074' }} />
        </div>
      </footer>
      <LeadChat open={picked !== null} intent={picked || undefined} onClose={() => setPicked(null)} />
    </div>
  );
}
