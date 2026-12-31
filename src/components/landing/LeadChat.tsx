import React from 'react';
import { ConversationForm } from '../public/ConversationForm';

// Formulário da LP: lido da origem "diagnostico" no sistema (Origens). O lead entra no CRM da F5 System.
export const LeadChat: React.FC<{ open: boolean; onClose: () => void; mode?: 'diagnostico' | 'teste'; intent?: string }> = ({ open, onClose, mode = 'diagnostico', intent }) => {
  if (!open) return null;
  return (
    <ConversationForm slug="diagnostico" overlay intent={intent || mode} onClose={onClose}
      brand={{ title: 'Equipe F5 System', subtitle: mode === 'teste' ? 'Teste gratuito da Luana' : 'Diagnóstico gratuito da sua operação', logo: '/f5_mark.webp' }} />
  );
};
