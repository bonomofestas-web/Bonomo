import React from 'react';
import { ConversationForm } from '../public/ConversationForm';

// Formulário da LP: lido da origem "diagnostico" no sistema (Origens). O lead entra no CRM da F5 System.
export const LeadChat: React.FC<{ open: boolean; onClose: () => void; mode?: 'diagnostico' | 'teste' }> = ({ open, onClose, mode = 'diagnostico' }) => {
  if (!open) return null;
  return (
    <ConversationForm slug="diagnostico" overlay intent={mode} onClose={onClose}
      brand={{ title: 'Equipe F5 System', subtitle: mode === 'teste' ? 'Teste gratuito do Avatar de IA' : 'Diagnóstico gratuito da sua operação', logo: '/f5_mark.webp' }} />
  );
};
