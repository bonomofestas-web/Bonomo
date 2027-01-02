import React from 'react';
import { useAdminState } from '../../../context/AdminStateContext';
import { useAvatars } from '../../../hooks/useAvatars';
import { SafeAvatar } from '../SafeAvatar';

/** Quem criou ou editou: foto, nome e data embaixo. Avatar de IA leva a marca "IA". */
export const CatalogPerson: React.FC<{ label: string; id?: string | null; name?: string | null; at?: string | null }> = ({ label, id, name, at }) => {
  const { allCollaborators } = useAdminState();
  const avatars = useAvatars();
  const ai = avatars.find(a => a.id === id);
  const who = ai?.name || name || 'Sem registro';
  const photo = ai?.avatarUrl || allCollaborators.find(c => c.id === id)?.avatarUrl;
  const date = at ? new Date(at) : null;
  return (
    <span className="pc-person">
      <span className="pc-person-label">{label}</span>
      <span className="pc-person-row">
        <SafeAvatar src={photo} name={who} size={30} />
        <span className="pc-person-text">
          <span className="pc-person-name">{who}{ai && <span className="pc-ia">IA</span>}</span>
          {date && <span className="pc-muted">{date.toLocaleDateString('pt-BR')} às {date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
        </span>
      </span>
    </span>
  );
};
