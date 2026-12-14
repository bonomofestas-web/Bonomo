import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { conversion, coverage, funnel, growth, money, num, parseNumber, payback, signed } from './calc';

const DISCLAIMER = 'Simulação ilustrativa. Resultados dependem de demanda, conversão, capacidade operacional, ticket e execução. Não constitui garantia de faturamento.';
const INVALID = 'Preencha todos os campos com valores válidos para ver a simulação.';

function useForm<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  return {
    values,
    set: (key: keyof T) => (value: string) => setValues(v => ({ ...v, [key]: value })),
    n: (key: keyof T) => parseNumber(values[key]),
    reset: () => setValues(initial),
  };
}

const Field: React.FC<{ label: string; value: string; onChange: (v: string) => void; suffix?: string; prefix?: string; disabled?: boolean }> = ({ label, value, onChange, suffix, prefix, disabled }) => (
  <label className="lp-field">
    <span>{label}</span>
    <div className="lp-input">
      {prefix && <em>{prefix}</em>}
      <input inputMode="decimal" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />
      {suffix && <em>{suffix}</em>}
    </div>
  </label>
);

const Bars: React.FC<{ items: { label: string; value: number; text: string }[] }> = ({ items }) => {
  const max = Math.max(...items.map(i => i.value), 1);
  return (
    <div className="lp-bars">
      {items.map((i, index) => (
        <div key={i.label} className="lp-bar-row">
          <div className="lp-bar-head"><span>{i.label}</span><strong>{i.text}</strong></div>
          <div className="lp-bar-track"><div className={index ? 'lp-bar is-new' : 'lp-bar'} style={{ width: `${(i.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <div className={strong ? 'lp-stat is-strong' : 'lp-stat'}><span>{label}</span><strong>{value}</strong></div>
);

const Panel: React.FC<{ onReset: () => void; form: React.ReactNode; children: React.ReactNode; cta: string }> = ({ onReset, form, children, cta }) => (
  <div className="lp-sim">
    <div className="lp-sim-form">
      {form}
      <button type="button" className="lp-link" onClick={onReset}><RotateCcw size={14} /> Restaurar exemplo</button>
    </div>
    <div className="lp-sim-out" aria-live="polite">
      {children}
      <p className="lp-note">{DISCLAIMER}</p>
      <a className="lp-btn" href="#diagnostico">{cta}</a>
    </div>
  </div>
);

const Growth: React.FC = () => {
  const f = useForm({ revenue: '5.000.000', ticket: '10.000', percent: '20' });
  const [period, setPeriod] = useState<'mensal' | 'anual'>('anual');
  const r = growth(f.n('revenue'), f.n('ticket'), f.n('percent'), period);
  const unit = period === 'anual' ? 'ano' : 'mês';
  const otherUnit = period === 'anual' ? 'mês' : 'ano';
  return (
    <Panel
      onReset={() => { f.reset(); setPeriod('anual'); }}
      cta="Quero entender o potencial da minha empresa"
      form={<>
        <div className="lp-seg" role="group" aria-label="Período do faturamento">
          {(['mensal', 'anual'] as const).map(p => (
            <button type="button" key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>Faturamento {p}</button>
          ))}
        </div>
        <Field label={`Faturamento ${period} atual`} prefix="R$" value={f.values.revenue} onChange={f.set('revenue')} />
        <Field label="Ticket médio" prefix="R$" value={f.values.ticket} onChange={f.set('ticket')} />
        <Field label="Crescimento desejado" suffix="%" value={f.values.percent} onChange={f.set('percent')} />
        <div className="lp-chips">
          {['10', '20', '40', '50', '100'].map(p => (
            <button type="button" key={p} aria-pressed={f.values.percent === p} onClick={() => f.set('percent')(p)}>{p}%</button>
          ))}
        </div>
      </>}
    >
      {r ? <>
        <Stat strong label={`Receita adicional no cenário, por ${unit}`} value={money(r.extra)} />
        <div className="lp-stats">
          <Stat label="Vendas equivalentes hoje" value={num(r.sales)} />
          <Stat label="Vendas no cenário (meta)" value={num(r.targetSales)} />
          <Stat label="Vendas adicionais" value={num(r.extraSales)} />
          <Stat label={`Equivalente por ${otherUnit}`} value={money(r.otherProjected)} />
        </div>
        <Bars items={[
          { label: 'Hoje', value: r.projected - r.extra, text: money(r.projected - r.extra) },
          { label: 'Cenário', value: r.projected, text: money(r.projected) },
        ]} />
      </> : <p className="lp-empty">{INVALID}</p>}
    </Panel>
  );
};

const Conversion: React.FC = () => {
  const f = useForm({ leads: '100', ticket: '5.000', current: '10', target: '15' });
  const r = conversion(f.n('leads'), f.n('ticket'), f.n('current'), f.n('target'));
  return (
    <Panel
      onReset={f.reset}
      cta="Quero melhorar meu aproveitamento comercial"
      form={<>
        <Field label="Leads por mês" value={f.values.leads} onChange={f.set('leads')} />
        <Field label="Ticket médio" prefix="R$" value={f.values.ticket} onChange={f.set('ticket')} />
        <Field label="Conversão atual" suffix="%" value={f.values.current} onChange={f.set('current')} />
        <Field label="Conversão no cenário" suffix="%" value={f.values.target} onChange={f.set('target')} />
      </>}
    >
      {r ? <>
        <Stat strong label="Diferença por mês, com os mesmos leads" value={signed(r.monthlyDiff, money)} />
        <div className="lp-stats">
          <Stat label="Diferença em 12 meses" value={signed(r.yearlyDiff, money)} />
          <Stat label="Vendas por mês" value={`${num(r.sales)} para ${num(r.projectedSales)}`} />
          <Stat label="Conversão" value={`${signed(r.points, num)} p.p.`} />
          <Stat label="Variação da receita" value={r.relative === null ? 'não aplicável' : `${signed(r.relative, num)}%`} />
        </div>
        <Bars items={[
          { label: 'Receita mensal hoje', value: r.revenue, text: money(r.revenue) },
          { label: 'Receita mensal no cenário', value: r.projected, text: money(r.projected) },
        ]} />
      </> : <p className="lp-empty">{INVALID} As conversões vão de 0 a 100%.</p>}
    </Panel>
  );
};

const STEPS = [
  { key: 'appointment', label: 'De lead para agendamento' },
  { key: 'attendance', label: 'De agendamento para comparecimento' },
  { key: 'proposal', label: 'De comparecimento para proposta' },
  { key: 'contract', label: 'De proposta para contrato' },
] as const;

const Funnel: React.FC = () => {
  const f = useForm({ goal: '400.000', ticket: '10.000', appointment: '40', attendance: '50', proposal: '100', contract: '25' });
  const [off, setOff] = useState<Record<string, boolean>>({});
  const rate = (key: (typeof STEPS)[number]['key']) => (off[key] ? 100 : f.n(key));
  const r = funnel(f.n('goal'), f.n('ticket'), { appointment: rate('appointment'), attendance: rate('attendance'), proposal: rate('proposal'), contract: rate('contract') });
  return (
    <Panel
      onReset={() => { f.reset(); setOff({}); }}
      cta="Quero planejar minhas metas"
      form={<>
        <Field label="Meta de faturamento mensal" prefix="R$" value={f.values.goal} onChange={f.set('goal')} />
        <Field label="Ticket médio" prefix="R$" value={f.values.ticket} onChange={f.set('ticket')} />
        {STEPS.map(s => (
          <div key={s.key} className="lp-step-field">
            <Field label={s.label} suffix="%" disabled={off[s.key]} value={off[s.key] ? '100' : f.values[s.key]} onChange={f.set(s.key)} />
            <label className="lp-check">
              <input type="checkbox" checked={!!off[s.key]} onChange={e => setOff(o => ({ ...o, [s.key]: e.target.checked }))} />
              Não uso esta etapa
            </label>
          </div>
        ))}
        <p className="lp-note">Etapa desativada conta como 100%: todos passam direto para a seguinte.</p>
      </>}
    >
      {!r ? <p className="lp-empty">{INVALID}</p> : !r.reachable ? <p className="lp-empty">Com uma taxa em zero, a meta não é atingível sob essas hipóteses.</p> : <>
        <Stat strong label="Leads necessários no mês" value={num(r.leads)} />
        <div className="lp-funnel">
          {[['Leads', r.leads], ['Agendamentos', r.appointments], ['Comparecimentos', r.shows], ['Propostas', r.proposals], ['Contratos', r.contracts]].map(([label, value], i) => (
            <div key={label as string} style={{ width: `${100 - i * 9}%` }}><span>{label}</span><strong>{num(value as number)}</strong></div>
          ))}
        </div>
      </>}
    </Panel>
  );
};

const Coverage: React.FC = () => {
  const f = useForm({ hours: '12', days: '7' });
  const r = coverage(f.n('hours'), f.n('days'));
  return (
    <Panel
      onReset={f.reset}
      cta="Quero atender também fora do horário"
      form={<>
        <Field label="Horas de atendimento por dia" suffix="h" value={f.values.hours} onChange={f.set('hours')} />
        <Field label="Dias atendidos por semana" value={f.values.days} onChange={f.set('days')} />
      </>}
    >
      {r ? <>
        <Stat strong label="Horas por semana hoje sem atendimento" value={`${num(r.diff)} h`} />
        <Bars items={[
          { label: 'Sua cobertura semanal', value: r.current, text: `${num(r.current)} h` },
          { label: 'Cobertura potencial', value: r.total, text: `${r.total} h` },
        ]} />
        <p className="lp-note">{r.relative === null ? 'Sem horas atuais, a variação não se aplica.' : `${signed(r.relative, num)}% de disponibilidade. Disponibilidade maior não significa, por si só, faturamento maior.`}</p>
      </> : <p className="lp-empty">{INVALID} Horas de 0 a 24 e dias de 0 a 7.</p>}
    </Panel>
  );
};

const Payback: React.FC = () => {
  const f = useForm({ extra: '25.000', margin: '30', saving: '2.000', cost: '3.000', setup: '6.000' });
  const r = payback(f.n('extra'), f.n('margin'), f.n('saving'), f.n('cost'), f.n('setup'));
  return (
    <Panel
      onReset={f.reset}
      cta="Quero avaliar o meu cenário"
      form={<>
        <Field label="Receita adicional por mês" prefix="R$" value={f.values.extra} onChange={f.set('extra')} />
        <Field label="Margem de contribuição" suffix="%" value={f.values.margin} onChange={f.set('margin')} />
        <Field label="Economia operacional por mês" prefix="R$" value={f.values.saving} onChange={f.set('saving')} />
        <Field label="Custo mensal a mais" prefix="R$" value={f.values.cost} onChange={f.set('cost')} />
        <Field label="Implantação" prefix="R$" value={f.values.setup} onChange={f.set('setup')} />
        <p className="lp-note">Os valores são um exemplo matemático, não uma tabela de preços. Informe os seus, sem contar a mesma economia também na margem.</p>
      </>}
    >
      {r ? <>
        <Stat strong label="Benefício líquido estimado por mês" value={money(r.net)} />
        <div className="lp-stats">
          <Stat label="Acumulado em 12 meses" value={money(r.yearly)} />
          <Stat label="Retorno do investimento em" value={r.months === null ? 'não há retorno' : `${num(r.months)} meses`} />
          <Stat label="ROI em 12 meses" value={r.roi === null ? 'não aplicável' : `${num(r.roi)}%`} />
        </div>
      </> : <p className="lp-empty">{INVALID} A margem vai de 0 a 100%.</p>}
    </Panel>
  );
};

const TABS = [
  { id: 'crescimento', label: 'Crescimento', Component: Growth },
  { id: 'conversao', label: 'Conversão', Component: Conversion },
  { id: 'funil', label: 'Metas do funil', Component: Funnel },
  { id: 'cobertura', label: 'Cobertura', Component: Coverage },
  { id: 'retorno', label: 'Retorno', Component: Payback },
];

/** Os simuladores ficam todos montados para não perder o que a pessoa digitou ao trocar de aba. */
export const Simulators: React.FC = () => {
  const [tab, setTab] = useState(TABS[0].id);
  return (
    <>
      <div className="lp-tabs" role="tablist">
        {TABS.map(t => (
          <button type="button" role="tab" key={t.id} aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      {TABS.map(({ id, Component }) => (
        <div key={id} role="tabpanel" hidden={tab !== id}><Component /></div>
      ))}
    </>
  );
};
