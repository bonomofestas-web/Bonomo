// Inicio no celular: enxuto. Topo centralizado (foto e nome), contadores, cartoes de area em 2 colunas
// e a lista "Hoje" (atrasadas, tarefas do dia, festas e compromissos). Agenda de 24h, widgets, projetos e
// caixas de entrada ficam so no desktop.
import React from 'react';
import { AlertCircle, CalendarHeart, CheckCircle2, ChevronRight, Clock, Plus } from 'lucide-react';
import type { AdminTask, VenueEvent } from '../../../types/admin';
import type { AreaSummaryItem } from './HomeAreaSummary';
import { SafeAvatar } from '../SafeAvatar';
import { isTaskOverdue } from '../../../utils/taskColors';

interface HomeMobileProps {
  name: string;
  avatarUrl?: string | null;
  formattedToday: string;
  pendingCount: number;
  completedCount: number;
  areas: AreaSummaryItem[];
  stats: Array<{ label: string; value: React.ReactNode; tone?: string; onClick?: () => void }>;
  tasks: AdminTask[];
  parties: VenueEvent[];
  appointments: Array<{ id: string; time?: string; title?: string; type?: string; debutanteName: string }>;
  onTaskClick: (task: AdminTask) => void;
  onNewTask: () => void;
  onNavigateTab: (tab: any) => void;
}

type TodayItem =
  | { kind: 'task'; key: string; time: string; task: AdminTask }
  | { kind: 'party'; key: string; time: string; party: VenueEvent }
  | { kind: 'appointment'; key: string; time: string; appointment: HomeMobileProps['appointments'][number] };

const sectionTitle: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--adm-text-muted)', margin: '4px 4px 8px' };

