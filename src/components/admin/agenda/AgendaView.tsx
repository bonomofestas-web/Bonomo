// Agenda do F5 (somente leitura): Dia, 3 e 4 dias, Semana, Mês, Ano e Programação, com agendas
// pessoais, de unidade e de colaboradores (conforme o papel). Tocar num item abre o card existente.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronLeft, ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, X, SlidersHorizontal } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { useUnitScope } from '../../../hooks/useUnitScope';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { useSwipeNav } from '../../../hooks/useSwipeNav';
import { CalendarGrid } from '../../ui/CalendarGrid';
import { Checkbox } from '../../ui/Checkbox';
import { MobileSheet } from '../../ui/MobileSheet';
import { fromLocalDateStr, toLocalDateStr } from '../../../utils/dateUtils';
import { buildVenueAccentMap } from '../../../utils/venueColors';
import { canSeeKindInVenue } from './agendaAccess';
import { AdminTaskDetailModal } from '../AdminTaskDetailModal';
import { ContractQuickViewModal } from '../ContractQuickViewModal';
import { contractService } from '../../../services/contractService';
import { canAccessContractFromAgenda } from '../../../utils/accessPermissions';
import type { AdminTask, Contract, VenueEvent } from '../../../types/admin';
import { AgendaItemSheet } from './AgendaItemSheet';
import { AGENDA_HANDOFF_KEY, handoffPrefs, readHandoff } from './agendaHandoff';
import { AgendaReceipt, hasReceipt } from './AgendaReceipt';
import { PartyBanner, shuffleCovers } from './PartyBanner';
import { AgendaSetupModal } from './AgendaSetupModal';
import { useAgendaMarks } from './useAgendaMarks';
import { MonthYearSwitcher } from '../../ui/MonthYearSwitcher';
import { AiMark, KIND_ICON, MONTHS, MonthView, ScheduleView, TimeGridView, YearView, addDays } from './AgendaViews';
import { AGENDA_KIND_COLORS, KIND_LABEL, STATUS_FILTERS, TASTING_STATUS, ME_KINDS, VENUE_KINDS, type AgendaItem, type AgendaPrefs, type AgendaViewId } from './agendaTypes';
import { useAgendaItems, DEFAULT_ON_KINDS } from './useAgendaItems';
import { AgendaBusinessTree, type TreeVenue } from './AgendaBusinessTree';
import { collaboratorsOfVenues } from '../../../utils/accessPermissions';
import { AgendaSectionsModal } from './AgendaSectionsModal';
import { isUserManager, isUserMaster } from '../../../utils/accessPermissions';
import { isServices } from '../../../utils/segment';
import { AgendaAvailabilityConfigModal } from './AgendaAvailabilityConfigModal';

const VIEW_LABELS: Record<AgendaViewId, string> = { day: 'Dia', days3: '3 dias', month: 'Mês', year: 'Ano', schedule: 'Programação' };
const SHORTCUTS: Record<string, AgendaViewId> = { d: 'day', x: 'days3', m: 'month', y: 'year', a: 'schedule' };
const ME_ALL_ON = Object.fromEntries(ME_KINDS.map(k => [`me:${k.kind}`, true]));
const DEFAULT_PREFS: AgendaPrefs = { calendars: { ...ME_ALL_ON }, view: 'month', showWeekends: true, showCompleted: true, open: {} };
const prefsKey = (userId: string) => `f5_agenda_prefs_${userId}`;
const MUTED = 'var(--adm-text-muted)';
const TITLE = 'var(--adm-text-title)';

interface Props {
  onOpenLead: (leadId: string) => void;
  onNavigateTab: (tab: any) => void;
  /** Aberto pela tela de Degustações: sempre no mês, só com as degustações da unidade ligadas, sem ler nem gravar a preferência da Agenda. */
  tastingsOnly?: boolean;
}

const tastingsPrefs = (venueIds: string[]): AgendaPrefs => ({
  ...DEFAULT_PREFS,
  view: 'month',
  calendars: {
    ...Object.fromEntries(ME_KINDS.map(k => [`me:${k.kind}`, false])),
    ...Object.fromEntries(venueIds.map(id => [`venue:${id}:tasting`, true])),
  },
});

const loadPrefs = (userId: string): AgendaPrefs => {
  try {
    const raw = localStorage.getItem(prefsKey(userId));
    if (raw) {
      const saved = JSON.parse(raw);
      const cals = saved.calendars || {};
      // Preferência antiga ('me' único): liga todas as sub-opções da Minha agenda.
      const hasMeKeys = true;
      void hasMeKeys;
      const view: AgendaViewId = saved.view in VIEW_LABELS ? saved.view : 'days3'; // 'week' e '4 dias' foram removidas
      return { ...DEFAULT_PREFS, ...saved, view, calendars: { ...ME_ALL_ON, ...cals }, open: saved.open || {} };
    }
  } catch { /* preferência inválida: usa o padrão */ }
  return DEFAULT_PREFS;
};

