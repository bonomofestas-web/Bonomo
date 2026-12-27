// Cores e nomes usados nos gráficos. Situação usa cores de estado; telas, cores de categoria (sempre com nome ao lado).
import { ArrowRightLeft, Bot, CalendarCheck, CheckSquare, ClipboardList, Eye, MessageSquare, Phone, StickyNote, type LucideIcon } from 'lucide-react';
import type { ActionRow } from '../../../services/productivityService';

export const STATE = {
  work: { color: '#0ca30c', label: 'Produtivo' },
  wait: { color: '#fab219', label: 'Online sem ação (até 5 min)' },
  idle: { color: '#d03b3b', label: 'Inativo (passou de 5 min)' },
  off: { color: '#94A3B8', label: 'Offline' }
} as const;
export const CALL_COLOR = '#2a78d6';

const GROUPS = [
  { id: 'chat', label: 'Conversas', color: '#2a78d6', views: ['whatsapp', 'quick-messages', 'followups'] },
  { id: 'funnel', label: 'Funil e contatos', color: '#4a3aa7', views: ['crm', 'leads', 'contacts', 'sources', 'mql'] },
  { id: 'agenda', label: 'Agenda e tarefas', color: '#1baf7a', views: ['agenda', 'tasks', 'team-calendar', 'venue-events', 'post-sale-appointments', 'post-sale-visits-tastings'] },
  { id: 'panel', label: 'Painéis', color: '#e87ba4', views: ['home', 'dashboard', 'master-dashboard', 'venue-goals', 'my-goals', 'tv-mode'] },
  { id: 'after', label: 'Pós-venda e financeiro', color: '#eb6834', views: ['post-sale-crm', 'post-sale-clients', 'vip-journey', 'contracts', 'finance', 'finance-approval', 'finance-calendar', 'debutantes', 'surveys'] },
];
const OTHER = { id: 'other', label: 'Outras telas', color: '#898781', views: [] as string[] };
export const SCREEN_GROUPS = [...GROUPS, OTHER];
export const screenGroup = (view: string) => GROUPS.find(g => g.views.includes(view)) || OTHER;

export type ActionKind = 'message' | 'seen' | 'stage' | 'task' | 'note' | 'visit' | 'agent' | 'other';
export const KINDS: Record<ActionKind, { label: string; icon: LucideIcon; color: string }> = {
  message: { label: 'Mensagem enviada', icon: MessageSquare, color: '#2a78d6' },
  seen: { label: 'Visualizou mensagem', icon: Eye, color: '#898781' },
  stage: { label: 'Mudou de etapa', icon: ArrowRightLeft, color: '#4a3aa7' },
  task: { label: 'Tarefa', icon: CheckSquare, color: '#1baf7a' },
  note: { label: 'Anotação', icon: StickyNote, color: '#eb6834' },
  visit: { label: 'Agendamento', icon: CalendarCheck, color: '#e87ba4' },
  agent: { label: 'Agente', icon: Bot, color: '#4a3aa7' },
  other: { label: 'Outra ação', icon: ClipboardList, color: '#898781' },
};
export const CALL_ICON = Phone;

export const actionKind = (a: ActionRow): ActionKind => {
  if (a.type === 'contact') return a.title === 'Mensagem Visualizada' ? 'seen' : /enviad/i.test(a.title) ? 'message' : 'other';
  if (a.type === 'status_change') return 'stage';
  if (a.type.startsWith('task')) return 'task';
  if (/agend|visita|degusta/i.test(`${a.type} ${a.title}`)) return 'visit';
  if (a.type === 'note') return /agente/i.test(a.title) ? 'agent' : 'note';
  return 'other';
};

export const clock = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const duration = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}min`;
};
export const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
export const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
export const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '14px 16px' };
export const chip = (active: boolean): React.CSSProperties => ({
  border: '1px solid var(--adm-border)', borderRadius: 8, background: active ? 'var(--adm-text-title)' : 'transparent', color: active ? 'var(--adm-bg-card)' : 'var(--adm-text-title)',
  cursor: 'pointer', height: 30, padding: '0 11px', fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6,
});