export const HomeMobile: React.FC<HomeMobileProps> = ({
  name, avatarUrl, formattedToday, pendingCount, completedCount, areas, stats, tasks, parties, appointments, onTaskClick, onNewTask, onNavigateTab,
}) => {
  const firstName = (name || 'Colaborador').trim().split(/\s+/)[0];
  const overdue = tasks.filter(t => isTaskOverdue(t));
  const items: TodayItem[] = [
    ...tasks.filter(t => !isTaskOverdue(t)).map(t => ({ kind: 'task' as const, key: `t_${t.id}`, time: t.dueTime || '', task: t })),
    ...parties.map(p => ({ kind: 'party' as const, key: `p_${p.id}`, time: p.startTime || '', party: p })),
    ...appointments.map(a => ({ kind: 'appointment' as const, key: `a_${a.id}`, time: a.time || '', appointment: a })),
  ].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));

  const taskRow = (t: AdminTask, late: boolean) => (
    <button
      key={t.id}
      type="button"
      className="f5-tap"
      onClick={() => onTaskClick(t)}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 60, padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--adm-border)', background: 'transparent', textAlign: 'left', cursor: 'pointer' }}
    >
      <span style={{ width: 36, height: 36, borderRadius: 18, display: 'grid', placeItems: 'center', flexShrink: 0, background: late ? 'rgba(239,68,68,0.12)' : 'var(--adm-accent-bg)', color: late ? '#EF4444' : 'var(--adm-accent)' }}>
        {late ? <AlertCircle size={18} /> : <Clock size={18} />}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: '0.96rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t.title || t.description || 'Tarefa'}
        </span>
        <span style={{ display: 'block', marginTop: 2, fontSize: '0.82rem', color: late ? '#EF4444' : 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {[late ? 'Atrasada' : null, t.dueTime || null, t.leadName || null].filter(Boolean).join(' · ') || 'Sem horário'}
        </span>
      </span>
      <ChevronRight size={18} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />
    </button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: '8px 16px 16px' }}>
      {/* Topo centralizado */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10, paddingTop: 8 }}>
        <SafeAvatar src={avatarUrl} name={name} size={88} border="3px solid var(--adm-accent)" />
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)', letterSpacing: '-0.01em' }}>Olá, {firstName}!</h1>
          <div style={{ marginTop: 4, fontSize: '0.9rem', color: 'var(--adm-text-muted)', textTransform: 'capitalize' }}>{formattedToday}</div>
        </div>
      </div>

      {/* Contadores */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {[
          { label: 'Pendentes hoje', value: pendingCount, color: pendingCount > 0 ? '#D97706' : 'var(--adm-text-title)', icon: <Clock size={18} /> },
          { label: 'Concluídas hoje', value: completedCount, color: 'var(--adm-green, #10B981)', icon: <CheckCircle2 size={18} /> },
        ].map(c => (
          <button key={c.label} type="button" className="f5-tap" onClick={() => onNavigateTab('tasks')}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, padding: '14px 16px', borderRadius: 18, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', textAlign: 'left', cursor: 'pointer' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: c.color }}>{c.icon}<span style={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1 }}>{c.value}</span></span>
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>{c.label}</span>
          </button>
        ))}
      </div>

      {/* Cartoes de area (Inicio Geral) ou numeros do setor */}
      {areas.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {areas.map(it => (
            <button key={it.id} type="button" className="f5-tap" onClick={() => onNavigateTab(it.tab)}
              style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 18, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', textAlign: 'left', cursor: 'pointer', minWidth: 0 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', background: `color-mix(in srgb, ${it.color} 14%, transparent)`, color: it.color, flexShrink: 0 }}>{it.icon}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.92rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
              </span>
              <span style={{ display: 'flex', gap: 12 }}>
                {it.metrics.slice(0, 2).map(m => (
                  <span key={m.label} style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '1.3rem', fontWeight: 800, color: m.tone || 'var(--adm-text-title)', lineHeight: 1.1, whiteSpace: 'nowrap' }}>{m.value}</span>
                    <span style={{ display: 'block', fontSize: '0.74rem', fontWeight: 600, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.label}</span>
                  </span>
                ))}
              </span>
            </button>
          ))}
        </div>
      )}
      {areas.length === 0 && stats.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {stats.map(st => (
            <button key={st.label} type="button" className="f5-tap" onClick={st.onClick}
              style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 14, borderRadius: 18, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', textAlign: 'left', cursor: st.onClick ? 'pointer' : 'default' }}>
              <span style={{ fontSize: '1.3rem', fontWeight: 800, color: st.tone || 'var(--adm-text-title)' }}>{st.value}</span>
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>{st.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Hoje */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ ...sectionTitle, flex: 1 }}>Hoje</div>
          <button type="button" onClick={onNewTask} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 36, padding: '0 12px', borderRadius: 18, border: 'none', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.86rem', fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>
            <Plus size={16} /> Tarefa
          </button>
        </div>
        <div style={{ borderRadius: 18, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', overflow: 'hidden' }}>
          {overdue.map(t => taskRow(t, true))}
          {items.map(it => {
            if (it.kind === 'task') return taskRow(it.task, false);
            if (it.kind === 'party') {
              const p = it.party;
              return (
                <button key={it.key} type="button" className="f5-tap" onClick={() => onNavigateTab('venue-events')}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 60, padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--adm-border)', background: 'transparent', textAlign: 'left', cursor: 'pointer' }}>
                  <span style={{ width: 36, height: 36, borderRadius: 18, display: 'grid', placeItems: 'center', flexShrink: 0, background: 'rgba(236,72,153,0.12)', color: '#EC4899' }}><CalendarHeart size={18} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '0.96rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.clientName || p.title}</span>
                    <span style={{ display: 'block', marginTop: 2, fontSize: '0.82rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{['Festa', p.startTime, p.venueName].filter(Boolean).join(' · ')}</span>
                  </span>
                  <ChevronRight size={18} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />
                </button>
              );
            }
            const a = it.appointment;
            return (
              <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 60, padding: '10px 14px', borderBottom: '1px solid var(--adm-border)' }}>
                <span style={{ width: 36, height: 36, borderRadius: 18, display: 'grid', placeItems: 'center', flexShrink: 0, background: 'rgba(var(--brand-rgb, 59, 130, 246),0.12)', color: 'var(--brand, #3B82F6)' }}><Clock size={18} /></span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '0.96rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.title || a.type || 'Compromisso'}</span>
                  <span style={{ display: 'block', marginTop: 2, fontSize: '0.82rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[a.time, a.debutanteName].filter(Boolean).join(' · ')}</span>
                </span>
              </div>
            );
          })}
          {overdue.length === 0 && items.length === 0 && (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.92rem' }}>Nada para hoje.</div>
          )}
          <button type="button" className="f5-tap" onClick={() => onNavigateTab('tasks')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: '100%', height: 52, border: 'none', background: 'transparent', color: 'var(--adm-accent)', fontSize: '0.92rem', fontWeight: 700, cursor: 'pointer' }}>
            Ver todas as tarefas <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};
