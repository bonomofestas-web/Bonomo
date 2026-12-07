// Tarefas no celular: so Lista (padrao) e Mes. Lista agrupada por prazo, com arrastar para a direita para concluir
// e para a esquerda para adiar um dia. Mes = mini calendario com contagem por dia; tocar no dia lista os itens dele.
import React, { useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, ChevronLeft, ChevronRight, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import type { AdminTask } from '../../../types/admin';
import { MobileSheet } from '../../ui/MobileSheet';
import { SegmentedTabs, MobileIconButton } from '../../ui/MobileKit';
import { Select } from '../../ui/Select';
import { isTaskOverdue } from '../../../utils/taskColors';
import { toLocalDateStr } from '../../../utils/dateUtils';

type MobileMode = 'list' | 'month';
const MODE_KEY = 'f5_tasks_mobile_mode';
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

interface Option { value: string; label: string }

interface TasksMobileViewProps {
  tasks: AdminTask[];
  todayStr: string;
  title?: string;
  searchTerm: string;
  onSearch: (v: string) => void;
  onOpenTask: (task: AdminTask) => void;
  onToggleStatus: (taskId: string) => void;
  onPostpone: (task: AdminTask) => void;
  onNewTask: (dateStr?: string) => void;
  filters: Array<{ key: string; label: string; value: string; options: Option[]; onChange: (v: string) => void }>;
  activeFilterCount: number;
  onResetFilters: () => void;
}

const addDays = (dateStr: string, n: number) => {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + n);
  return toLocalDateStr(d);
};

const formatDayLabel = (dateStr: string) => {
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
};

