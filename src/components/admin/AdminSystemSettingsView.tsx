import React, { useState } from 'react';
import { Archive, Building2, Phone, Sparkles, Users, Bot, Wrench } from 'lucide-react';
import { ArchivedPanel } from './ArchivedPanel';
import { CallSettingsPanel } from './calls/CallSettingsPanel';
import { FioreSettingsPanel } from './fiore/FioreSettingsPanel';
import { AdminVenuesView } from './AdminVenuesView';
import { AdminCollaboratorsView } from './AdminCollaboratorsView';
import { AdminAiAgentsPanel } from './AdminAiAgentsPanel';
import { bySegment } from '../../utils/segment';
import { isModuleEnabled } from '../../utils/entitlements';
import { useAdminState } from '../../context/AdminStateContext';

type SystemSection = 'unidades' | 'colaboradores' | 'agentes' | 'agentes_sistema' | 'assistente' | 'ligacoes' | 'arquivados';

interface AdminSystemSettingsViewProps {
  initialSection?: SystemSection;
  onNavigateTab?: (tab: string) => void;
  onNavigateToFunnel?: (funnelId: string) => void;
  onOpenLead?: (leadId: string, where: 'chat' | 'card') => void;
}

const SECTIONS: Array<{ id: SystemSection; label: string; description: string; icon: React.ReactNode }> = [
  { id: 'unidades', label: 'Negócios', get description() { return bySegment('Seus negócios, dados de contato, metas e métricas base.', 'Seus negócios, dados de contato, metas e métricas base.'); }, icon: <Building2 size={15} /> },
  { id: 'colaboradores', label: 'Colaboradores', description: 'Equipe, cargos, permissões e negócios de cada pessoa.', icon: <Users size={15} /> },
  { id: 'agentes', label: 'Avatares', description: 'Avatares de IA da equipe: converse, acompanhe a esteira e escolha onde cada um atua.', icon: <Bot size={15} /> },
  { id: 'agentes_sistema', label: 'Agentes', description: 'Agentes do sistema (resumir, transcrever...): fornecidos e configurados pela equipe do F5.', icon: <Wrench size={15} /> },
  { id: 'ligacoes', label: 'Ligações', description: 'Gravação das ligações pelo F5: quanto tempo guardar e aviso ao contato.', icon: <Phone size={15} /> },
  { id: 'assistente', label: 'Fiore', description: 'Pessoas com acesso ao Fiore, vínculos e histórico das conversas.', icon: <Sparkles size={15} /> },
  { id: 'arquivados', label: 'Arquivados', description: 'Leads e funis excluídos nos últimos 30 dias.', icon: <Archive size={15} /> },
];

/**
 * Central de Negócios, Colaboradores e Agentes.
 * As abas ficam no topo da própria página (a barra superior do portal agora é do Acesso Rápido),
 * com cores do tema, para funcionar no modo claro e no escuro.
 * O compartilhamento entre unidades fica em Minha conta (exclusivo do Master).
 */
export const AdminSystemSettingsView: React.FC<AdminSystemSettingsViewProps> = ({
  initialSection = 'unidades',
  onNavigateTab,
  onNavigateToFunnel,
  onOpenLead,
}) => {
  const { entitlements, currentUser } = useAdminState();
  const canRestore = ['master', 'diretor', 'diretoria', 'gerencia'].includes(currentUser?.role || '');
  // Módulo desligado na Gestão: a aba some junto com tudo o que é dele
  const MODULE_OF: Partial<Record<SystemSection, string>> = { agentes: 'agentes', agentes_sistema: 'agentes', ligacoes: 'ligacoes', assistente: 'assistente' };
  const sections = SECTIONS.filter(s => (s.id !== 'arquivados' || canRestore) && (!MODULE_OF[s.id] || isModuleEnabled(entitlements, MODULE_OF[s.id]!)));
  const [activeSection, setActiveSection] = useState<SystemSection>(initialSection);
  const current = sections.find(s => s.id === activeSection) || sections[0];

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      minHeight: 0,
      width: '100%',
      background: 'var(--adm-bg-app, #0F172A)',
      overflow: 'hidden',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: '16px',
        flexWrap: 'wrap',
        padding: '20px 32px 0',
        borderBottom: '1px solid var(--adm-border)',
        flexShrink: 0,
      }}>
        <div style={{ paddingBottom: '14px' }}>
          <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Configurações</h1>
          <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{current.description}</p>
        </div>
        <div role="tablist" style={{ display: 'flex', gap: '4px' }}>
          {sections.map(s => {
            const active = s.id === activeSection;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSection(s.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 16px',
                  border: 'none',
                  borderBottom: active ? '2px solid var(--adm-accent)' : '2px solid transparent',
                  marginBottom: '-1px',
                  background: 'transparent',
                  color: active ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                  fontSize: '0.84rem',
                  fontWeight: active ? 800 : 700,
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  transition: 'color 0.15s ease, border-color 0.15s ease',
                }}
              >
                {s.icon}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {current.id === 'unidades' ? (
          <AdminVenuesView onNavigateToFunnel={onNavigateToFunnel} />
        ) : current.id === 'colaboradores' ? (
          <AdminCollaboratorsView onNavigateTab={onNavigateTab as any} />
        ) : current.id === 'ligacoes' ? (
          <CallSettingsPanel />
        ) : current.id === 'arquivados' ? (
          <ArchivedPanel />
        ) : current.id === 'assistente' ? (
          <FioreSettingsPanel />
        ) : (
          <div style={{ padding: '24px 32px 60px', width: '100%', boxSizing: 'border-box' }}>
            <AdminAiAgentsPanel onOpenLead={onOpenLead} mode={current.id === 'agentes_sistema' ? 'agent' : 'avatar'} />
          </div>
        )}
      </div>
    </div>
  );
};
