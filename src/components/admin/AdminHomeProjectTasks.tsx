// Home > Meus afazeres > Marketing: tarefas do módulo Projetos atribuídas ao usuário (atrasadas, hoje, próximas, sem prazo).
import React, { useMemo } from 'react';
import { AlertCircle, CalendarClock, CalendarDays, Inbox, KanbanSquare, Loader2 } from 'lucide-react';
import { projectTaskDueDate, projectTaskDueTime, type MyProjectTask } from '../../services/projectTaskService';

interface Props {
  tasks: MyProjectTask[];
  loading: boolean;
  todayStr: string;
  venueName: (id: string | null) => string;
  showVenue: boolean;
  onOpenTask: (taskId: string) => void;
  onOpenModule: () => void;
}

const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
};

export const AdminHomeProjectTasks: React.FC<Props> = ({ tasks, loading, todayStr, venueName, showVenue, onOpenTask, onOpenModule }) => {
  const groups = useMemo(() => {
    const overdue: MyProjectTask[] = [];
    const today: MyProjectTask[] = [];
    const upcoming: MyProjectTask[] = [];
    const noDate: MyProjectTask[] = [];
    for (const t of tasks) {
      const d = projectTaskDueDate(t);
      if (!d) noDate.push(t);
      else if (d < todayStr) overdue.push(t);
      else if (d === todayStr) today.push(t);
      else upcoming.push(t);
    }
    const byDue = (a: MyProjectTask, b: MyProjectTask) => String(a.dueAt).localeCompare(String(b.dueAt));
    return [
      { id: 'overdue', label: 'Atrasadas', icon: <AlertCircle size={13} />, color: 'var(--adm-red, #EF4444)', items: overdue.sort(byDue) },
      { id: 'today', label: 'Hoje', icon: <CalendarClock size={13} />, color: '#D97706', items: today.sort(byDue) },
      { id: 'upcoming', label: 'Próximas', icon: <CalendarDays size={13} />, color: 'var(--adm-accent, #6366F1)', items: upcoming.sort(byDue).slice(0, 30) },
      { id: 'nodate', label: 'Sem prazo', icon: <Inbox size={13} />, color: 'var(--adm-text-muted)', items: noDate.slice(0, 30) },
    ].filter(g => g.items.length > 0);
  }, [tasks, todayStr]);

  return (
    <div style={{
      background: 'var(--adm-bg-card)',
      border: '1px solid var(--adm-border)',
      borderRadius: '18px',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
      boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
      boxSizing: 'border-box',
      overflow: 'hidden',
      minHeight: 0,
      flex: 1,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <KanbanSquare size={16} style={{ color: 'var(--adm-accent)' }} />
          <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Minhas tarefas em Projetos</span>
          {loading && <Loader2 size={13} className="animate-spin" style={{ color: 'var(--adm-text-muted)' }} />}
        </div>
        <button
          type="button"
          onClick={onOpenModule}
          style={{ border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', borderRadius: 10, padding: '6px 10px', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}
        >
          Abrir Projetos
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {groups.length === 0 && !loading && (
          <div style={{ padding: '32px 12px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.85rem' }}>
            Nenhuma tarefa de Projetos atribuída a você.
          </div>
        )}
        {groups.map(g => (
          <div key={g.id}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: g.color, marginBottom: 6 }}>
              {g.icon} {g.label} ({g.items.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {g.items.map(t => {
                const d = projectTaskDueDate(t);
                const time = projectTaskDueTime(t);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
                      padding: '9px 12px', borderRadius: 12, border: '1px solid var(--adm-border)',
                      background: 'var(--adm-bg-input)', cursor: 'pointer',
                    }}
                  >
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
                      <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {showVenue ? `${venueName(t.venueId)} · ` : ''}{t.spaceName} / {t.listName}
                      </span>
                    </span>
                    {d && (
                      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: g.color, flexShrink: 0 }}>
                        {d === todayStr ? (time ?? 'Hoje') : `${fmtDate(d)}${time ? ` ${time}` : ''}`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
