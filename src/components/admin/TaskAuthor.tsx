import React from 'react';
import { useAvatars } from '../../hooks/useAvatars';
import type { AdminTask } from '../../types/admin';

/** Quem criou a tarefa: nome discreto para pessoas, etiqueta roxa para avatares de IA. */
export const TaskAuthor: React.FC<{ task: Partial<AdminTask>; prefix?: string; style?: React.CSSProperties }> = ({ task, prefix, style }) => {
  const avatars = useAvatars();
  const avatar = avatars.find(a => a.id === task.createdById);
  const isAgent = Boolean(avatar) || task.customProperties?.createdVia === 'ai_agent';
  const name = avatar?.name || task.createdByName;
  if (!name || name === 'Sistema') return null;
  return (
    <span title={`Criada por ${name}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.66rem', fontWeight: 600, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', ...style }}>
      {prefix}
      {isAgent
        ? <span style={{ color: '#7C3AED', background: 'rgba(124,58,237,0.12)', borderRadius: 999, padding: '1px 8px', fontWeight: 800 }}>{name}</span>
        : name}
    </span>
  );
};
