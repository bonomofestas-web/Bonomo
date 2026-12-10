import React, { useState } from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, ChevronDown } from 'lucide-react';
import { formatMinutes } from './DashboardKpi';
import { getPacingLevel } from './PacingThermometer';
import type { CommercialDashboardData } from '../../../hooks/useCommercialDashboardData';

interface Alert { id: string; level: 'critical' | 'warning' | 'positive'; text: string }

const LEVEL_ORDER: Record<Alert['level'], number> = { critical: 0, warning: 1, positive: 2 };

export const buildAlerts = (d: CommercialDashboardData): Alert[] => {
  const out: Alert[] = [];
  const expectedPct = d.pacing.expectedPct;

  const pacing = getPacingLevel(d.pacing);
  if (pacing === 'red' || pacing === 'yellow') {
    out.push({
      id: 'pacing', level: pacing === 'red' ? 'critical' : 'warning',
      text: `Faturamento em ${d.pacing.pct ?? 0}% da meta com ${expectedPct}% do período decorrido.`,
    });
  } else if (pacing === 'green' && d.pacing.target > 0) {
    out.push({
      id: 'pacing', level: 'positive',
      text: `Faturamento em ${d.pacing.pct ?? 0}% da meta, dentro do ritmo esperado (${expectedPct}% do período).`,
    });
  }
  if (d.kpis.closings.pct !== null && d.kpis.closings.pct >= 30 && d.kpis.closings.previous >= 3) {
    out.push({
      id: 'closings-up', level: 'positive',
      text: `Contratos fechados subiram ${Math.round(d.kpis.closings.pct)}% contra o período comparado.`,
    });
  }
  if (d.deep.showRate.current !== null && d.deep.showRate.sample >= 5 && d.deep.showRate.current >= 80) {
    out.push({
      id: 'show-good', level: 'positive',
      text: `Comparecimento em ${Math.round(d.deep.showRate.current)}% dos agendamentos finalizados.`,
    });
  }

  if (d.kpis.closings.pct !== null && d.kpis.closings.pct <= -30 && d.kpis.closings.previous >= 3) {
    out.push({
      id: 'closings', level: 'warning',
      text: `Contratos fechados caíram ${Math.abs(Math.round(d.kpis.closings.pct))}% contra o período comparado.`,
    });
  }
  if (d.kpis.conversion.pct !== null && d.kpis.conversion.pct <= -20 && d.kpis.conversion.previous > 0) {
    out.push({
      id: 'conversion', level: 'warning',
      text: `Conversão lead para contrato caiu ${Math.abs(Math.round(d.kpis.conversion.pct))}% contra o período comparado.`,
    });
  }

  const { target, current } = d.kpis.response;
  if (target && current !== null && current > target * 1.5) {
    out.push({
      id: 'tma', level: 'critical',
      text: `Tempo médio de 1ª resposta (${formatMinutes(current)}) está 50% acima da meta de ${formatMinutes(target)}.`,
    });
  }

  if (d.deep.showRate.current !== null && d.deep.showRate.sample >= 5 && d.deep.showRate.current < 60) {
    out.push({
      id: 'show', level: 'warning',
      text: `Comparecimento em ${Math.round(d.deep.showRate.current)}% dos agendamentos finalizados.`,
    });
  }

  if (d.pipeline.openLeads > 0) {
    const share = (d.pipeline.stalledLeads / d.pipeline.openLeads) * 100;
    if (share >= 25) {
      out.push({
        id: 'stalled', level: share >= 50 ? 'critical' : 'warning',
        text: `${d.pipeline.stalledLeads} de ${d.pipeline.openLeads} leads abertos estão há mais de 7 dias sem interação.`,
      });
    }
  }

  if (d.closedWithoutDate > 0) {
    out.push({
      id: 'no-date', level: 'warning',
      text: `${d.closedWithoutDate} venda(s) em lead ganho sem data de fechamento: não entram em nenhum período até a data ser preenchida.`,
    });
  }

  d.collaborators.forEach(c => {
    if (c.goalPct !== null && expectedPct >= 30 && c.goalPct < expectedPct * 0.6) {
      out.push({
        id: `goal-${c.id}`, level: expectedPct >= 80 && c.goalPct < 50 ? 'critical' : 'warning',
        text: `${c.name} está em ${c.goalPct}% da meta individual com ${expectedPct}% do período decorrido.`,
      });
    }
    if (c.responseTarget && c.avgResponseMinutes !== null && c.avgResponseMinutes > c.responseTarget * 1.5) {
      out.push({
        id: `tma-${c.id}`, level: 'warning',
        text: `${c.name} responde em média em ${formatMinutes(c.avgResponseMinutes)} (meta ${formatMinutes(c.responseTarget)}).`,
      });
    }
  });

  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
};

const LEVEL_STYLE: Record<Alert['level'], { color: string; Icon: typeof AlertOctagon }> = {
  critical: { color: '#EF4444', Icon: AlertOctagon },
  warning: { color: '#F59E0B', Icon: AlertTriangle },
  positive: { color: '#10B981', Icon: CheckCircle2 },
};

const OPEN_KEY = 'f5_dash_feedback_open';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Todo o feedback do periodo em uma caixa so; abre e fecha, e a escolha fica salva no navegador. */
export const AlertsPanel: React.FC<{ data: CommercialDashboardData }> = ({ data }) => {
  const alerts = buildAlerts(data);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } });
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem(OPEN_KEY, open ? '0' : '1'); } catch { /* sem armazenamento: vale so nesta tela */ }
  };

  const count = (level: Alert['level']) => alerts.filter(a => a.level === level).length;
  const critical = count('critical');
  const warning = count('warning');
  const positive = count('positive');
  const top: Alert['level'] = critical ? 'critical' : warning ? 'warning' : 'positive';
  const { color, Icon } = LEVEL_STYLE[top];
  const summary = alerts.length === 0
    ? 'Nenhum alerta no período.'
    : [
      critical && plural(critical, 'ponto crítico', 'pontos críticos'),
      warning && plural(warning, 'ponto de atenção', 'pontos de atenção'),
      positive && plural(positive, 'ponto positivo', 'pontos positivos'),
    ].filter(Boolean).join(' · ');

  return (
    <div style={{ border: `1px solid ${color}55`, background: `${color}10`, borderRadius: '14px', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={toggle}
        disabled={alerts.length === 0}
        aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '14px 18px', textAlign: 'left',
          background: 'transparent', border: 'none', cursor: alerts.length ? 'pointer' : 'default', color: 'var(--adm-text-title)',
        }}
      >
        <Icon size={18} color={color} style={{ flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontSize: '0.9rem' }}>Feedback do período</strong>
          <span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{summary}</span>
        </span>
        {alerts.length > 0 && (
          <ChevronDown size={18} color="var(--adm-text-muted)" style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none' }} />
        )}
      </button>
      {open && alerts.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: '0 18px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {alerts.map(a => {
            const item = LEVEL_STYLE[a.level];
            return (
              <li key={a.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>
                <item.Icon size={15} color={item.color} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{a.text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
