import React from 'react';

/**
 * Container inline para ações primárias dentro do cabeçalho/toolbar da própria seção.
 */
export const HeaderActions: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      {children}
    </div>
  );
};

/** Botão primário padrão do cabeçalho (fundo escuro). */
export const headerPrimaryButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 14px',
  borderRadius: '10px',
  border: 'none',
  background: 'var(--adm-accent, var(--brand, #14A9D7))',
  color: 'var(--brand-on, #fff)',
  fontSize: '0.80rem',
  fontWeight: 700,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};
