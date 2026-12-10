import React from 'react';

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Resumo do topo do funil: quantidade à esquerda, fechamentos e faturamento à direita, sobre o que está na tela. */
export const FunnelSummaryBar: React.FC<{ count: number; noun: [string, string]; closings: number; revenue: number }> = ({ count, noun, closings, revenue }) => (
  <div style={{
    display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '4px 16px',
    padding: '6px 16px', borderBottom: '1px solid var(--adm-border)', fontSize: '0.78rem', color: 'var(--adm-text-muted)',
    fontVariantNumeric: 'tabular-nums', flexShrink: 0,
  }}>
    <span><strong style={{ color: 'var(--adm-text-title)' }}>{count.toLocaleString('pt-BR')}</strong> {count === 1 ? noun[0] : noun[1]}</span>
    <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: '16px' }}>
      <span>Fechamentos <strong style={{ color: 'var(--adm-text-title)' }}>{closings.toLocaleString('pt-BR')}</strong></span>
      <span>Faturamento <strong style={{ color: '#10B981' }}>{money(revenue)}</strong></span>
    </span>
  </div>
);