export const AgendaView: React.FC<Props> = ({ onOpenLead, onNavigateTab, tastingsOnly }) => {
  const { collaborators, currentUser, viewingAsCollaborator, leads, tasks, venueEvents, addTask, appointmentTypes, funnels } = useAdminState() as any;
  const { unitVenues: venues } = useUnitScope();
  const me = viewingAsCollaborator || currentUser;
  const userId: string = currentUser?.id || 'anon';
  const mobile = useIsMobile();
  const [availOpen, setAvailOpen] = useState(false);
  // "Configurar" do aviso do topo abre a agenda já na disponibilidade
  useEffect(() => {
    const open = () => { try { sessionStorage.removeItem('f5_open_availability'); } catch { /* ok */ } setAvailOpen(true); };
    try { if (sessionStorage.getItem('f5_open_availability') === '1') open(); } catch { /* ok */ }
    window.addEventListener('f5:open-availability-config', open);
    return () => window.removeEventListener('f5:open-availability-config', open);
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  useState(shuffleCovers); // sorteia as capas a cada abertura da Agenda

  const venueIdsKey = (venues || []).map((v: any) => v.id).join(',');
  // veio de "Ver no calendário": vale só nesta abertura, sem mexer na preferência salva
  const [handoff] = useState(() => (tastingsOnly ? null : readHandoff()));
  useEffect(() => { try { sessionStorage.removeItem(AGENDA_HANDOFF_KEY); } catch { /* ok */ } }, []);
  const startPrefs = (venueIds: string[]) => tastingsOnly ? tastingsPrefs(venueIds) : handoff ? handoffPrefs(loadPrefs(userId), handoff) : loadPrefs(userId);
  const [prefs, setPrefs] = useState<AgendaPrefs>(() => startPrefs((venues || []).map((v: any) => v.id)));
  useEffect(() => { setPrefs(startPrefs(venueIdsKey ? venueIdsKey.split(',') : [])); }, [userId, tastingsOnly, venueIdsKey]);
  const updatePrefs = (patch: Partial<AgendaPrefs>) => setPrefs(p => {
    const next = { ...p, ...patch };
    if (!tastingsOnly && !handoff) { try { localStorage.setItem(prefsKey(userId), JSON.stringify(next)); } catch { /* sem armazenamento */ } }
    return next;
  });
  const toggleCal = (key: string, on: boolean) => updatePrefs({ calendars: { ...prefs.calendars, [key]: on } });
  // Minha agenda e negócios abrem por padrão; pessoas ficam recolhidas.
  const isOpen = (key: string, fallback = true) => prefs.open?.[key] ?? fallback;
  const toggleOpen = (key: string, fallback = true) => updatePrefs({ open: { ...(prefs.open || {}), [key]: !isOpen(key, fallback) } });
  const setGroup = (keys: string[], on: boolean) => updatePrefs({ calendars: { ...prefs.calendars, ...Object.fromEntries(keys.map(k => [k, on])) } });

  const [cursor, setCursor] = useState(() => handoff?.date || toLocalDateStr());
  const [query, setQuery] = useState(handoff?.query || '');
  const [searchOpen, setSearchOpen] = useState(Boolean(handoff?.query));
  const [drawer, setDrawer] = useState(false);
  const [selected, setSelected] = useState<AgendaItem | null>(null);
  const view = prefs.view;

  // Intervalo visível (só ele é calculado para os blocos de disponibilidade).
  const { days, visibleDates, scheduleDates } = useMemo(() => {
    const c = fromLocalDateStr(cursor) || new Date();
    let d: string[] = [];
    if (view === 'day') d = [cursor];
    else if (view === 'days3') d = [0, 1, 2].map(i => addDays(cursor, i));
    const sched = Array.from({ length: 90 }, (_, i) => addDays(cursor, i));
    let vis = d;
    if (view === 'month') { const first = new Date(c.getFullYear(), c.getMonth(), 1); const s = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay()); vis = Array.from({ length: 42 }, (_, i) => toLocalDateStr(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i))); }
    if (view === 'schedule') vis = sched;
    return { days: d, visibleDates: view === 'year' ? [] : vis, scheduleDates: sched };
  }, [cursor, view]);

  const marksView = useAgendaMarks(currentUser?.masterId || currentUser?.id || '', currentUser?.id || '');
  const { items, allItems, byDate, collaborators: viewable, avatars, sections } = useAgendaItems(prefs, visibleDates, marksView.marks);
  const q = query.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!q) return null;
    const m = new Map<string, AgendaItem[]>();
    for (const it of items) if (it.title.toLowerCase().includes(q)) { const l = m.get(it.date); if (l) l.push(it); else m.set(it.date, [it]); }
    return m;
  }, [q, items]);

  const step = (dir: 1 | -1) => {
    const c = fromLocalDateStr(cursor) || new Date();
    if (view === 'month') setCursor(toLocalDateStr(new Date(c.getFullYear(), c.getMonth() + dir, 1)));
    else if (view === 'year') setCursor(toLocalDateStr(new Date(c.getFullYear() + dir, c.getMonth(), 1)));
    else if (view === 'schedule') setCursor(addDays(cursor, 30 * dir));
    else setCursor(addDays(cursor, (view === 'days3' ? 3 : 1) * dir));
  };
  useSwipeNav(rootRef, { enabled: mobile && !searchResults, onSwipeLeft: () => step(1), onSwipeRight: () => step(-1) });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) || e.metaKey || e.ctrlKey || e.altKey) return;
      const v = SHORTCUTS[e.key.toLowerCase()];
      if (v) updatePrefs({ view: v });
      else if (e.key.toLowerCase() === 't') setCursor(toLocalDateStr());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const venueName = (id?: string) => (venues || []).find((v: any) => v.id === id)?.name;
  const ownerNames = (it: AgendaItem) => it.ownerIds.map(id => (collaborators || []).find((c: any) => c.id === id)?.name || (id === me?.id ? me?.name : '')).filter(Boolean) as string[];
  const openSource = (it: AgendaItem) => {
    setSelected(null);
    const s = it.source;
    if (s.type === 'lead') onOpenLead(s.id);
    else if (s.type === 'task') { const t = (s as any).leadId; if (t) onOpenLead(t); else onNavigateTab('tasks'); }
    else if (s.type === 'event') onNavigateTab('venue-events');
    else if (s.type === 'contract') onNavigateTab('contracts');
    else onNavigateTab('appointments');
  };
  const pickDay = (d: string) => { setCursor(d); updatePrefs({ view: 'day' }); };

  // Única criação permitida na Agenda: tarefa pessoal (só do usuário), mesmo fluxo da tarefa do Início.
  const [taskModal, setTaskModal] = useState<AdminTask | null>(null);
  const createPersonalTask = (date?: string, time?: string) => {
    if (!me?.id) return;
    const t: AdminTask = {
      id: crypto.randomUUID(), databaseId: 'default_collabs', title: 'Nova Tarefa', description: '', content: '',
      dueDate: date || cursor, dueTime: time || '', status: 'todo', customStatusId: 'st_todo', priority: 'none', type: 'general',
      createdById: me.id, createdByName: me.name || 'Sistema', assignedToIds: [me.id],
      customProperties: { personal: true }, createdAt: new Date().toISOString(),
    };
    addTask(t);
    setTaskModal(t);
  };

  // Marcação rápida: cria a tarefa pessoal já com o título digitado, sem abrir a janela de tarefa.
  const quickCreate = (date: string, time: string, title: string) => {
    if (!me?.id) return;
    addTask({
      id: crypto.randomUUID(), databaseId: 'default_collabs', title, description: '', content: '',
      dueDate: date, dueTime: time, status: 'todo', customStatusId: 'st_todo', priority: 'none', type: 'general',
      createdById: me.id, createdByName: me.name || 'Sistema', assignedToIds: [me.id],
      customProperties: { personal: true }, createdAt: new Date().toISOString(),
    } as AdminTask);
  };

  // Festa: mesmo resumo da Agenda de Eventos (ContractQuickViewModal), que já respeita as permissões de cada campo.
  const [partySummary, setPartySummary] = useState<{ ev: VenueEvent; contract: Contract } | null>(null);
  const openItem = async (it: AgendaItem) => {
    if (it.source.type === 'task') {
      const t = (tasks || []).find((x: AdminTask) => x.id === it.source.id);
      if (t) { setTaskModal(t); return; }
    }
    if (it.source.type === 'event') {
      const ev = (venueEvents || []).find((x: VenueEvent) => x.id === it.source.id);
      const masterId = currentUser?.masterId || currentUser?.id || '';
      if (ev && masterId) {
        try {
          let ct = ev.clientId ? await contractService.getContractByClientId(ev.clientId, masterId) : null;
          if (!ct) ct = await contractService.getContractById(ev.id, masterId);
          if (ct) { setPartySummary({ ev, contract: ct }); return; }
        } catch { /* sem contrato: cai no detalhe simples */ }
      }
    }
    setSelected(it);
  };

  // Vindo do Início: abre a Agenda no dia da festa, no modo Dia, com o resumo da festa aberto
  useEffect(() => {
    let raw: string | null = null;
    try { raw = sessionStorage.getItem('f5_agenda_open'); sessionStorage.removeItem('f5_agenda_open'); } catch { /* ok */ }
    if (!raw) return;
    try {
      const { date, eventId } = JSON.parse(raw) as { date?: string; eventId?: string };
      if (date && fromLocalDateStr(date)) setCursor(date);
      setPrefs(p => ({ ...p, view: 'day' })); // só para esta abertura: não grava a preferência
      if (eventId) window.setTimeout(() => { void openItem({ id: `event:${eventId}`, source: { type: 'event', id: eventId } } as any); }, 0);
    } catch { /* pedido inválido */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const c = fromLocalDateStr(cursor) || new Date();
  const title = view === 'year' ? String(c.getFullYear())
    : view === 'day' ? `${c.getDate()} de ${MONTHS[c.getMonth()]} de ${c.getFullYear()}`
    : view === 'month' || view === 'schedule' ? `${MONTHS[c.getMonth()]} de ${c.getFullYear()}`
    : (() => { const a = fromLocalDateStr(days[0])!, b = fromLocalDateStr(days[days.length - 1])!; return a.getMonth() === b.getMonth() ? `${MONTHS[a.getMonth()]} de ${a.getFullYear()}` : `${MONTHS[a.getMonth()].slice(0, 3)} – ${MONTHS[b.getMonth()].slice(0, 3)} de ${b.getFullYear()}`; })();

  const accents = useMemo(() => buildVenueAccentMap(venues || []), [venues]);
  const venueList: any[] = VENUE_KINDS.some(k => canSeeKindInVenue(me, k.kind)) ? (venues || []) : [];

  const dot = (color: string) => <span style={{ width: '9px', height: '9px', borderRadius: '3px', background: color, display: 'inline-block', marginRight: '7px', flexShrink: 0 }} />;
  const Section: React.FC<{ id: string; title: React.ReactNode; count?: string; children: React.ReactNode; allOn?: boolean; onAll?: (on: boolean) => void }> = ({ id, title, count, children, allOn, onAll }) => (
    <div style={{ borderBottom: '1px solid var(--adm-border)', paddingBottom: '10px' }}>
      <div role="button" tabIndex={0} onClick={() => toggleOpen(id)} style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', padding: '4px 0', minHeight: '28px' }}>
        <span style={{ flex: 1, fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: MUTED, display: 'inline-flex', alignItems: 'center' }}>{title}</span>
        {count && <span style={{ fontSize: '0.68rem', color: MUTED }}>{count}</span>}
        {onAll && <button type="button" onClick={e => { e.stopPropagation(); onAll(!allOn); }} title={allOn ? 'Desligar todos' : 'Ligar todos'} style={{ border: '1px solid var(--adm-border)', background: 'transparent', color: MUTED, borderRadius: '6px', padding: '1px 7px', fontSize: '0.66rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{allOn ? 'Nenhum' : 'Todos'}</button>}
        <ChevronDown size={14} style={{ transform: isOpen(id) ? 'rotate(180deg)' : 'none', color: MUTED, transition: 'transform .15s' }} />
      </div>
      {isOpen(id) && <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '4px' }}>{children}</div>}
    </div>
  );
  // Degustações: a setinha abre as situações (com a quantidade no período visível) de cada agenda
  const periodDates = new Set(visibleDates);
  const tastingRow = (calKey: string, on: boolean, venueId?: string) => {
    const openKey = `sub:${calKey}`;
    const expanded = prefs.open?.[openKey] ?? false;
    const inPeriod = expanded ? allItems.filter(it => it.kind === 'tasting' && periodDates.has(it.date) && (venueId ? it.venueId === venueId : it.mine)) : [];
    return (
      <div key="tasting" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Checkbox size={14} checked={on} onChange={e => toggleCal(calKey, e.target.checked)} label={<span style={{ display: 'inline-flex', alignItems: 'center' }}>{dot(AGENDA_KIND_COLORS.tasting)}Degustações</span>} />
          </div>
          <button type="button" aria-expanded={expanded} aria-label={expanded ? 'Recolher situações das degustações' : 'Ver situações das degustações'} title="Ver por situação" onClick={() => updatePrefs({ open: { ...(prefs.open || {}), [openKey]: !expanded } })} style={{ background: 'transparent', border: 'none', padding: '2px 4px', cursor: 'pointer', color: MUTED, display: 'inline-flex' }}>
            <ChevronDown size={14} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
          </button>
        </div>
        {expanded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginLeft: '7px', paddingLeft: '14px', borderLeft: '1px solid var(--adm-border)' }}>
            {TASTING_STATUS.map(s => {
              const key = `st:${calKey}:${s.key}`;
              const count = inPeriod.filter(it => it.statusKey === s.key).length;
              return (
                <Checkbox key={s.key} size={13} checked={on && prefs.calendars[key] !== false}
                  // marcar uma situação com a agenda desligada liga a agenda junto
                  onChange={e => updatePrefs({ calendars: { ...prefs.calendars, [key]: e.target.checked, ...(e.target.checked ? { [calKey]: true } : {}) } })}
                  label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem' }}><span style={{ display: 'inline-flex', alignItems: 'center' }}>{dot(s.color)}{s.label}</span>{view !== 'year' && <span style={{ color: MUTED, fontWeight: 700 }}>{count}</span>}</span>} />
              );
            })}
          </div>
        )}
      </div>
    );
  };
  const [sectionsFor, setSectionsFor] = useState<{ id: string; name: string } | null>(null);
  // Seções de cada negócio: nomes e o que existe nele
  const typeLabel = (venueId: string, key: 'visit' | 'tasting') => (appointmentTypes || []).find((t: any) => t.venueId === venueId && t.key === key)?.label;
  const venueKindsOf = (venueId: string) => {
    const sec = sections(venueId);
    return VENUE_KINDS.flatMap(k => {
      if (!canSeeKindInVenue(me, k.kind)) return [];
      if (k.kind === 'party') return sec.events.on ? [{ ...k, label: sec.events.label }] : [];
      if (k.kind === 'deadline') return sec.deadlines.on ? [{ ...k, label: sec.deadlines.label }] : [];
      if (k.kind === 'closing') return sec.closings.on ? [{ ...k, label: sec.closings.label }] : [];
      if (k.kind === 'tasting') return (!isServices() && sec.events.on) || (appointmentTypes || []).some((t: any) => t.venueId === venueId && t.key === 'tasting' && t.isActive) ? [{ ...k, label: typeLabel(venueId, 'tasting') === 'Degustação' || !typeLabel(venueId, 'tasting') ? k.label : typeLabel(venueId, 'tasting')! }] : [];
      if (k.kind === 'visit') { const name = typeLabel(venueId, 'visit'); return [{ ...k, label: !name || name === 'Visita comercial' ? k.label : name }]; }
      return [k];
    });
  };
  const venueOn = (venueId: string, kind: string) => (DEFAULT_ON_KINDS.has(kind) ? prefs.calendars[`venue:${venueId}:${kind}`] !== false : Boolean(prefs.calendars[`venue:${venueId}:${kind}`]));
  const legend: Array<[string, string]> = (['party', 'visit', 'tasting', 'deadline', 'closing', 'appointment', 'task'] as const).flatMap(k => {
    if (k === 'appointment' || k === 'task' || k === 'visit') return [[k, KIND_LABEL[k]] as [string, string]];
    if (k === 'tasting') return isServices() ? [] : [[k, KIND_LABEL[k]] as [string, string]];
    const key = k === 'party' ? 'events' : k === 'deadline' ? 'deadlines' : 'closings';
    const found = (venues || []).map((v: any) => sections(v.id)[key]).find((x: any) => x.on);
    return found ? [[k, k === 'party' && found.label === 'Festas' ? KIND_LABEL.party : found.label] as [string, string]] : [];
  });
  const meKinds = ME_KINDS.filter(k => !(isServices() && k.kind === 'tasting'));
  const meKeys = meKinds.map(k => `me:${k.kind}`);
  const meOn = meKeys.filter(k => prefs.calendars[k] !== false).length;
  // um bloco por negócio: agendas, colaboradores e avatares dele
  const periodShown = new Set(view === 'schedule' ? scheduleDates : visibleDates);
  const treeVenues: TreeVenue[] = (venues || []).map((v: any) => ({
    id: v.id, name: v.name, color: accents.get(v.id)?.color || '#3B82F6',
    kinds: (venueList.length ? venueKindsOf(v.id) : []).map(k => {
      const key = `venue:${v.id}:${k.kind}`;
      return { key, on: venueOn(v.id, k.kind), node: k.kind === 'tasting' ? tastingRow(key, Boolean(prefs.calendars[key]), v.id) : <Checkbox size={14} checked={venueOn(v.id, k.kind)} onChange={e => toggleCal(key, e.target.checked)} label={<span style={{ display: 'inline-flex', alignItems: 'center' }}>{dot(AGENDA_KIND_COLORS[k.kind])}{k.label}</span>} /> };
    }),
    people: collaboratorsOfVenues(viewable as any[], v.id).map((c: any) => ({ id: c.id, name: c.name, avatarUrl: c.avatarUrl })),
    avatars: avatars.filter(a => a.funnelIds.some(id => (funnels || []).some((f: any) => f.id === id && f.venueId === v.id)))
      .map(a => ({ id: a.id, name: a.name, avatarUrl: a.avatarUrl, count: allItems.filter(it => it.agentId === a.id && it.venueId === v.id && periodShown.has(it.date)).length })),
  })).filter((v: TreeVenue) => v.kinds.length || v.people.length || v.avatars.length);

  const [setupOpen, setSetupOpen] = useState(false);
  const isOwner = Boolean(me?.id) && me.id === (currentUser?.masterId || currentUser?.id);

  const sidebar = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.82rem' }}>
      {!mobile && <button type="button" onClick={() => createPersonalTask()} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', minHeight: '40px', borderRadius: '10px', border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}><Plus size={16} />Tarefa pessoal</button>}
      <button type="button" onClick={() => { setDrawer(false); setAvailOpen(true); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', minHeight: '40px', borderRadius: '10px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}><CalendarClock size={16} />Disponibilidade</button>
      {!tastingsOnly && <button type="button" onClick={() => { setDrawer(false); setSetupOpen(true); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', minHeight: '40px', borderRadius: '10px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}><SlidersHorizontal size={16} />Configurar agenda</button>}
      {!mobile && <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '8px' }}><CalendarGrid key={cursor.slice(0, 7)} value={cursor} onSelect={d => setCursor(d)} showToday={false} /></div>}
      <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Section id="me" title="Minha agenda" count={`${meOn}/${meKinds.length}`}>
          <Checkbox size={14} checked={meOn === meKinds.length} indeterminate={meOn > 0 && meOn < meKinds.length} onChange={e => setGroup(meKeys, e.target.checked)} label="Tudo" />
          {meKinds.map(k => k.kind === 'tasting' ? tastingRow('me:tasting', prefs.calendars['me:tasting'] !== false) : <Checkbox key={k.kind} size={14} checked={prefs.calendars[`me:${k.kind}`] !== false} onChange={e => toggleCal(`me:${k.kind}`, e.target.checked)} label={<span style={{ display: 'inline-flex', alignItems: 'center' }}>{dot(AGENDA_KIND_COLORS[k.kind])}{k.label}</span>} />)}
        </Section>
        <AgendaBusinessTree venues={treeVenues} calendars={prefs.calendars} isOpen={isOpen} toggleOpen={toggleOpen}
          setCalendars={patch => updatePrefs({ calendars: { ...prefs.calendars, ...patch } })}
          settings={(isUserMaster(me) || isUserManager(me)) ? (id, name) => <button type="button" onClick={() => setSectionsFor({ id, name })} style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', color: 'var(--adm-accent)', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>Nomes e seções</button> : undefined} />
        <Section id="status" title="Situação dos agendamentos" count="">
          {STATUS_FILTERS.map(f => {
            const on = prefs.statuses ? prefs.statuses[f.key] !== false : !(prefs.showCanceled === false && ['cancelled', 'rescheduled', 'no_show'].includes(f.key));
            return <Checkbox key={f.key} size={14} checked={on} onChange={e => updatePrefs({ statuses: { ...Object.fromEntries(STATUS_FILTERS.map(x => [x.key, prefs.statuses ? prefs.statuses[x.key] !== false : !(prefs.showCanceled === false && ['cancelled', 'rescheduled', 'no_show'].includes(x.key))])), [f.key]: e.target.checked } })} label={<span style={{ display: 'inline-flex', alignItems: 'center' }}>{dot(f.color)}{f.label}</span>} />;
          })}
        </Section>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <Checkbox size={14} checked={prefs.showWeekends} onChange={e => updatePrefs({ showWeekends: e.target.checked })} label="Mostrar fins de semana" />
          <Checkbox size={14} checked={prefs.showCompleted} onChange={e => updatePrefs({ showCompleted: e.target.checked })} label="Mostrar concluídos" />
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px', fontSize: '0.7rem', color: MUTED, padding: '0 4px' }}>
        {legend.map(([k, label]) => { const Icon = KIND_ICON[k as AgendaItem['kind']]; return <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><Icon size={12} color={AGENDA_KIND_COLORS[k]} />{label}</span>; })}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><AiMark />Avatar de IA</span>
      </div>
    </div>
  );

  const btn: React.CSSProperties = { background: 'transparent', border: 'none', color: TITLE, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '6px', minWidth: '32px', minHeight: '32px', borderRadius: '8px' };
  const mobileViews = Object.keys(VIEW_LABELS) as AgendaViewId[];
  const segViews = Object.keys(VIEW_LABELS) as AgendaViewId[];

  // Resumo das degustações do período visível, por situação.
  const tastingSummary = useMemo(() => {
    if (view === 'year') return '';
    const label: Record<string, string> = { scheduled: 'agendadas', confirmed: 'confirmadas', completed: 'realizadas', no_show: 'não compareceram', cancelled: 'canceladas', rescheduled: 'remarcadas' };
    const seen = new Set(visibleDates);
    const counts: Record<string, number> = {};
    let total = 0;
    for (const it of items) {
      if (it.kind !== 'tasting' || !seen.has(it.date)) continue;
      const st = it.apptStatus || (it.done ? 'completed' : 'scheduled');
      counts[st] = (counts[st] || 0) + 1; total++;
    }
    if (!total) return '';
    const parts = Object.keys(label).filter(k => counts[k]).map(k => `${counts[k]} ${label[k]}`);
    return `${total} degustaç${total === 1 ? 'ão' : 'ões'} no período: ${parts.join(', ')}`;
  }, [items, visibleDates, view]);

  let body: React.ReactNode;
  if (searchResults) {
    body = <ScheduleView dates={[...searchResults.keys()].sort()} byDate={searchResults} mobile={mobile} onOpen={openItem} emptyText="Nenhum item encontrado." />;
  } else if (view === 'month') body = <MonthView cursor={cursor} byDate={byDate} showWeekends={prefs.showWeekends} mobile={mobile} onOpen={openItem} onPickDay={mobile ? setCursor : pickDay} onCreate={createPersonalTask} />;
  else if (view === 'year') body = <YearView year={c.getFullYear()} byDate={byDate} mobile={mobile} onPickMonth={d => { setCursor(d); updatePrefs({ view: 'month' }); }} onPickDay={pickDay} />;
  else if (view === 'schedule') body = <ScheduleView dates={scheduleDates} byDate={byDate} mobile={mobile} onOpen={openItem} emptyText="Nada agendado nos próximos 60 dias. Ligue mais agendas na lateral para ver outros itens." />;
  else body = <TimeGridView days={days} byDate={byDate} mobile={mobile} onOpen={openItem} onPickDay={pickDay} onCreate={createPersonalTask} onQuickCreate={quickCreate} />;

  const pill: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '10px' };
  const titleNode = (view === 'month' || view === 'schedule') && !mobile
    ? <MonthYearSwitcher year={c.getFullYear()} month={c.getMonth()} onChange={(y, m) => setCursor(toLocalDateStr(new Date(y, m, 1)))} label={title} style={{ fontSize: '1.15rem', textTransform: 'capitalize', color: TITLE }} />
    : <span>{title}</span>;

  return (
    <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: mobile ? '10px' : '16px 24px 0', gap: '12px' }}>
      {/* Altura presa à tela: o menu lateral fica parado e só a agenda (section) rola */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, alignItems: 'stretch', gap: '18px' }}>
        {!mobile && isOpen('sidebar') && <aside className="hide-scrollbar" style={{ width: '256px', flexShrink: 0, overflowY: 'auto', minHeight: 0, paddingBottom: '16px' }}>{sidebar}</aside>}
        <section style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <header style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: mobile ? 'nowrap' : 'wrap' }}>
            {mobile && <button type="button" aria-label="Menu da agenda" onClick={() => setDrawer(true)} style={btn}><Menu size={20} /></button>}
            {!mobile && <button type="button" aria-label={isOpen('sidebar') ? 'Recolher painel lateral' : 'Abrir painel lateral'} title={isOpen('sidebar') ? 'Recolher painel lateral' : 'Abrir painel lateral'} onClick={() => toggleOpen('sidebar')} style={{ ...btn, ...pill }}>{isOpen('sidebar') ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}</button>}
            {!mobile && (
              <div style={pill}>
                <button type="button" onClick={() => setCursor(toLocalDateStr())} style={{ ...btn, padding: '6px 14px', fontWeight: 700, fontSize: '0.82rem' }}>Hoje</button>
                <span style={{ width: '1px', height: '18px', background: 'var(--adm-border)' }} />
                <button type="button" aria-label="Anterior" onClick={() => step(-1)} style={btn}><ChevronLeft size={18} /></button>
                <button type="button" aria-label="Próximo" onClick={() => step(1)} style={btn}><ChevronRight size={18} /></button>
              </div>
            )}
            <h2 style={{ margin: 0, flex: 1, fontSize: mobile ? '1.05rem' : '1.15rem', fontWeight: 800, color: TITLE, textTransform: 'capitalize', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titleNode}</h2>
            {searchOpen || !mobile ? (
              <div style={{ ...pill, gap: '6px', padding: '0 10px' }}>
                <Search size={14} color="var(--adm-text-muted)" />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar na agenda" aria-label="Buscar na agenda" style={{ background: 'transparent', border: 'none', outline: 'none', color: TITLE, padding: '7px 0', width: mobile ? '120px' : '170px', fontSize: mobile ? '16px' : '0.85rem' }} />
                {query && <button type="button" aria-label="Limpar busca" onClick={() => { setQuery(''); setSearchOpen(false); }} style={{ ...btn, padding: 0, minWidth: 'auto', minHeight: 'auto' }}><X size={14} /></button>}
              </div>
            ) : <button type="button" aria-label="Buscar" onClick={() => setSearchOpen(true)} style={btn}><Search size={18} /></button>}
            {mobile && <button type="button" onClick={() => setCursor(toLocalDateStr())} style={{ ...btn, fontWeight: 700, fontSize: '0.8rem', color: 'var(--adm-accent)' }}>Hoje</button>}
            {(mobile || !isOpen('sidebar')) && <button type="button" onClick={() => createPersonalTask()} aria-label="Nova tarefa pessoal" title="Nova tarefa pessoal" style={{ ...btn, background: 'var(--adm-accent)', color: '#fff', padding: mobile ? '6px' : '6px 12px', gap: '6px', fontWeight: 700, fontSize: '0.8rem' }}><Plus size={16} />{!mobile && 'Tarefa pessoal'}</button>}
            {!mobile && (
              <div style={{ ...pill, padding: '3px', gap: '2px' }}>
                {segViews.map(v => (
                  <button key={v} type="button" onClick={() => updatePrefs({ view: v })} style={{ ...btn, padding: '5px 12px', fontSize: '0.8rem', fontWeight: 700, background: v === view ? 'var(--adm-accent-bg)' : 'transparent', color: v === view ? 'var(--adm-accent)' : MUTED }}>{VIEW_LABELS[v]}</button>
                ))}
              </div>
            )}
          </header>
          {tastingSummary && <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>{tastingSummary}</div>}
          <div style={mobile ? { flex: '1 0 auto', display: 'flex', flexDirection: 'column' } : { flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', paddingBottom: '16px' }}>{body}</div>
        </section>
      </div>

      {mobile && (
        <MobileSheet open={drawer} onClose={() => setDrawer(false)} title="Agenda" full>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '14px' }}>
            {mobileViews.map(v => <button key={v} type="button" onClick={() => { updatePrefs({ view: v }); setDrawer(false); }} style={{ padding: '6px 12px', borderRadius: '16px', border: '1px solid var(--adm-border)', background: v === view ? 'var(--adm-accent)' : 'transparent', color: v === view ? '#fff' : TITLE, cursor: 'pointer', minHeight: '36px' }}>{VIEW_LABELS[v]}</button>)}
          </div>
          {sidebar}
        </MobileSheet>
      )}
      <AdminTaskDetailModal isOpen={Boolean(taskModal)} onClose={() => setTaskModal(null)} task={taskModal} onOpenLead={onOpenLead} isHomeContext />
      {partySummary && (
        <ContractQuickViewModal
          contract={partySummary.contract}
          banner={(() => { const it = allItems.find(x => x.id === `event:${partySummary.ev.id}`); return it ? <PartyBanner title={it.title} type={it.subtitle} date={it.date} cover={it.cover} height={160} /> : undefined; })()}
          eventStart={partySummary.ev.startTime}
          eventEnd={partySummary.ev.endTime}
          onClose={() => setPartySummary(null)}
          onAccessContract={canAccessContractFromAgenda(currentUser) ? () => { const id = partySummary.contract.id; setPartySummary(null); window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'contracts', contractId: id } })); } : undefined}
        />
      )}
      {availOpen && <AgendaAvailabilityConfigModal onClose={() => setAvailOpen(false)} />}
      {setupOpen && <AgendaSetupModal venues={venues || []} sections={sections} view={marksView} isOwner={isOwner} canManage={isUserMaster(me) || isUserManager(me)} onClose={() => setSetupOpen(false)} />}
      {sectionsFor && <AgendaSectionsModal venueId={sectionsFor.id} venueName={sectionsFor.name} value={sections(sectionsFor.id)} onClose={() => setSectionsFor(null)} />}
      {(() => {
        const current = selected ? allItems.find(x => x.id === selected.id) || selected : null;
        if (current && hasReceipt(current, leads || [])) return <AgendaReceipt item={current} onClose={() => setSelected(null)} onOpenLead={onOpenLead} onOpenSchedule={() => onNavigateTab('post-sale-visits-tastings')} />;
        return <AgendaItemSheet item={current} mobile={mobile} venueName={venueName(selected?.venueId)} ownerNames={selected ? ownerNames(selected) : []} onClose={() => setSelected(null)} onOpenSource={openSource} onOpenLead={onOpenLead} onPickAppt={id => { const it = items.find((x: AgendaItem) => x.apptId === id); if (it) setSelected(it); }} />;
      })()}
    </div>
  );
};

export default AgendaView;
