import React, { createContext, useContext } from 'react';
import { Check, CheckCircle2, CalendarDays, User, Flag, PenLine } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { DateField } from '../ui';
import { AgreedCheck } from './tasks/AgreedCheck';
import { TaskAuthor } from './TaskAuthor';
import { useAvatars } from '../../hooks/useAvatars';
import { getTaskPriorityConfig, isTaskOverdue } from '../../utils/taskColors';
import { toLocalDateStr } from '../../utils/dateUtils';

/** Tarefa aberta no painel do lead: quando presente, a ficha ganha a aba "Tarefa". */
export interface TaskPanelValue {
  taskId: string;
  done: boolean;
  onComplete?: () => void;
}

export const TaskPanelContext = createContext<TaskPanelValue | null>(null);
export const useTaskPanel = () => useContext(TaskPanelContext);

const label: React.CSSProperties = { fontSize: '0.64rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' };
const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12 };

/** Linhas que começam com "- " viram lista; o restante mantém as quebras do texto. */
const Description: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.86rem', lineHeight: 1.6, color: 'var(--adm-text-title)', wordBreak: 'break-word' }}>
    {text.split(/\r?\n/).filter(l => l.trim()).map((line, i) => {
      const item = line.match(/^\s*[-•]\s+(.*)$/);
      return item ? (
        <div key={i} style={{ display: 'flex', gap: 9 }}>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--adm-accent)', flexShrink: 0, marginTop: '0.6em' }} />
          <span style={{ flex: 1, minWidth: 0 }}>{item[1]}</span>
        </div>
      ) : <div key={i}>{line}</div>;
    })}
  </div>
);

const Row: React.FC<{ icon: React.ReactNode; name: string; children: React.ReactNode }> = ({ icon, name, children }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 34 }}>
    <span style={{ color: 'var(--adm-text-muted)', display: 'inline-flex' }}>{icon}</span>
    <span style={{ ...label, width: 82, flexShrink: 0 }}>{name}</span>
    <div style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 650, color: 'var(--adm-text-title)' }}>{children}</div>
  </div>
);

export const LeadTaskPanel: React.FC = () => {
  const panel = useTaskPanel();
  const avatars = useAvatars();
  const { tasks, collaborators, currentUser, updateTask } = useAdminState();
  const task = tasks.find(t => t.id === panel?.taskId);
  if (!panel || !task) return null;

  const done = panel.done || task.status === 'completed';
  const today = toLocalDateStr(new Date());
  const status = done ? { text: 'Concluída', color: '#059669' }
    : isTaskOverdue(task) ? { text: 'Atrasada', color: '#DC2626' }
    : !task.dueDate ? { text: 'Sem data', color: '#64748B' }
    : task.dueDate === today ? { text: 'Para hoje', color: '#D97706' }
    : { text: 'Agendada', color: '#0284C7' };
  const priority = getTaskPriorityConfig(task.priority);
  const assignees = (task.assignedToIds || []).map(id => collaborators.find(c => c.id === id)?.name || avatars.find(a => a.id === id)?.name || (currentUser?.id === id ? currentUser.name : '')).filter(Boolean).join(', ');
  const description = (task.content || task.description || '').trim();
  const chip = (text: string, color: string) => (
    <span style={{ fontSize: '0.66rem', fontWeight: 800, color, background: `color-mix(in srgb, ${color} 12%, transparent)`, borderRadius: 999, padding: '3px 10px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{text}</span>
  );

  return (
    <div style={{ padding: '14px 12px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...card, borderTop: `3px solid ${status.color}`, padding: '14px 14px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {chip(status.text, status.color)}
          {task.priority && task.priority !== 'none' && chip(priority.label, priority.color)}
        </div>
        <h3 style={{ margin: 0, fontSize: '1rem', lineHeight: 1.35, fontWeight: 800, color: 'var(--adm-text-title)', wordBreak: 'break-word' }}>{task.title}</h3>
      </div>

      <div style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={label}>O que precisa ser feito</span>
        {description && description !== task.title
          ? <Description text={description} />
          : <span style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Esta tarefa não tem descrição.</span>}
      </div>

      <div style={{ ...card, padding: '8px 14px' }}>
        <Row icon={<CalendarDays size={14} />} name="Prazo">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <DateField className="adm-input" aria-label="Prazo da tarefa" value={task.dueDate || ''} disabled={done}
              onChange={e => { if (e.target.value) updateTask(task.id, { dueDate: e.target.value }); }} style={{ width: 150 }} />
            {task.dueTime && <span>às {task.dueTime}</span>}
          </div>
        </Row>
        {(task.type === 'followup' || task.type === 'call' || task.isFollowUp || typeof task.customProperties?.agreedWithLead === 'boolean') && (
          <AgreedCheck checked={task.customProperties?.agreedWithLead === true} disabled={done} style={{ minHeight: 34 }}
            onChange={v => updateTask(task.id, { customProperties: { ...(task.customProperties || {}), agreedWithLead: v } })} />
        )}
        <Row icon={<User size={14} />} name="Responsável">{assignees || 'Sem responsável'}</Row>
        <Row icon={<PenLine size={14} />} name="Criada por">{task.createdByName && task.createdByName !== 'Sistema' ? <TaskAuthor task={task} style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)' }} /> : 'Sistema'}</Row>
        {task.completedAt && done && <Row icon={<Flag size={14} />} name="Concluída">{new Date(task.completedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</Row>}
      </div>

      {done ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: '#059669', fontSize: '0.8rem', fontWeight: 800 }}>
          <CheckCircle2 size={15} /> Tarefa concluída
        </div>
      ) : panel.onComplete && (
        <button type="button" onClick={panel.onComplete} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '11px 14px', borderRadius: 10, border: 'none', background: '#059669', color: '#fff', fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer' }}>
          <Check size={15} /> Concluir tarefa
        </button>
      )}
    </div>
  );
};
