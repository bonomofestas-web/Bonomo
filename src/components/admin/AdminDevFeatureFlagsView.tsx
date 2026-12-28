import React, { useState } from 'react';
import { 
  Sliders, ShieldCheck, CheckCircle2, Clock, EyeOff, 
  Crown, AlertTriangle
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import type { FeatureFlagId, FeatureFlagStatus, FeatureFlagConfig } from '../../types/admin';

export const AdminDevFeatureFlagsView: React.FC<{ embedded?: boolean }> = ({ embedded }) => {
  const { featureFlags, updateFeatureFlag, featureDescriptions, updateFeatureComingSoonMessage } = useAdminState();
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pendingChange, setPendingChange] = useState<{
    id: FeatureFlagId;
    status: FeatureFlagStatus;
    name: string;
    currentStatus: FeatureFlagStatus;
  } | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const featureDefinitions: FeatureFlagConfig[] = [
    {
      id: 'master_dashboard',
      name: 'Dashboard Executivo Master',
      description: 'Visão consolidada multinegócios, métricas globais e volume de vendas de toda a rede.',
      category: 'Administrativo',
      status: featureFlags.master_dashboard || 'active',
    },
    {
      id: 'commercial_dashboard',
      name: 'Dashboard Comercial',
      description: 'Visão detalhada de conversão de funil, leads recebidos, agendamentos e ticket médio do negócio.',
      category: 'Comercial & CRM',
      status: featureFlags.commercial_dashboard || 'active',
    },
    {
      id: 'goals',
      name: 'Metas Comerciais',
      description: 'Definição e acompanhamento de metas de vendas, contratos e faturamento por casa e colaborador.',
      category: 'Comercial & CRM',
      status: featureFlags.goals || 'active',
    },
    {
      id: 'team_presence',
      name: 'Presença ao vivo da equipe',
      description: 'Mostra quem está online e no que está trabalhando. Desligue para parar toda gravação e leitura de presença (economia de banda).',
      category: 'Administrativo',
      status: featureFlags.team_presence || 'active',
    },
    {
      id: 'whatsapp_messaging',
      name: 'Mensagens do WhatsApp (envio e recebimento)',
      description: 'Liga/desliga todo o envio e recebimento de mensagens. Desativado = pausa geral: envio bloqueado com aviso, webhook descarta mensagens e o aviso fixo aparece na tela inicial. Mensagens recebidas durante a pausa não são guardadas.',
      category: 'Atendimento',
      status: featureFlags.whatsapp_messaging || 'active',
    },
    {
      id: 'chat_local_cache',
      name: 'Cache local das conversas (navegador)',
      description: 'Guarda no navegador as últimas mensagens das conversas recentes para abrir na hora, como o WhatsApp Web. Desativar apaga o cache local e volta a carregar tudo do banco.',
      category: 'Atendimento',
      status: featureFlags.chat_local_cache || 'active',
    },
    {
      id: 'finance',
      name: 'Financeiro',
      description: 'Recebíveis, planos de pagamento e funil financeiro. Desligado em produção até o login migrar para o Supabase Auth; só a conta dev enxerga.',
      category: 'Administrativo',
      status: featureFlags.finance || 'disabled',
    },
    {
      id: 'birthday_app',
      name: 'App do aniversariante',
      description: 'App, convites, benefícios e indicações. Desativado = some do menu de todas as contas e os links públicos mostram que está pausado. Os cadastros ficam guardados.',
      category: 'Comercial & CRM',
      status: featureFlags.birthday_app || 'active',
    },
  ];

  const handleStatusChange = (id: FeatureFlagId, status: FeatureFlagStatus, name: string) => {
    updateFeatureFlag(id, status);
    const label = status === 'active' ? 'Liberado (Ativo)' : status === 'coming_soon' ? 'Em Breve' : 'Desativado (Oculto)';
    showToast(`Recurso "${name}" atualizado para: ${label}`);
  };

  const getFeatureIcon = (id: FeatureFlagId) => {
    switch (id) {
      case 'master_dashboard': return <Crown size={20} color="var(--brand, #14A9D7)" />;
      case 'commercial_dashboard': return <Sliders size={20} color="#10B981" />;
      case 'goals': return <Sliders size={20} color="#F59E0B" />;
      case 'team_presence': return <Sliders size={20} color="#10B981" />;
      default: return <Sliders size={20} color="var(--brand, #14A9D7)" />;
    }
  };

  // Counts
  const activeCount = featureDefinitions.filter(f => f.status === 'active').length;
  const comingSoonCount = featureDefinitions.filter(f => f.status === 'coming_soon').length;
  const disabledCount = featureDefinitions.filter(f => f.status === 'disabled').length;

  return (
    <div style={embedded ? undefined : { padding: '24px 28px', maxWidth: '1280px', margin: '0 auto', fontFamily: "'Poppins', sans-serif" }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #4AB7C2 100%)',
          color: 'var(--brand-on, #fff)',
          padding: '12px 20px',
          borderRadius: '14px',
          boxShadow: '0 10px 30px rgba(var(--brand-rgb, 20, 169, 215), 0.45)',
          zIndex: 99999,
          fontSize: '0.84rem',
          fontWeight: 800,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          animation: 'fadeIn 0.2s ease-out',
        }}>
          <CheckCircle2 size={16} color="#FFF" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Header */}
      <div style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
        marginBottom: '24px',
      }}>
        {!embedded && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: '14px',
            background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 20, 169, 215), 0.2) 0%, rgba(74, 183, 194, 0.1) 100%)',
            border: '1.5px solid var(--adm-accent, var(--brand, #14A9D7))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 0 20px rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
          }}>
            <Sliders size={24} color="var(--brand, #14A9D7)" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h1 style={{ fontSize: '1.5rem', fontWeight: 900, color: 'var(--adm-text-title)', margin: 0 }}>
                Painel do Desenvolvedor • Feature Flags
              </h1>
              <span style={{
                background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #4AB7C2 100%)',
                color: 'var(--brand-on, #fff)',
                fontSize: '0.66rem',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '6px',
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
              }}>
                Acesso Exclusivo Dev
              </span>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', margin: '4px 0 0 0' }}>
              Controle o ciclo de vida dos recursos em produção. Teste antes de liberar para os usuários Master e operadores.
            </p>
          </div>
        </div>
        )}

        {/* Counter Pills */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{
            background: 'rgba(34, 197, 94, 0.12)',
            border: '1px solid rgba(34, 197, 94, 0.35)',
            color: '#22C55E',
            padding: '6px 14px',
            borderRadius: '12px',
            fontSize: '0.78rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}>
            <CheckCircle2 size={14} />
            <span>{activeCount} Ativos</span>
          </div>

          <div style={{
            background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
            border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
            color: 'var(--brand, #14A9D7)',
            padding: '6px 14px',
            borderRadius: '12px',
            fontSize: '0.78rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}>
            <Clock size={14} />
            <span>{comingSoonCount} Em Breve</span>
          </div>

          <div style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#EF4444',
            padding: '6px 14px',
            borderRadius: '12px',
            fontSize: '0.78rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}>
            <EyeOff size={14} />
            <span>{disabledCount} Ocultos</span>
          </div>
        </div>
      </div>

      {/* Dev Super-Power Notice Banner */}
      <div style={{
        background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.10)',
        border: '1.5px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
        borderRadius: '18px',
        padding: '16px 20px',
        marginBottom: '24px',
        display: 'flex',
        alignItems: 'center',
        gap: '14px',
      }}>
        <ShieldCheck size={26} color="var(--brand, #14A9D7)" style={{ flexShrink: 0 }} />
        <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-body)', lineHeight: 1.5 }}>
          <strong style={{ color: 'var(--adm-accent, var(--brand, #14A9D7))' }}>Vale para todas as contas, na hora:</strong> “Desativar” esconde o recurso e “Em Breve” mostra o aviso para Master, administradores, SDRs e Closers.
        </div>
      </div>

      {/* Features Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
        gap: '16px',
      }}>
        {featureDefinitions.map(f => {
          const currentStatus = f.status;

          return (
            <div
              key={f.id}
              style={{
                background: 'var(--adm-bg-card)',
                border: `1.5px solid ${
                  currentStatus === 'active' 
                    ? 'var(--adm-border)' 
                    : currentStatus === 'coming_soon' 
                    ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.5)' 
                    : 'rgba(239, 68, 68, 0.35)'
                }`,
                borderRadius: '18px',
                padding: '20px',
                boxShadow: 'var(--adm-shadow)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '16px',
                transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
                      border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                      {getFeatureIcon(f.id)}
                    </div>
                    <div>
                      <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                        {f.name}
                      </h3>
                      <span style={{ fontSize: '0.68rem', color: 'var(--adm-accent)', fontWeight: 700, textTransform: 'uppercase' }}>
                        {f.category}
                      </span>
                    </div>
                  </div>

                  {/* Status Pill Indicator - Linha única sem quebra */}
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    padding: '3px 8px',
                    borderRadius: '6px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    background: 
                      currentStatus === 'active' ? 'rgba(34, 197, 94, 0.15)' :
                      currentStatus === 'coming_soon' ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.18)' :
                      'rgba(239, 68, 68, 0.15)',
                    color: 
                      currentStatus === 'active' ? '#22C55E' :
                      currentStatus === 'coming_soon' ? 'var(--brand, #14A9D7)' :
                      '#EF4444',
                    border: `1px solid ${
                      currentStatus === 'active' ? 'rgba(34, 197, 94, 0.4)' :
                      currentStatus === 'coming_soon' ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.4)' :
                      'rgba(239, 68, 68, 0.4)'
                    }`,
                  }}>
                    {currentStatus === 'active' ? 'Ativo' : currentStatus === 'coming_soon' ? 'Em Breve' : 'Oculto'}
                  </span>
                </div>

                <p style={{
                  fontSize: '0.78rem',
                  color: 'var(--adm-text-muted)',
                  lineHeight: 1.5,
                  margin: '12px 0 0 0',
                }}>
                  {f.description}
                </p>

                {/* Editor de Mensagem de "Em Breve" (Teaser para gerar Hype) */}
                {currentStatus === 'coming_soon' && (
                  <div style={{
                    marginTop: '12px',
                    padding: '10px 12px',
                    background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
                    borderRadius: '12px',
                  }}>
                    <label style={{ display: 'block', fontSize: '0.66rem', color: 'var(--brand, #14A9D7)', fontWeight: 800, textTransform: 'uppercase', marginBottom: '4px' }}>
                      Descrição de "Em Breve" (visível aos usuários):
                    </label>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        placeholder="Ex: Estamos preparando novidades exclusivas para seu negócio..."
                        defaultValue={featureDescriptions[f.id] || ''}
                        id={`desc-input-${f.id}`}
                        style={{
                          flex: 1,
                          background: 'var(--adm-bg-input)',
                          border: '1px solid var(--adm-border)',
                          borderRadius: '8px',
                          padding: '6px 10px',
                          fontSize: '0.74rem',
                          color: 'var(--adm-text-title)',
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const input = document.getElementById(`desc-input-${f.id}`) as HTMLInputElement;
                          if (input) {
                            updateFeatureComingSoonMessage(f.id, input.value.trim());
                            showToast(`Mensagem de "Em Breve" salva para ${f.name}!`);
                          }
                        }}
                        style={{
                          background: 'var(--adm-accent)',
                          color: 'var(--brand-on, #fff)',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '6px 12px',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        Salvar
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 3-State Toggle Segment */}
              <div style={{
                background: 'var(--adm-bg-input)',
                padding: '4px',
                borderRadius: '12px',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                gap: '4px',
                border: '1px solid var(--adm-border)',
              }}>
                {/* 1. Ativo */}
                <button
                  type="button"
                  onClick={() => {
                    if (currentStatus === 'active') return;
                    setPendingChange({ id: f.id, status: 'active', name: f.name, currentStatus });
                  }}
                  style={{
                    background: currentStatus === 'active' ? '#22C55E' : 'transparent',
                    color: currentStatus === 'active' ? '#FFFFFF' : 'var(--adm-text-muted)',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '7px 4px',
                    fontSize: '0.72rem',
                    fontWeight: currentStatus === 'active' ? 800 : 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                  title="Liberar funcionalidade para todos"
                >
                  <CheckCircle2 size={12} />
                  <span>Ativo</span>
                </button>

                {/* 2. Em Breve */}
                <button
                  type="button"
                  onClick={() => {
                    if (currentStatus === 'coming_soon') return;
                    setPendingChange({ id: f.id, status: 'coming_soon', name: f.name, currentStatus });
                  }}
                  style={{
                    background: currentStatus === 'coming_soon' ? 'var(--brand, #14A9D7)' : 'transparent',
                    color: currentStatus === 'coming_soon' ? 'var(--brand-on, #fff)' : 'var(--adm-text-muted)',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '7px 4px',
                    fontSize: '0.72rem',
                    fontWeight: currentStatus === 'coming_soon' ? 800 : 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                  title="Exibir badge 'Em Breve' e tela embaçada para os usuários"
                >
                  <Clock size={12} />
                  <span>Em Breve</span>
                </button>

                {/* 3. Desativado */}
                <button
                  type="button"
                  onClick={() => {
                    if (currentStatus === 'disabled') return;
                    setPendingChange({ id: f.id, status: 'disabled', name: f.name, currentStatus });
                  }}
                  style={{
                    background: currentStatus === 'disabled' ? '#EF4444' : 'transparent',
                    color: currentStatus === 'disabled' ? '#FFFFFF' : 'var(--adm-text-muted)',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '7px 4px',
                    fontSize: '0.72rem',
                    fontWeight: currentStatus === 'disabled' ? 800 : 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                  title="Ocultar completamente do menu e do aplicativo para todos abaixo do Dev"
                >
                  <EyeOff size={12} />
                  <span>Desativar</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── MODAL: CONFIRMAÇÃO DE ALTERAÇÃO DE RECURSO ───────────────────────── */}
      {pendingChange && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(3, 7, 18, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          zIndex: 999999,
          animation: 'fadeIn 0.15s ease-out',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            border: `1.5px solid ${
              pendingChange.status === 'disabled' ? 'rgba(239, 68, 68, 0.5)' :
              pendingChange.status === 'coming_soon' ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.5)' :
              'rgba(34, 197, 94, 0.5)'
            }`,
            borderRadius: '24px',
            maxWidth: '460px',
            width: '100%',
            padding: '28px',
            color: 'var(--adm-text-title)',
            textAlign: 'center',
            boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
            position: 'relative',
          }}>
            <div style={{
              width: '52px',
              height: '52px',
              borderRadius: '16px',
              background: 
                pendingChange.status === 'disabled' ? 'rgba(239, 68, 68, 0.15)' :
                pendingChange.status === 'coming_soon' ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)' :
                'rgba(34, 197, 94, 0.15)',
              border: `1px solid ${
                pendingChange.status === 'disabled' ? '#EF4444' :
                pendingChange.status === 'coming_soon' ? 'var(--brand, #14A9D7)' :
                '#22C55E'
              }`,
              color: 
                pendingChange.status === 'disabled' ? '#EF4444' :
                pendingChange.status === 'coming_soon' ? 'var(--brand, #14A9D7)' :
                '#22C55E',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px auto',
            }}>
              <AlertTriangle size={26} />
            </div>

            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: '0 0 8px 0', color: 'var(--adm-text-title)' }}>
              Confirmar Alteração de Recurso
            </h3>

            <p style={{ fontSize: '0.86rem', color: 'var(--adm-text-muted)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
              Você tem certeza que deseja alterar o status do recurso <strong>"{pendingChange.name}"</strong> para{' '}
              <strong style={{
                color: 
                  pendingChange.status === 'disabled' ? '#EF4444' :
                  pendingChange.status === 'coming_soon' ? 'var(--brand, #14A9D7)' :
                  '#22C55E'
              }}>
                {pendingChange.status === 'active' ? 'Ativo' : pendingChange.status === 'coming_soon' ? 'Em Breve' : 'Desativado (Oculto)'}
              </strong>?
            </p>

            <div style={{
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              borderRadius: '12px',
              padding: '10px 14px',
              fontSize: '0.74rem',
              color: 'var(--adm-text-muted)',
              marginBottom: '20px',
              textAlign: 'left',
            }}>
              A alteração será aplicada <strong>instantaneamente em tempo real</strong> para todos os usuários abaixo do Desenvolvedor no ecossistema F5 System.
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setPendingChange(null)}
                style={{
                  flex: 1,
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-title)',
                  borderRadius: '12px',
                  padding: '12px',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => {
                  handleStatusChange(pendingChange.id, pendingChange.status, pendingChange.name);
                  setPendingChange(null);
                }}
                style={{
                  flex: 1,
                  background: 
                    pendingChange.status === 'disabled' ? '#EF4444' :
                    pendingChange.status === 'coming_soon' ? 'var(--brand, #14A9D7)' :
                    '#22C55E',
                  border: 'none',
                  color: '#FFFFFF',
                  borderRadius: '12px',
                  padding: '12px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Confirmar Alteração
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
