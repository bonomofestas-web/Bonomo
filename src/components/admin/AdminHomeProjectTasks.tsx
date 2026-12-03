// Home > Projetos: área de trabalho em LISTA das tarefas e subtarefas atribuídas à pessoa.
// Toda subtarefa é tratada como tarefa (item próprio). Dá para concluir, trocar o status e abrir em pop-up sem sair daqui.
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Check, CornerDownRight, KanbanSquare, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { projectTaskDueDate, projectTaskDueTime, type MyProjectTask } from '../../services/projectTaskService';
import { Select } from '../ui';

const TaskPopup = React.lazy(() => import('../opentask/TaskPopup'));

interface Props {
  tasks: MyProjectTask[];
  loading: boolean;
  todayStr: string;
  venueName: (id: string | null) => string;
  /** a unidade tem coluna própria; mantido por compatibilidade */
  showVenue?: boolean;
  onOpenTask: (taskId: string) => void;
  onOpenModule: () => void;
  /** "ver como colaborador": só consulta (editar gravaria em nome de quem está logado) */
  readOnly?: boolean;
  /** recarrega a lista depois de uma alteração */
  onChanged?: () => void;
}

type Tab = 'open' | 'late' | 'today' | 'future' | 'nodate' | 'done';
type Kind = 'all' | 'main' | 'sub';
type Group = 'due' | 'unit' | 'parent';
type Status = { id: string; list_id: string; name: string; color: string; category: string; position: number };

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'open', label: 'Abertas' },
  { id: 'late', label: 'Atrasadas' },
  { id: 'today', label: 'Hoje' },
  { id: 'future', label: 'Futuras' },
  { id: 'nodate', label: 'Sem prazo' },
  { id: 'done', label: 'Concluídas' },
];

const PREF_KEY = 'f5_home_projects_view';
const readPrefs = (): { kind: Kind; group: Group } => {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return { kind: ['all', 'main', 'sub'].includes(p.kind) ? p.kind : 'all', group: ['due', 'unit', 'parent'].includes(p.group) ? p.group : 'due' };
  } catch {
    return { kind: 'all', group: 'due' };
  }
};

const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
};

const COLUMNS = '30px minmax(220px, 1fr) minmax(130px, 180px) 160px 110px';

