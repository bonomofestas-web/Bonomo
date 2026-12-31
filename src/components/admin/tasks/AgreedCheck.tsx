// Follow-up combinado com o lead: marcado = ativo na esteira; desmarcado = inativo, resgate por nossa iniciativa.
// Fica em customProperties.agreedWithLead (o avatar grava o mesmo campo pelo create_task / update_task).
import React from 'react';
import { Checkbox } from '../../ui';

export const AgreedCheck: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; style?: React.CSSProperties }> =
  ({ checked, onChange, disabled, style }) => (
    <Checkbox checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} label="Combinado com o lead"
      title="Marque quando o próximo contato foi acertado junto com o lead"
      style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', ...style }} />
  );

/** Só aparece quando alguém respondeu (follow-ups antigos e automáticos ficam sem marca). */
export const AgreedChip: React.FC<{ value: unknown }> = ({ value }) => (typeof value !== 'boolean' ? null : (
  <span style={{ alignSelf: 'flex-start', display: 'inline-block', fontSize: '0.64rem', fontWeight: 800, borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap', color: value ? '#059669' : '#D97706', background: value ? 'rgba(5,150,105,0.12)' : 'rgba(217,119,6,0.12)' }}>
    {value ? 'Combinado' : 'Não combinado'}
  </span>
));
