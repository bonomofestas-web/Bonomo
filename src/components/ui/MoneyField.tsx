import React, { useState } from 'react';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Aceita "1.234,56", "1234.56", "R$ 1.234" e devolve o número (ou null se vazio/ inválido). */
export const parseMoney = (s: string): number | null => {
  const t = s.replace(/[^\d,.-]/g, '');
  if (!t) return null;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** Campo de dinheiro (R$): mostra formatado; ao editar aceita vírgula ou ponto; grava o número ao sair do campo. */
export const MoneyField: React.FC<{ value: unknown; onCommit: (v: number | null) => void; disabled?: boolean; style?: React.CSSProperties; placeholder?: string; 'aria-label'?: string }> = ({ value, onCommit, disabled, style, placeholder, ...rest }) => {
  const num = typeof value === 'number' ? value : value === '' || value === null || value === undefined ? null : parseMoney(String(value));
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      style={style}
      disabled={disabled}
      inputMode="decimal"
      placeholder={placeholder || 'R$ 0,00'}
      value={draft ?? (num === null ? '' : brl(num))}
      onFocus={() => setDraft(num === null ? '' : String(num).replace('.', ','))}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => { const next = draft === null ? num : parseMoney(draft); setDraft(null); if (next !== num) onCommit(next); }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
};
