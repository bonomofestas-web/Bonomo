import React, { useState } from 'react';
import { Building2, Users } from 'lucide-react';
import { AdminVenuesView } from './AdminVenuesView';
import { AdminCollaboratorsView } from './AdminCollaboratorsView';

type SystemSection = 'unidades' | 'colaboradores';

interface AdminSystemSettingsViewProps {
  initialSection?: SystemSection;
  onNavigateTab?: (tab: string) => void;
  onNavigateToFunnel?: (funnelId: string) => void;
}

const SECTIONS: Array<{ id: SystemSection; label: string; description: string; icon: React.ReactNode }> = [
  { id: 'unidades', label: 'Unidades', description: 'Casas de festa, dados de contato, metas e métricas base.', icon: <Building2 size={15} /> },
  { id: 'colaboradores', label: 'Colaboradores', description: 'Equipe, cargos, permissões e unidades de cada pessoa.', icon: <Users size={15} /> },
];

/**
 * Central de Unidades e Colaboradores.
 * As abas ficam no topo da própria página (a barra superior do portal agora é do Acesso Rápido),
 * com cores do tema, para funcionar no modo claro e no escuro.
 * O compartilhamento entre unidades fica em Minha conta (exclusivo do Master).
 */
export const AdminSystemSettingsView: React.FC<AdminSystemSettingsViewProps> = ({
  initialSection = 'unidades',
  onNavigateTab,
  onNavigateToFunnel,
}) => {
  const [activeSection, setActiveSection] = useState<SystemSection>(initialSection);
  const current = SECTIONS.find(s => s.id === activeSection) || SECTIONS[0];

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
          <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Unidades e equipe</h1>
          <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{current.description}</p>
        </div>
        <div role="tablist" style={{ display: 'flex', gap: '4px' }}>
          {SECTIONS.map(s => {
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
        {activeSection === 'unidades' ? (
          <AdminVenuesView onNavigateToFunnel={onNavigateToFunnel} />
        ) : (
          <AdminCollaboratorsView onNavigateTab={onNavigateTab as any} />
        )}
      </div>
    </div>
  );
};