export const AdminHomeProjectTasks: React.FC<Props> = ({ tasks, loading, todayStr, venueName, onOpenTask, onOpenModule, readOnly, onChanged }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('open');
  const [prefs, setPrefs] = useState(readPrefs);
  const [search, setSearch] = useState('');
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [saving, setSaving] = useState<string | null>(null);

  const setPref = (p: Partial<{ kind: Kind; group: Group }>) => setPrefs(cur => {
    const next = { ...cur, ...p };
    try { localStorage.setItem(PREF_KEY, JSON.stringify(next)); } catch { /* sem armazenamento */ }
    return next;
  });

  // status de cada lista (para trocar direto na linha)
  const listKey = useMemo(() => Array.from(new Set(tasks.map(t => t.listId))).sort().join(','), [tasks]);
  useEffect(() => {
    if (!listKey) return;
    let alive = true;
    void supabase.from('ot_statuses').select('id, list_id, name, color, category, position').in('list_id', listKey.split(',')).order('position')
      .then(({ data }) => { if (alive) setStatuses((data || []) as Status[]); });
    return () => { alive = false; };
  }, [listKey]);

  const bucketOf = useCallback((t: MyProjectTask): Exclude<Tab, 'open'> => {
    if (t.statusCategory === 'done') return 'done';
    const d = projectTaskDueDate(t);
    if (!d) return 'nodate';
    return d < todayStr ? 'late' : d === todayStr ? 'today' : 'future';
  }, [todayStr]);

  const base = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter(t => (prefs.kind === 'all' || (prefs.kind === 'sub') === Boolean(t.parentId))
      && (!q || `${t.title} ${t.parentTitle ?? ''} ${t.spaceName} ${t.listName} ${venueName(t.venueId)}`.toLowerCase().includes(q)));
  }, [tasks, prefs.kind, search, venueName]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { open: 0, late: 0, today: 0, future: 0, nodate: 0, done: 0 };
    for (const t of base) {
      const b = bucketOf(t);
      c[b]++;
      if (b !== 'done') c.open++;
    }
    return c;
  }, [base, bucketOf]);

  const groups = useMemo(() => {
    const rows = base
      .filter(t => (tab === 'open' ? bucketOf(t) !== 'done' : bucketOf(t) === tab))
      .sort((a, b) => String(a.dueAt ?? '9999').localeCompare(String(b.dueAt ?? '9999')) || a.title.localeCompare(b.title, 'pt-BR'));
    const labels: Record<string, string> = { late: 'Atrasadas', today: 'Hoje', future: 'Futuras', nodate: 'Sem prazo', done: 'Concluídas' };
    const order = ['late', 'today', 'future', 'nodate', 'done'];
    const map = new Map<string, { label: string; items: MyProjectTask[] }>();
    for (const t of rows) {
      const key = prefs.group === 'due' ? bucketOf(t) : prefs.group === 'unit' ? (t.venueId ?? 'sem') : (t.parentId ?? t.id);
      const label = prefs.group === 'due' ? labels[key] : prefs.group === 'unit' ? venueName(t.venueId) : (t.parentTitle ?? t.title);
      if (!map.has(key)) map.set(key, { label, items: [] });
      map.get(key)!.items.push(t);
    }
    const list = Array.from(map, ([key, g]) => ({ key, ...g }));
    if (prefs.group === 'due') list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    if (prefs.group === 'unit') list.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
    // dentro da tarefa principal: ela primeiro, depois as subtarefas
    if (prefs.group === 'parent') list.forEach(g => g.items.sort((a, b) => Number(Boolean(a.parentId)) - Number(Boolean(b.parentId))));
    return list;
  }, [base, tab, prefs.group, bucketOf, venueName]);

  const setStatus = async (t: MyProjectTask, statusId: string) => {
    if (!statusId || statusId === t.statusId) return;
    setSaving(t.id);
    const { data, error } = await supabase.from('ot_tasks').update({ status_id: statusId }).eq('id', t.id).select('id');
    setSaving(null);
    if (error || !data?.length) {
      toast.error(/pendências|objetivo/i.test(error?.message || '') ? 'Conclua os objetivos e os pedidos de ação antes de fechar a tarefa.' : 'Não foi possível alterar o status.');
      return;
    }
    onChanged?.();
  };

  const toggleDone = (t: MyProjectTask) => {
    const options = statuses.filter(s => s.list_id === t.listId);
    const target = options.find(s => s.category === (t.statusCategory === 'done' ? 'todo' : 'done'));
    if (target) void setStatus(t, target.id);
  };

  const venues = useMemo(() => Array.from(new Set(tasks.map(t => t.venueId).filter(Boolean) as string[])).map(id => ({ id, name: venueName(id) })), [tasks, venueName]);

  const chip = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700,
    border: `1px solid ${active ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: active ? 'var(--adm-accent-bg)' : 'transparent', color: active ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
  });

  return (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', overflow: 'hidden', minHeight: 0, flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <KanbanSquare size={16} style={{ color: 'var(--adm-accent)' }} />
        <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Minhas tarefas em Projetos</span>
        {loading && <Loader2 size={13} className="animate-spin" style={{ color: 'var(--adm-text-muted)' }} />}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
            <Search size={13} style={{ color: 'var(--adm-text-muted)' }} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar..." aria-label="Buscar nas minhas tarefas" style={{ width: 130, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontFamily: 'inherit' }} />
          </div>
          <Select value={prefs.kind} onChange={e => setPref({ kind: e.target.value as Kind })} aria-label="O que mostrar" style={{ height: 32, minWidth: 170, fontSize: '0.76rem' }}>
            <option value="all">Principais e subtarefas</option>
            <option value="main">Só principais</option>
            <option value="sub">Só subtarefas</option>
          </Select>
          <Select value={prefs.group} onChange={e => setPref({ group: e.target.value as Group })} aria-label="Agrupar por" style={{ height: 32, minWidth: 170, fontSize: '0.76rem' }}>
            <option value="due">Agrupar por prazo</option>
            <option value="unit">Agrupar por unidade</option>
            <option value="parent">Agrupar por tarefa principal</option>
          </Select>
          <button type="button" onClick={onOpenModule} style={{ border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', borderRadius: 10, height: 32, padding: '0 10px', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}>
            Abrir Projetos
          </button>
        </div>
      </div>

      <div role="tablist" aria-label="Prazo" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} style={{ ...chip(tab === t.id), ...(t.id === 'late' && counts.late > 0 && tab !== 'late' ? { color: 'var(--adm-red, #EF4444)' } : {}) }}>
            {t.label} <span style={{ opacity: 0.75 }}>{counts[t.id]}</span>
          </button>
        ))}
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid var(--adm-border)', borderRadius: 12 }}>
        <div style={{ minWidth: 680 }}>
          <div style={{ position: 'sticky', top: 0, zIndex: 2, display: 'grid', gridTemplateColumns: COLUMNS, gap: 10, padding: '8px 12px', background: 'var(--adm-bg-input)', borderBottom: '1px solid var(--adm-border)', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' }}>
            <span />
            <span>Tarefa</span>
            <span>Unidade</span>
            <span>Status</span>
            <span style={{ textAlign: 'right' }}>Prazo</span>
          </div>

          {groups.length === 0 && !loading && (
            <div style={{ padding: '32px 12px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.85rem' }}>
              {tasks.length === 0 ? 'Nenhuma tarefa de Projetos atribuída a você.' : 'Nada neste filtro.'}
            </div>
          )}

          {groups.map(g => (
            <div key={g.key}>
              <div style={{ padding: '7px 12px', fontSize: '0.72rem', fontWeight: 800, color: g.key === 'late' ? 'var(--adm-red, #EF4444)' : 'var(--adm-text-title)', borderBottom: '1px solid var(--adm-border)' }}>
                {g.label} <span style={{ color: 'var(--adm-text-muted)', fontWeight: 700 }}>({g.items.length})</span>
              </div>
              {g.items.map(t => {
                const d = projectTaskDueDate(t);
                const time = projectTaskDueTime(t);
                const done = t.statusCategory === 'done';
                const late = bucketOf(t) === 'late';
                const options = statuses.filter(s => s.list_id === t.listId);
                return (
                  <div key={t.id} data-testid="home-project-row" onClick={() => setOpenId(t.id)}
                    style={{ display: 'grid', gridTemplateColumns: COLUMNS, gap: 10, alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--adm-border)', cursor: 'pointer' }}>
                    <button type="button" disabled={readOnly || saving === t.id} aria-label={done ? 'Reabrir tarefa' : 'Concluir tarefa'} title={done ? 'Reabrir' : 'Concluir'}
                      onClick={e => { e.stopPropagation(); toggleDone(t); }}
                      style={{ width: 20, height: 20, padding: 0, borderRadius: 999, display: 'grid', placeItems: 'center', cursor: readOnly ? 'default' : 'pointer', border: `2px solid ${t.statusColor}`, background: done ? t.statusColor : 'transparent', color: '#fff' }}>
                      {saving === t.id ? <Loader2 size={11} className="animate-spin" style={{ color: t.statusColor }} /> : done ? <Check size={11} strokeWidth={3} /> : null}
                    </button>
                    <button type="button" onClick={e => { e.stopPropagation(); setOpenId(t.id); }} style={{ minWidth: 0, textAlign: 'left', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        {t.parentId && <CornerDownRight size={13} style={{ flexShrink: 0, color: 'var(--adm-accent)' }} />}
                        <span style={{ fontSize: '0.85rem', fontWeight: t.parentId ? 600 : 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: done ? 'line-through' : 'none' }}>{t.title}</span>
                      </span>
                      <span style={{ display: 'block', fontSize: '0.71rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.spaceName} / {t.listName}{t.parentTitle ? ` / ${t.parentTitle}` : ''}
                      </span>
                    </button>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, justifySelf: 'start', maxWidth: '100%', padding: '3px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-title)' }} title={venueName(t.venueId)}>
                      <Building2 size={12} style={{ flexShrink: 0, color: 'var(--adm-text-muted)' }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{venueName(t.venueId)}</span>
                    </span>
                    <span onClick={e => e.stopPropagation()} style={{ minWidth: 0 }}>
                      {readOnly || options.length === 0 ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>
                          <span style={{ width: 8, height: 8, borderRadius: 99, background: t.statusColor }} />{t.statusName}
                        </span>
                      ) : (
                        <Select value={t.statusId} disabled={saving === t.id} onChange={e => void setStatus(t, e.target.value)} aria-label="Status da tarefa" style={{ height: 30, width: '100%', fontSize: '0.74rem', borderLeft: `3px solid ${t.statusColor}` }}>
                          {options.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </Select>
                      )}
                    </span>
                    <span style={{ textAlign: 'right', fontSize: '0.74rem', fontWeight: 700, color: late ? 'var(--adm-red, #EF4444)' : d === todayStr && !done ? '#D97706' : 'var(--adm-text-muted)' }}>
                      {!d ? '—' : d === todayStr ? (time ?? 'Hoje') : `${fmtDate(d)}${time ? ` ${time}` : ''}`}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {openId && (
        <Suspense fallback={null}>
          <TaskPopup taskId={openId} venues={venues} onClose={() => { setOpenId(null); onChanged?.(); }} onGoToProject={id => { setOpenId(null); onOpenTask(id); }} />
        </Suspense>
      )}
    </div>
  );
};