/** Linha de tarefa com gesto: direita conclui, esquerda adia um dia. */
const SwipeTaskRow: React.FC<{ task: AdminTask; late: boolean; onOpen: () => void; onComplete: () => void; onPostpone: () => void }> = ({ task, late, onOpen, onComplete, onPostpone }) => {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; horizontal: boolean | null } | null>(null);
  const done = task.status === 'completed';
  const THRESHOLD = 90;

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horizontal: null };
  };
  const onMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (s.horizontal === null && (Math.abs(mx) > 10 || Math.abs(my) > 10)) {
      s.horizontal = Math.abs(mx) > Math.abs(my) * 1.4;
      if (s.horizontal) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (s.horizontal) setDx(Math.max(-140, Math.min(140, mx)));
  };
  const onUp = () => {
    const s = start.current;
    start.current = null;
    if (s?.horizontal) {
      if (dx > THRESHOLD && !done) onComplete();
      else if (dx < -THRESHOLD && !done) onPostpone();
    }
    setDx(0);
  };

  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderBottom: '1px solid var(--adm-border)' }}>
      {dx !== 0 && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: dx > 0 ? 'flex-start' : 'flex-end', padding: '0 20px', background: dx > 0 ? '#10B981' : '#F59E0B', color: '#fff', fontWeight: 700, fontSize: '0.9rem', gap: 8 }}>
          {dx > 0 ? <><Check size={20} /> Concluir</> : <>Adiar 1 dia <CalendarClock size={20} /></>}
        </div>
      )}
      <div
        role="button"
        tabIndex={0}
        onClick={() => { if (Math.abs(dx) < 4) onOpen(); }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        className="f5-tap"
        style={{
          position: 'relative', display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, padding: '10px 16px',
          background: 'var(--adm-bg-card)', transform: dx ? `translateX(${dx}px)` : undefined, transition: start.current ? 'none' : 'transform 0.2s ease',
          touchAction: 'pan-y', cursor: 'pointer',
        }}
      >
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onComplete(); }}
          aria-label={done ? 'Reabrir tarefa' : 'Concluir tarefa'}
          style={{ width: 30, height: 30, borderRadius: 15, flexShrink: 0, border: done ? 'none' : `2px solid ${late ? '#EF4444' : 'var(--adm-border-strong, #94A3B8)'}`, background: done ? '#10B981' : 'transparent', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
        >
          {done && <Check size={16} />}
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.98rem', fontWeight: 600, color: done ? 'var(--adm-text-muted)' : 'var(--adm-text-title)', textDecoration: done ? 'line-through' : 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {task.title || task.description || 'Tarefa'}
          </div>
          <div style={{ marginTop: 2, fontSize: '0.84rem', color: late ? '#EF4444' : 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {[task.dueTime || null, task.leadName || null, task.customType || null].filter(Boolean).join(' · ') || 'Sem detalhes'}
          </div>
        </div>
        <ChevronRight size={18} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />
      </div>
    </div>
  );
};

export const TasksMobileView: React.FC<TasksMobileViewProps> = ({
  tasks, todayStr, title = 'Tarefas', searchTerm, onSearch, onOpenTask, onToggleStatus, onPostpone, onNewTask, filters, activeFilterCount, onResetFilters,
}) => {
  const [mode, setModeState] = useState<MobileMode>(() => {
    try { return (localStorage.getItem(MODE_KEY) as MobileMode) === 'month' ? 'month' : 'list'; } catch { return 'list'; }
  });
  const setMode = (m: MobileMode) => { setModeState(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* ignora */ } };
  const [showCompleted, setShowCompleted] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [monthCursor, setMonthCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selectedDay, setSelectedDay] = useState(todayStr);
  const monthSwipe = useRef<{ x: number; y: number } | null>(null);

  const pending = useMemo(() => tasks.filter(t => t.status !== 'completed' && t.status !== 'cancelled'), [tasks]);
  const completed = useMemo(
    () => tasks.filter(t => t.status === 'completed').sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || ''))).slice(0, 40),
    [tasks]
  );

  const groups = useMemo(() => {
    const tomorrow = addDays(todayStr, 1);
    const weekEnd = addDays(todayStr, 7);
    const byTime = (a: AdminTask, b: AdminTask) => String(a.dueDate || '9').localeCompare(String(b.dueDate || '9')) || String(a.dueTime || '99').localeCompare(String(b.dueTime || '99'));
    const g: { key: string; label: string; late?: boolean; items: AdminTask[] }[] = [
      { key: 'late', label: 'Atrasadas', late: true, items: [] },
      { key: 'today', label: 'Hoje', items: [] },
      { key: 'tomorrow', label: 'Amanhã', items: [] },
      { key: 'week', label: 'Próximos 7 dias', items: [] },
      { key: 'later', label: 'Depois', items: [] },
      { key: 'nodate', label: 'Sem data', items: [] },
    ];
    for (const t of pending) {
      if (isTaskOverdue(t)) g[0].items.push(t);
      else if (!t.dueDate) g[5].items.push(t);
      else if (t.dueDate === todayStr) g[1].items.push(t);
      else if (t.dueDate === tomorrow) g[2].items.push(t);
      else if (t.dueDate <= weekEnd) g[3].items.push(t);
      else g[4].items.push(t);
    }
    g.forEach(x => x.items.sort(byTime));
    return g.filter(x => x.items.length > 0);
  }, [pending, todayStr]);

  // Contagem por dia no mes visivel (pendentes)
  const countByDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of pending) if (t.dueDate) m.set(t.dueDate, (m.get(t.dueDate) || 0) + 1);
    return m;
  }, [pending]);

  const monthCells = useMemo(() => {
    const first = new Date(monthCursor);
    const startOffset = first.getDay();
    const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells: (string | null)[] = Array(startOffset).fill(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(toLocalDateStr(new Date(first.getFullYear(), first.getMonth(), d)));
    while (cells.length % 7) cells.push(null);
    return cells;
  }, [monthCursor]);

  const dayItems = useMemo(
    () => tasks.filter(t => t.dueDate === selectedDay && t.status !== 'cancelled').sort((a, b) => String(a.dueTime || '99').localeCompare(String(b.dueTime || '99'))),
    [tasks, selectedDay]
  );

  const shiftMonth = (n: number) => setMonthCursor(c => new Date(c.getFullYear(), c.getMonth() + n, 1));

  const sectionLabel = (label: string, count: number, late?: boolean) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '18px 20px 8px', fontSize: '0.8rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: late ? '#EF4444' : 'var(--adm-text-muted)' }}>
      {label}<span style={{ fontWeight: 700, opacity: 0.8 }}>{count}</span>
    </div>
  );

  const renderRow = (t: AdminTask) => (
    <SwipeTaskRow key={t.id} task={t} late={isTaskOverdue(t)} onOpen={() => onOpenTask(t)} onComplete={() => onToggleStatus(t.id)} onPostpone={() => onPostpone(t)} />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%', background: 'var(--adm-bg-app)' }}>
      {/* Cabecalho fixo: titulo, filtros, busca e modo */}
      <div style={{ position: 'sticky', top: 0, zIndex: 5, background: 'var(--adm-bg-app)', padding: '10px 16px 12px', display: 'flex', flexDirection: 'column', gap: 10, borderBottom: '1px solid var(--adm-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
          <h1 style={{ flex: 1, margin: 0, fontSize: '1.75rem', fontWeight: 800, color: 'var(--adm-text-title)', letterSpacing: '-0.01em' }}>{title}</h1>
          <div style={{ position: 'relative' }}>
            <MobileIconButton label="Filtros" onClick={() => setFiltersOpen(true)} style={activeFilterCount ? { background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)' } : undefined}>
              <SlidersHorizontal size={20} />
            </MobileIconButton>
            {activeFilterCount > 0 && (
              <span style={{ position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, background: 'var(--adm-accent)', color: '#fff', fontSize: '0.7rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>{activeFilterCount}</span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 44, padding: '0 12px', borderRadius: 12, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
          <Search size={18} color="var(--adm-text-muted)" />
          <input
            value={searchTerm}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Buscar tarefa, lead ou responsável"
            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: 16 }}
          />
          {searchTerm && (
            <button type="button" onClick={() => onSearch('')} aria-label="Limpar busca" style={{ width: 32, height: 32, border: 'none', background: 'transparent', color: 'var(--adm-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={18} />
            </button>
          )}
        </div>
        <SegmentedTabs<MobileMode> value={mode} onChange={setMode} options={[{ value: 'list', label: 'Lista' }, { value: 'month', label: 'Mês' }]} />
      </div>

      {mode === 'list' ? (
        <div>
          {groups.length === 0 && (
            <div style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.95rem' }}>Nenhuma tarefa pendente.</div>
          )}
          {groups.map(g => (
            <div key={g.key}>
              {sectionLabel(g.label, g.items.length, g.late)}
              <div style={{ background: 'var(--adm-bg-card)', borderTop: '1px solid var(--adm-border)' }}>{g.items.map(renderRow)}</div>
            </div>
          ))}
          {completed.length > 0 && (
            <div style={{ padding: '16px' }}>
              <button type="button" onClick={() => setShowCompleted(v => !v)} style={{ width: '100%', height: 48, borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.92rem', fontWeight: 700 }}>
                {showCompleted ? 'Ocultar concluídas' : `Ver concluídas (${completed.length})`}
              </button>
            </div>
          )}
          {showCompleted && completed.length > 0 && (
            <div style={{ background: 'var(--adm-bg-card)', borderTop: '1px solid var(--adm-border)' }}>{completed.map(renderRow)}</div>
          )}
        </div>
      ) : (
        <div>
          {/* Mini calendario */}
          <div
            onTouchStart={(e) => { const t = e.touches[0]; monthSwipe.current = { x: t.clientX, y: t.clientY }; }}
            onTouchEnd={(e) => {
              const s = monthSwipe.current; monthSwipe.current = null;
              if (!s) return;
              const t = e.changedTouches[0];
              const dx = t.clientX - s.x; const dy = t.clientY - s.y;
              if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftMonth(dx < 0 ? 1 : -1);
            }}
            data-no-swipe
            style={{ margin: '12px 12px 0', padding: '12px 8px 8px', borderRadius: 18, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 4px 10px' }}>
              <MobileIconButton label="Mês anterior" onClick={() => shiftMonth(-1)} style={{ background: 'transparent' }}><ChevronLeft size={22} /></MobileIconButton>
              <div style={{ flex: 1, textAlign: 'center', fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                {MONTHS[monthCursor.getMonth()]} {monthCursor.getFullYear()}
              </div>
              <MobileIconButton label="Próximo mês" onClick={() => shiftMonth(1)} style={{ background: 'transparent' }}><ChevronRight size={22} /></MobileIconButton>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: 4 }}>
              {WEEKDAYS.map((w, i) => (
                <div key={i} style={{ textAlign: 'center', fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)', paddingBottom: 4 }}>{w}</div>
              ))}
              {monthCells.map((d, i) => {
                if (!d) return <div key={i} />;
                const count = countByDay.get(d) || 0;
                const isSel = d === selectedDay;
                const isToday = d === todayStr;
                const late = count > 0 && d < todayStr;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDay(d)}
                    style={{ position: 'relative', height: 46, border: 'none', background: 'transparent', padding: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, cursor: 'pointer' }}
                  >
                    <span style={{
                      width: 34, height: 34, borderRadius: 17, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.95rem', fontWeight: isToday || isSel ? 800 : 500,
                      background: isSel ? 'var(--adm-accent)' : 'transparent', color: isSel ? '#fff' : isToday ? 'var(--adm-accent)' : 'var(--adm-text-title)',
                      border: isToday && !isSel ? '1.5px solid var(--adm-accent)' : 'none',
                    }}>
                      {Number(d.slice(8))}
                    </span>
                    {count > 0 && (
                      <span style={{ position: 'absolute', top: 1, right: 'calc(50% - 22px)', minWidth: 16, height: 16, padding: '0 4px', borderRadius: 8, background: late ? '#EF4444' : 'var(--adm-accent)', color: '#fff', fontSize: '0.64rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 2px var(--adm-bg-card)' }}>
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Itens do dia escolhido */}
          <div style={{ display: 'flex', alignItems: 'center', padding: '18px 20px 8px' }}>
            <div style={{ flex: 1, fontSize: '0.8rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>
              {formatDayLabel(selectedDay)}
            </div>
            <button type="button" onClick={() => onNewTask(selectedDay)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 34, padding: '0 12px', borderRadius: 17, border: 'none', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.84rem', fontWeight: 700 }}>
              <Plus size={16} /> Nova
            </button>
          </div>
          <div style={{ background: 'var(--adm-bg-card)', borderTop: '1px solid var(--adm-border)' }}>
            {dayItems.length === 0
              ? <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.92rem' }}>Nada neste dia.</div>
              : dayItems.map(renderRow)}
          </div>
        </div>
      )}

      {/* Botao flutuante de nova tarefa (acima da barra inferior) */}
      <button
        type="button"
        onClick={() => onNewTask(mode === 'month' ? selectedDay : undefined)}
        aria-label="Nova tarefa"
        style={{ position: 'fixed', right: 18, bottom: 'calc(var(--f5-nav-space, 0px) + 14px)', zIndex: 800, width: 56, height: 56, borderRadius: 28, border: 'none', background: 'var(--adm-accent)', color: '#fff', boxShadow: '0 8px 24px rgba(0,0,0,0.28)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <Plus size={26} />
      </button>

      <MobileSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros"
        headerAction={activeFilterCount > 0 ? (
          <button type="button" onClick={onResetFilters} style={{ height: 36, padding: '0 12px', border: 'none', background: 'transparent', color: 'var(--adm-accent)', fontSize: '0.92rem', fontWeight: 700 }}>Limpar</button>
        ) : undefined}
        footer={<button type="button" onClick={() => setFiltersOpen(false)} style={{ flex: 1, height: 50, borderRadius: 14, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontSize: '1rem', fontWeight: 700 }}>Ver tarefas</button>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '4px 16px 16px' }}>
          {filters.map(f => (
            <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{f.label}</label>
              <Select value={f.value} onChange={(e) => f.onChange(e.target.value)} style={{ height: 48, fontSize: 16 }}>
                {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </div>
          ))}
        </div>
      </MobileSheet>
    </div>
  );
};
