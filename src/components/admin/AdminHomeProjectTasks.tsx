// Home > Meus afazeres > Marketing: tarefas do módulo Projetos atribuídas ao usuário (atrasadas, hoje, próximas, sem prazo).
import React, { Suspense, useMemo, useState } from 'react';

const TaskPopup = React.lazy(() => import('../opentask/TaskPopup'));
import { CheckCircle2, Circle, CornerDownRight, KanbanSquare, Loader2, PlayCircle } from 'lucide-react';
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
  const [openId, setOpenId] = useState<string | null>(null);
  // por status (como em Projetos); dentro de cada coluna, o prazo mais próximo primeiro
  const columns = useMemo(() => {
    const byDue = (a: MyProjectTask, b: MyProjectTask) => String(a.dueAt ?? '9999').localeCompare(String(b.dueAt ?? '9999'));
    return ([
      { id: 'todo', label: 'Não iniciado', icon: <Circle size={13} />, color: 'var(--adm-text-muted)' },
      { id: 'doing', label: 'Em andamento', icon: <PlayCircle size={13} />, color: 'var(--adm-accent, #6366F1)' },
      { id: 'done', label: 'Concluído', icon: <CheckCircle2 size={13} />, color: '#10B981' },
    ] as const).map(c => ({ ...c, items: tasks.filter(t => t.statusCategory === c.id).sort(byDue) }));
  }, [tasks]);
  // mesmas unidades para o painel (nomes)
  const venues = useMemo(() => Array.from(new Set(tasks.map(t => t.venueId).filter(Boolean) as string[])).map(id => ({ id, name: venueName(id) })), [tasks, venueName]);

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

      {tasks.length === 0 && !loading ? (
        <div style={{ padding: '32px 12px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.85rem' }}>
          Nenhuma tarefa de Projetos atribuída a você.
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12, alignItems: 'start' }}>
          {columns.map(col => (
            <div key={col.id} style={{ background: 'var(--adm-bg-input)', borderRadius: 14, padding: 10, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: col.color }}>
                {col.icon} {col.label} ({col.items.length})
              </div>
              {col.items.length === 0 && <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', padding: '6px 2px' }}>Nada aqui.</div>}
              {col.items.map(t => {
                const d = projectTaskDueDate(t);
                const time = projectTaskDueTime(t);
                const late = !!d && d < todayStr && t.statusCategory !== 'done';
                return (
                  <button key={t.id} type="button" onClick={() => setOpenId(t.id)}
                    style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', cursor: 'pointer' }}>
                    {t.parentTitle && (
                      <span title={`Subtarefa de ${t.parentTitle}`} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-accent, #6366F1)', minWidth: 0 }}>
                        <CornerDownRight size={11} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Subtarefa de {t.parentTitle}</span>
                      </span>
                    )}
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--adm-text-title)', lineHeight: 1.35 }}>{t.title}</span>
                    <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {showVenue ? `${venueName(t.venueId)} · ` : ''}{t.spaceName} / {t.listName}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: '0.7rem', fontWeight: 700 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--adm-text-muted)' }}>
                        <span style={{ width: 7, height: 7, borderRadius: 99, background: t.statusColor }} />{t.statusName}
                      </span>
                      {d && <span style={{ color: late ? 'var(--adm-red, #EF4444)' : d === todayStr ? '#D97706' : 'var(--adm-text-muted)' }}>{late ? 'Atrasada · ' : ''}{d === todayStr ? (time ?? 'Hoje') : fmtDate(d)}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {openId && (
        <Suspense fallback={null}>
          <TaskPopup taskId={openId} venues={venues} onClose={() => setOpenId(null)} onGoToProject={id => { setOpenId(null); onOpenTask(id); }} />
        </Suspense>
      )}
    </div>
  );
};
