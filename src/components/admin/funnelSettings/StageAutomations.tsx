import React from 'react';
import { ArrowRight, ArrowRightLeft, Bot, Building2, CalendarClock, Check, LogIn, LogOut, MessageSquareReply, Pencil, ShieldCheck, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { MultiSelect } from '../../ui';
import { renderFunnelOrStageIcon } from '../../../utils/funnelIconLibrary';
import type { CommercialFunnel, FunnelStageConfig, FunnelStageTrigger } from '../../../types/admin';
import { isServices, bySegment } from '../../../utils/segment';

export type AutomationType = 'move_to_funnel' | 'open_schedule' | 'create_post_sale_client' | 'on_reply_move' | 'activate_avatar' | 'require_enter' | 'require_leave';
export interface AutomationAgent { id: string; name: string }
export type ScheduleKind = string; // 'visit', 'tasting', 'any' ou a chave de um tipo criado pelo negócio
export interface ExtraSchedule { id: string; title: string; hint: string; color: string }

const TYPES: Record<AutomationType, { title: string; hint: string; color: string; icon: typeof CalendarClock }> = {
  open_schedule: { title: 'Agendamento', hint: 'Abre a janela para marcar data e horário', color: '#3B82F6', icon: CalendarClock },
  move_to_funnel: { title: 'Mudar de funil', hint: 'Leva o card para outro funil', color: '#8B5CF6', icon: ArrowRightLeft },
  create_post_sale_client: { title: 'Vincular ao pós-venda', hint: 'Cria o cliente no funil de pós-venda', color: '#0891B2', icon: ShieldCheck },
  on_reply_move: { title: 'Quando o cliente responder', hint: 'Move o card para outra etapa deste funil', color: '#10B981', icon: MessageSquareReply },
  activate_avatar: { title: 'Ativar avatar de IA', hint: 'Um avatar assume o atendimento e substitui o que já estava', color: '#7C3AED', icon: Bot },
  require_enter: { title: 'Exigir para entrar', hint: 'O card só entra na etapa com estes dados da ficha preenchidos', color: '#F59E0B', icon: LogIn },
  require_leave: { title: 'Exigir para sair', hint: 'O card só sai da etapa com estes dados da ficha preenchidos', color: '#EF4444', icon: LogOut },
};

const getSchedules = (extra: ExtraSchedule[] = []) => [
  { id: 'visit' as const, title: bySegment('Visita', 'Agendamento'), hint: bySegment('O cliente vem conhecer a casa', 'O cliente é atendido em data e horário marcados'), icon: Building2, color: '#3B82F6' },
  { id: 'tasting' as const, title: 'Degustação', hint: 'O cliente vem provar o cardápio', icon: UtensilsCrossed, color: '#EA580C' },
  ...extra.map(e => ({ ...e, icon: CalendarClock })),
];

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

const IconBox: React.FC<{ color: string; size?: number; children: React.ReactNode }> = ({ color, size = 34, children }) => (
  <span style={{ width: size, height: size, borderRadius: size * 0.28, background: tint(color, 14), color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
    {children}
  </span>
);

const normalizeType = (type: string): AutomationType =>
  type === 'open_schedule' || type === 'create_post_sale_client' || type === 'on_reply_move' || type === 'activate_avatar' ? type : 'move_to_funnel';

/** Título, ícone e destino de uma automação salva. */
const describe = (trigger: FunnelStageTrigger, funnels: CommercialFunnel[], ownStages: FunnelStageConfig[], extraSchedules: ExtraSchedule[] = [], agents: AutomationAgent[] = []) => {
  const type = normalizeType(trigger.type);
  if (type === 'activate_avatar') {
    const agent = agents.find(a => a.id === trigger.agentId);
    return { title: TYPES[type].title, detail: agent ? `${agent.name} assume e substitui o avatar atual` : 'Avatar não encontrado neste funil', color: TYPES[type].color, Icon: TYPES[type].icon };
  }
  if (type === 'on_reply_move') {
    const stage = ownStages.find(s => s.id === trigger.targetStageId);
    return { title: TYPES[type].title, detail: `Vai para ${stage?.name || 'etapa não encontrada'}`, color: TYPES[type].color, Icon: TYPES[type].icon };
  }
  if (type === 'open_schedule') {
    const kind = getSchedules(extraSchedules).find(s => s.id === trigger.scheduleType) || getSchedules()[0];
    return { title: `Agendar ${kind.title.toLowerCase()}`, detail: kind.hint, color: kind.color, Icon: kind.icon };
  }
  const funnel = funnels.find(f => f.id === trigger.targetFunnelId);
  const stage = funnel?.stages?.find(s => s.id === trigger.targetStageId);
  const meta = TYPES[type];
  return {
    title: meta.title,
    detail: `${funnel?.name || 'Funil não encontrado'}${stage ? `  •  ${stage.name}` : ''}${type === 'create_post_sale_client' && trigger.createContract === false ? '  •  sem contrato' : ''}`,
    color: meta.color,
    Icon: meta.icon,
  };
};

export const AutomationCard: React.FC<{
  trigger: FunnelStageTrigger;
  funnels: CommercialFunnel[];
  /** Etapas do funil que está sendo configurado. */
  ownStages: FunnelStageConfig[];
  extraSchedules?: ExtraSchedule[];
  agents?: AutomationAgent[];
  onEdit: () => void;
  onDelete: () => void;
}> = ({ trigger, funnels, ownStages, extraSchedules, agents, onEdit, onDelete }) => {
  const { title, detail, color, Icon } = describe(trigger, funnels, ownStages, extraSchedules, agents);
  const action: React.CSSProperties = { background: 'transparent', border: '1px solid var(--adm-border)', borderRadius: 7, cursor: 'pointer', width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 };
  return (
    <div style={{ border: `1px solid ${tint(color, 35)}`, borderLeft: `3px solid ${color}`, background: tint(color, 6), borderRadius: 9, padding: '9px 9px 9px 8px', display: 'flex', alignItems: 'center', gap: 9 }}>
      <IconBox color={color}><Icon size={17} /></IconBox>
      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{title}</span>
        <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{detail}</span>
      </div>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
        <button type="button" onClick={onEdit} title="Editar automação" aria-label="Editar automação" style={{ ...action, color: 'var(--adm-text-title)' }}>
          <Pencil size={12} />
        </button>
        <button type="button" onClick={onDelete} title="Apagar automação" aria-label="Apagar automação" style={{ ...action, color: '#EF4444', borderColor: 'rgba(239,68,68,0.35)' }}>
          <Trash2 size={12} />
        </button>
      </span>
    </div>
  );
};

interface AutomationModalProps {
  stage: FunnelStageConfig;
  /** Etapas do funil que está sendo configurado (destino de "quando o cliente responder"). */
  ownStages: FunnelStageConfig[];
  editing: boolean;
  /** Tipos que aparecem para esta etapa; disabled = já existe uma automação desse tipo. */
  types: { id: AutomationType; disabled: boolean }[];
  type: AutomationType;
  onPickType: (type: AutomationType) => void;
  scheduleType: ScheduleKind;
  onPickSchedule: (kind: ScheduleKind) => void;
  extraSchedules?: ExtraSchedule[];
  /** Só para 'Vincular ao pós-venda': cadastra contrato (sim) ou cria cliente ativo sem contrato (não). */
  createContract?: boolean;
  onPickCreateContract?: (value: boolean) => void;
  funnels: CommercialFunnel[];
  targetFunnels: CommercialFunnel[];
  targetFunnelId: string;
  targetStageId: string;
  onPickFunnel: (funnelId: string) => void;
  onPickStage: (stageId: string) => void;
  /** Dados da ficha que o card precisa ter (tipos 'exigir para entrar/sair'). */
  fieldOptions: Array<{ id: string; label: string }>;
  requiredKeys: string[];
  onPickKeys: (keys: string[]) => void;
  /** Avatares de IA vinculados ao funil (tipo 'ativar avatar'). */
  agents?: AutomationAgent[];
  agentId?: string;
  onPickAgent?: (id: string) => void;
  onClose: () => void;
  onSave: () => void;
}

const sectionTitle: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', margin: 0 };

const choice = (selected: boolean, color: string, disabled = false): React.CSSProperties => ({
  border: `1.5px solid ${selected ? color : 'var(--adm-border)'}`,
  background: selected ? tint(color, 9) : 'var(--adm-bg-input)',
  borderRadius: 12,
  cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.45 : 1,
  textAlign: 'left',
  position: 'relative',
});

export const AutomationModal: React.FC<AutomationModalProps> = ({
  stage, ownStages, editing, types, type, onPickType, scheduleType, onPickSchedule, extraSchedules, createContract = true, onPickCreateContract,
  funnels, targetFunnels, targetFunnelId, targetStageId, onPickFunnel, onPickStage, fieldOptions, requiredKeys, onPickKeys, agents = [], agentId = '', onPickAgent, onClose, onSave,
}) => {
  const stageColor = stage.color || '#64748B';
  const meta = TYPES[type];
  const isReply = type === 'on_reply_move';
  const isRequire = type === 'require_enter' || type === 'require_leave';
  const isAvatar = type === 'activate_avatar';
  const pickedAgent = agents.find(a => a.id === agentId);
  const needsFunnel = type !== 'open_schedule' && !isReply && !isRequire && !isAvatar;
  const replyStage = ownStages.find(s => s.id === targetStageId);
  const canSave = isAvatar ? Boolean(pickedAgent) : isRequire ? requiredKeys.length > 0 : isReply ? Boolean(replyStage) : !needsFunnel || Boolean(targetFunnelId);
  const targetFunnel = funnels.find(f => f.id === targetFunnelId);
  const targetStage = targetFunnel?.stages?.find(s => s.id === targetStageId);
  const schedule = getSchedules(extraSchedules).find(s => s.id === scheduleType) || getSchedules()[0];
  const resultColor = type === 'open_schedule' ? schedule.color : meta.color;
  const ResultIcon = type === 'open_schedule' ? schedule.icon : meta.icon;
  const result = isAvatar
    ? (pickedAgent ? `${pickedAgent.name} assume o atendimento` : 'Escolha o avatar')
    : isRequire
    ? (requiredKeys.length ? `${type === 'require_enter' ? 'Só entra' : 'Só sai'} com ${requiredKeys.length} dado(s) preenchido(s)` : 'Escolha os dados da ficha')
    : isReply
    ? (replyStage ? `Vai para ${replyStage.name}` : 'Escolha a etapa de destino')
    : type === 'open_schedule'
    ? `Abre o agendamento de ${schedule.title.toLowerCase()}`
    : !targetFunnel
      ? 'Escolha o funil de destino'
      : `${type === 'move_to_funnel' ? 'Vai para' : 'Vira cliente em'} ${targetFunnel.name}${targetStage ? `  •  ${targetStage.name}` : ''}`;

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Editar automação' : 'Nova automação'}
        onClick={e => e.stopPropagation()}
        style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, width: '100%', maxWidth: 560, maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 64px rgba(0,0,0,0.45)', overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--adm-border)' }}>
          <IconBox color={stageColor} size={40}>{renderFunnelOrStageIcon(stage.icon, 19, stageColor)}</IconBox>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{editing ? 'Editar automação' : 'Nova automação'}</h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
              {isReply ? 'Acontece quando o cliente responde e o card está em' : type === 'require_enter' ? 'Vale para o card que tenta entrar em' : type === 'require_leave' ? 'Vale para o card que tenta sair de' : 'Acontece quando um card entra em'} <strong style={{ color: 'var(--adm-text-title)' }}>{stage.name}</strong>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: 4, display: 'flex' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p style={sectionTitle}>O que fazer</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              {types.map(({ id, disabled }) => {
                const item = TYPES[id];
                const selected = id === type;
                return (
                  <button key={id} type="button" disabled={disabled} aria-pressed={selected} onClick={() => onPickType(id)}
                    style={{ ...choice(selected, item.color, disabled), padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <IconBox color={item.color} size={38}><item.icon size={19} /></IconBox>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{item.title}</span>
                      <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', lineHeight: 1.35 }}>{disabled ? 'Já configurada nesta etapa' : item.hint}</span>
                    </span>
                    {selected && <Check size={15} color={item.color} style={{ position: 'absolute', top: 10, right: 10 }} />}
                  </button>
                );
              })}
            </div>
          </div>

          {type === 'open_schedule' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={sectionTitle}>Tipo de compromisso</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
                {getSchedules(extraSchedules).filter(item => !(isServices() && item.id === 'tasting')).map(item => {
                  const selected = item.id === schedule.id;
                  return (
                    <button key={item.id} type="button" aria-pressed={selected} onClick={() => onPickSchedule(item.id)}
                      style={{ ...choice(selected, item.color), padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
                      <IconBox color={item.color} size={44}><item.icon size={22} /></IconBox>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{item.title}</span>
                        <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{item.hint}</span>
                      </span>
                      {selected && <Check size={16} color={item.color} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isAvatar && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={sectionTitle}>Avatar de IA</p>
              {agents.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Nenhum avatar vinculado a este funil. Vincule o avatar ao funil na equipe do funil e volte aqui.</p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
                  {agents.map(a => {
                    const selected = a.id === agentId;
                    return (
                      <button key={a.id} type="button" aria-pressed={selected} onClick={() => onPickAgent?.(a.id)}
                        style={{ ...choice(selected, meta.color), padding: '9px 11px', display: 'flex', alignItems: 'center', gap: 9 }}>
                        <IconBox color={meta.color} size={30}><Bot size={15} /></IconBox>
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)', flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{a.name}</span>
                        {selected && <Check size={14} color={meta.color} />}
                      </button>
                    );
                  })}
                </div>
              )}
              <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>
                Quando o card entra nesta etapa, este avatar assume o atendimento. Se já havia outro avatar no card, o escolhido aqui passa a ser o responsável. Não vale para etapas de ganho ou perdido.
              </p>
            </div>
          )}

          {isRequire && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={sectionTitle}>Dados da ficha obrigatórios</p>
              <MultiSelect label="Dados" allLabel="Nenhum" options={fieldOptions} value={requiredKeys} onChange={onPickKeys} />
              <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>
                {type === 'require_enter'
                  ? 'Enquanto algum destes dados estiver vazio, o card não consegue entrar nesta etapa. A ficha mostra o que falta.'
                  : 'Enquanto algum destes dados estiver vazio, o card não consegue sair desta etapa (ir para Perdido continua livre). A ficha mostra o que falta.'}
              </p>
            </div>
          )}

          {isReply && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={sectionTitle}>Mover para a etapa</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {ownStages.filter(st => st.id !== stage.id).map(st => {
                  const selected = st.id === targetStageId;
                  const color = st.color || '#64748B';
                  return (
                    <button key={st.id} type="button" aria-pressed={selected} onClick={() => onPickStage(st.id)}
                      style={{ ...choice(selected, color), borderRadius: 999, padding: '6px 11px', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                      {renderFunnelOrStageIcon(st.icon, 13, color)}
                      {st.name}
                    </button>
                  );
                })}
              </div>
              <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>
                Se esta etapa tem um subfunil, vale para o card em qualquer etapa interna dele. Depois de mover, o atendimento segue as regras deste funil.
              </p>
            </div>
          )}

          {needsFunnel && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={sectionTitle}>Funil de destino</p>
              {targetFunnels.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Nenhum funil disponível.</p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, maxHeight: 190, overflowY: 'auto' }}>
                  {targetFunnels.map(f => {
                    const selected = f.id === targetFunnelId;
                    return (
                      <button key={f.id} type="button" aria-pressed={selected} onClick={() => onPickFunnel(f.id)}
                        style={{ ...choice(selected, meta.color), padding: '9px 11px', display: 'flex', alignItems: 'center', gap: 9 }}>
                        <IconBox color={meta.color} size={30}>{renderFunnelOrStageIcon(f.icon, 15, meta.color, 'filter')}</IconBox>
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)', flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{f.name}</span>
                        {selected && <Check size={14} color={meta.color} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {type === 'create_post_sale_client' && (
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)' }}>
              <input type="checkbox" checked={createContract} onChange={e => onPickCreateContract?.(e.target.checked)} style={{ marginTop: 3 }} />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Cadastrar contrato</span>
                <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', lineHeight: 1.4 }}>
                  {createContract
                    ? 'A venda passa pela aprovação e vira contrato no pós-venda (como funciona hoje).'
                    : 'Sem contrato: a venda vira um cliente ativo no pós-venda, sem aprovação e sem tela de contrato. Valor, pagamento e documentos ficam no cartão do cliente.'}
                </span>
              </span>
            </label>
          )}

          {needsFunnel && Boolean(targetFunnel?.stages?.length) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={sectionTitle}>Etapa de chegada</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {targetFunnel!.stages!.map(st => {
                  const selected = st.id === targetStageId;
                  const color = st.color || '#64748B';
                  return (
                    <button key={st.id} type="button" aria-pressed={selected} onClick={() => onPickStage(st.id)}
                      style={{ ...choice(selected, color), borderRadius: 999, padding: '6px 11px', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                      {renderFunnelOrStageIcon(st.icon, 13, color)}
                      {st.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div style={{ borderTop: '1px solid var(--adm-border)', padding: '12px 20px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Resumo do que vai acontecer */}
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${tint(stageColor, 40)}`, background: tint(stageColor, 9), borderRadius: 999, padding: '5px 10px' }}>
              {renderFunnelOrStageIcon(stage.icon, 13, stageColor)}
              {stage.name}
            </span>
            <ArrowRight size={14} color="var(--adm-text-muted)" />
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${tint(resultColor, 40)}`, background: tint(resultColor, 9), borderRadius: 999, padding: '5px 10px' }}>
              <ResultIcon size={13} color={resultColor} />
              {result}
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={onClose} style={{ background: 'transparent', border: '1px solid var(--adm-border)', borderRadius: 9, color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 700, padding: '8px 16px', cursor: 'pointer' }}>
              Cancelar
            </button>
            <button type="button" disabled={!canSave} onClick={onSave} style={{ background: canSave ? 'var(--adm-accent)' : 'var(--adm-border)', border: 'none', borderRadius: 9, color: '#fff', fontSize: '0.78rem', fontWeight: 800, padding: '8px 18px', cursor: canSave ? 'pointer' : 'not-allowed' }}>
              Salvar automação
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/** Regra de dados obrigatórios da etapa (entrar ou sair), mostrada junto das automações. */
export const RequirementCard: React.FC<{ mode: 'enter' | 'leave'; labels: string[]; onEdit: () => void; onDelete: () => void }> = ({ mode, labels, onEdit, onDelete }) => {
  const meta = TYPES[mode === 'enter' ? 'require_enter' : 'require_leave'];
  const action: React.CSSProperties = { background: 'transparent', border: '1px solid var(--adm-border)', borderRadius: 7, cursor: 'pointer', width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <div style={{ border: `1px solid ${tint(meta.color, 35)}`, borderLeft: `3px solid ${meta.color}`, background: tint(meta.color, 6), borderRadius: 9, padding: '9px 9px 9px 8px', display: 'flex', alignItems: 'center', gap: 9 }}>
      <IconBox color={meta.color}><meta.icon size={17} /></IconBox>
      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{meta.title}</span>
        <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{labels.join(', ')}</span>
      </div>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
        <button type="button" onClick={onEdit} title="Editar" aria-label="Editar regra" style={{ ...action, color: 'var(--adm-text-title)' }}><Pencil size={12} /></button>
        <button type="button" onClick={onDelete} title="Apagar" aria-label="Apagar regra" style={{ ...action, color: '#EF4444', borderColor: 'rgba(239,68,68,0.35)' }}><Trash2 size={12} /></button>
      </span>
    </div>
  );
};
