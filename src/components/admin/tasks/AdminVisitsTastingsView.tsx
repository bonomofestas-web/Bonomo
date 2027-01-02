import { Select, DateField } from '../../ui';
import React, { useState, useMemo, useEffect } from 'react';
import { VisitsTastingsTable } from './VisitsTastingsTable';
import {
  Calendar, Search, RotateCcw,
  CheckCircle2, Clock, Check, Building2, Users,
  CalendarDays, Ticket, Settings2, ArrowUpRight, Plus, ChevronDown, Maximize2, X, XCircle, UserX, ChevronLeft, ChevronRight, List, Table2
} from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { AdminScheduleCommitmentModal } from '../AdminScheduleCommitmentModal';
import { canManageCommercial, canDeleteAppointment, collaboratorsOfVenues } from '../../../utils/accessPermissions';
import { HostSelect } from './HostSelect';
import { AdminAgendaAvailabilityModal } from '../AdminAgendaAvailabilityModal';
import { AdminAppointmentReceiptModal } from '../AdminAppointmentReceiptModal';
import type { CommercialCommitmentType } from '../../../types/admin';
import { toast } from 'sonner';
import { isPastAppointment, isPresenceTooEarly, PRESENCE_TOO_EARLY_MESSAGE } from '../../../utils/commitmentAccess';
import { isServices } from '../../../utils/segment';
import { isStandardKey } from '../../../utils/standardFormats';
import { AGENDA_HANDOFF_KEY, type AgendaHandoff } from '../agenda/agendaHandoff';

export type VisitStatus = 'confirmed' | 'scheduled' | 'completed' | 'rescheduled' | 'cancelled' | 'no_show';

/** Status do banco -> status da tela. Remarcação nova (reschedule_target) conta como agendada. */
const visitStatusOf = (raw: unknown): VisitStatus => {
  const v = String(raw || '').toLowerCase();
  if (v === 'completed' || v === 'done') return 'completed';
  if (v === 'cancelled' || v === 'canceled') return 'cancelled';
  if (v === 'no_show') return 'no_show';
  if (v === 'confirmed') return 'confirmed';
  if (v === 'rescheduled') return 'rescheduled';
  return 'scheduled';
};

/** Uma cor por status, para ler a agenda de relance. */
const VISIT_STATUS_STYLE: Record<VisitStatus, { label: string; color: string; bg: string; border: string; hint: string; Icon: React.ComponentType<{ size?: number }> }> = {
  scheduled: { label: 'Agendado', color: 'var(--brand, #2563EB)', bg: 'rgba(var(--brand-rgb, 37, 99, 235), 0.12)', border: 'rgba(var(--brand-rgb, 37, 99, 235), 0.35)', hint: 'Aguardando comparecimento', Icon: Clock },
  confirmed: { label: 'Confirmado', color: '#0D9488', bg: 'rgba(13, 148, 136, 0.13)', border: 'rgba(13, 148, 136, 0.35)', hint: 'Presença confirmada', Icon: CheckCircle2 },
  rescheduled: { label: 'Remarcado', color: '#9333EA', bg: 'rgba(147, 51, 234, 0.13)', border: 'rgba(147, 51, 234, 0.35)', hint: 'Foi para outra data', Icon: RotateCcw },
  cancelled: { label: 'Cancelado', color: '#DC2626', bg: 'rgba(220, 38, 38, 0.12)', border: 'rgba(220, 38, 38, 0.35)', hint: 'Não vai acontecer', Icon: XCircle },
  completed: { label: 'Compareceu', color: '#16A34A', bg: 'rgba(22, 163, 74, 0.16)', border: 'rgba(22, 163, 74, 0.4)', hint: 'Cliente compareceu', Icon: Check },
  no_show: { label: 'Faltou', color: '#EA580C', bg: 'rgba(234, 88, 12, 0.13)', border: 'rgba(234, 88, 12, 0.35)', hint: 'Cliente não compareceu', Icon: UserX },
};

const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDaysStr = (ymd: string, n: number) => { const d = new Date(`${ymd}T12:00:00`); d.setDate(d.getDate() + n); return ymdOf(d); };

export interface VisitOrTastingItem {
  id: string;
  type: string;
  typeLabel: string;
  voucherCode: string;
  title: string;
  clientName: string;
  phone: string;
  venueId: string;
  venueName: string;
  space: string;
  date: string;
  time: string;
  relativeTime: string;
  isToday: boolean;
  status: VisitStatus;
  statusLabel: string;
  closerName: string;
  closerAvatar: string;
  pax: number;
  paxLabel: string;
  notes?: string;
  leadOrigin?: string;
  contractRef?: string | null;
  leadId?: string;
  closerPhoto?: string;
  /** Veio do compromisso gravado no lead (e não da tabela de agendamentos) */
  leadSource?: 'visit' | 'tasting';
}

interface AdminVisitsTastingsViewProps {
  onOpenLead?: (leadId: string) => void;
  onNavigateTab?: (tab: string) => void;
}

export const AdminVisitsTastingsView: React.FC<AdminVisitsTastingsViewProps> = ({
  onOpenLead,
  onNavigateTab,
}) => {
  const { 
    venues = [], 
    collaborators = [], 
    currentUser, 
    activeVenueId, 
    setActiveVenueId, 
    tasks = [], 
    appointments = [], 
    leads = [],
    updateAppointment,
    updateLeadData,
    updateCommercialCommitment,
    addTask,
    appointmentTypes,
    typesForVenue,
    appointmentTypeLabel,
  } = useAdminState();

  // Navigation tabs: 'all' | 'visits' | 'tastings' | 'history'
  const [currentTab, setCurrentTab] = useState<string>('all');

  // Unified Filter Controls
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVenueFilter, setSelectedVenueFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('all');
  // Janela de 7 dias da agenda: navega para trás (retroativo) e para frente
  // Modos: lista (semana operacional) e tabela (todo o histórico, editável). O calendário é a Agenda.
  const [viewMode, setViewMode] = useState<'list' | 'table'>('list');
  const [scheduleMenu, setScheduleMenu] = useState(false);
  // chegou pelo comprovante da Agenda: abre na data, com o agendamento marcado
  // só os que passaram da hora sem ninguém registrar o que aconteceu, de qualquer data
  const [onlyPending, setOnlyPending] = useState(false);
  const [focus, setFocus] = useState<{ id?: string; leadId?: string; date: string; time?: string } | null>(null);
  // Filtros ficam recolhidos atrás da engrenagem para sobrar espaço ao conteúdo
  const [tableFull, setTableFull] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => { try { return localStorage.getItem('f5_visits_filters_open') === '1'; } catch { return false; } });
  const [windowStart, setWindowStart] = useState<string>(() => ymdOf(new Date()));
  // SDR e Especialista abrem a tela já filtrada nos próprios agendamentos
  const isSdrOrCloser = ['sdr', 'closer'].includes(String(currentUser?.role || '').toLowerCase()) || Boolean((currentUser as any)?.jobRoles?.some((r: string) => r === 'comercial:sdr' || r === 'comercial:closer'));
  const [selectedCloserFilter, setSelectedCloserFilter] = useState<string>(isSdrOrCloser ? 'mine' : 'all');

  // Modals state
  const [selectedVoucherModal, setSelectedVoucherModal] = useState<VisitOrTastingItem | null>(null);
  const [isCommitmentModalOpen, setIsCommitmentModalOpen] = useState(false);
  const [commitmentModalType, setCommitmentModalType] = useState<CommercialCommitmentType>('visit');
  // Tipos de agendamento disponíveis (da unidade escolhida; sem unidade escolhida, a união das unidades)
  const typeFilterOptions = React.useMemo(() => {
    const venueIds = activeVenueId && activeVenueId !== 'all' ? [activeVenueId] : venues.map(v => v.id);
    const seen = new Map<string, string>();
    venueIds.forEach(id => typesForVenue(id).filter(t => t.area === 'comercial').forEach(t => { if (!seen.has(t.key)) seen.set(t.key, t.label); }));
    return Array.from(seen, ([key, label]) => ({ key, label }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentTypes, venues, activeVenueId]);
  const scheduleTypeOptions = typeFilterOptions.filter(t => !(t.key === 'tasting' && isServices()));
  const [isAgendaModalOpen, setIsAgendaModalOpen] = useState(false);

  // ── 1. DADOS 100% REAIS E BLINDADOS POR MASTER_ID (ZERO MOCK) ──
  const appointmentsList = useMemo<VisitOrTastingItem[]>(() => {
    const list: VisitOrTastingItem[] = [];
    const seenKeys = new Set<string>();
    // mesmo compromisso vindo de fontes diferentes (agendamento, lead, tarefa): lead|tipo|data|hora
    const seenSlots = new Set<string>();
    const slotOf = (leadId: string | undefined, kind: string, date?: string, time?: string) => (leadId && date ? `${leadId}|${kind}|${date}|${String(time || '').slice(0, 5)}` : '');

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // A. Agendamentos da tabela oficial appointments do Supabase
    (appointments || []).forEach(app => {
      if (!app.id) return;
      const key = `app-${app.id}`;
      if (seenKeys.has(key)) return;
      
      const typeStr = (app.category || (app as any).type || app.title || '').toLowerCase();
      const customKey = typeStr.startsWith('tipo:') ? typeStr.slice(5) : '';
      const isVisit = !customKey && (typeStr.includes('visit') || typeStr.includes('visita'));
      const isTasting = !customKey && (typeStr.includes('degust') || typeStr.includes('tasting'));
      if (!isVisit && !isTasting && !customKey) return;

      seenKeys.add(key);
      const vObj = venues.find(v => v.id === app.venueId);
      const collab = collaborators.find(c => c.id === app.responsibleCollaboratorId);
      const closerName = app.responsibleName || collab?.name || 'Equipe Bonomo';
      const closerAvatar = closerName.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
      const clientName = app.leadName || (leads || []).find(l => l.id === app.leadId)?.name || app.debutanteName || 'Cliente Bonomo';
      const slotA = slotOf(app.leadId, customKey || (isTasting ? 'tasting' : 'visit'), app.date, app.time);
      if (slotA) seenSlots.add(slotA);
      const isToday = Boolean(app.date && app.date === todayStr);
      const rawPax = app.pax || app.guestsCount || 3;
      const cleanPax = Math.max(1, rawPax);

      const st = visitStatusOf(app.status);

      const prefix = customKey ? 'AGX' : isTasting ? 'AGD' : 'AGV';
      const customLabel = customKey ? appointmentTypeLabel(customKey, app.venueId) : '';
      const code = (app as any).voucherCode || (app as any).receiptCode || `${prefix}-${app.id.slice(0, 5).toUpperCase()}`;

      list.push({
        id: app.id,
        type: customKey || (isTasting ? 'tasting' : 'visit'),
        typeLabel: customKey ? customLabel : isTasting ? 'Degustação Gastronômica' : 'Visita Comercial',
        voucherCode: code.replace('#', ''),
        title: app.title || (customKey ? `${customLabel} • ${clientName}` : isTasting ? `Degustação VIP • ${clientName}` : `Visita Comercial • ${clientName}`),
        clientName,
        phone: app.responsiblePhone || '',
        venueId: app.venueId || vObj?.id || '',
        venueName: vObj?.name || app.location || 'Negócio',
        space: vObj?.name || 'Negócio',
        date: app.date || todayStr,
        time: app.time || '',
        relativeTime: isToday ? `Hoje às ${app.time || 'horário a definir'}` : `${app.date} às ${app.time || 'horário a definir'}`,
        isToday,
        status: st,
        statusLabel: VISIT_STATUS_STYLE[st].label,
        closerName,
        closerAvatar,
        pax: cleanPax,
        paxLabel: `${cleanPax} ${cleanPax === 1 ? 'convidado' : 'convidados'}`,
        notes: app.notes,
        leadId: app.leadId,
      });
    });

    // B. Compromissos comerciais gravados nos Leads reais
    (leads || []).forEach(l => {
      const vObj = venues.find(v => v.id === l.venueId);
      const sdrOrCloser = collaborators.find(c => c.id === l.sdrId || c.id === l.closerId || c.name === l.sdrName);

      if (l.visitCommitment && l.visitCommitment.scheduled && l.visitCommitment.date) {
        const key = `lead-vst-${l.id}`;
        const slotV = slotOf(l.id, 'visit', l.visitCommitment.date, l.visitCommitment.time);
        if (!seenKeys.has(key) && !(slotV && seenSlots.has(slotV))) {
          if (slotV) seenSlots.add(slotV);
          seenKeys.add(key);
          const isToday = l.visitCommitment.date === todayStr;
          const closerName = l.visitCommitment.responsibleName || sdrOrCloser?.name || l.sdrName || 'Equipe Bonomo';
          const closerAvatar = closerName.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
          const cleanPax = Math.max(1, l.visitCommitment.pax || 3);
          const st = visitStatusOf(l.visitCommitment.status);

          list.push({
            id: l.visitCommitment.id || key,
            leadSource: 'visit',
            type: 'visit',
            typeLabel: 'Visita Comercial',
            voucherCode: `AGV-${l.id.slice(0, 5).toUpperCase()}`,
            title: `Visita Comercial • ${l.name}`,
            clientName: l.name,
            phone: l.phone,
            venueId: l.venueId || vObj?.id || '',
            venueName: vObj?.name || 'Negócio',
            space: vObj?.name || 'Negócio',
            date: l.visitCommitment.date,
            time: l.visitCommitment.time || '',
            relativeTime: isToday ? `Hoje às ${l.visitCommitment.time || 'horário a definir'}` : `${l.visitCommitment.date} às ${l.visitCommitment.time || 'horário a definir'}`,
            isToday,
            status: st,
            statusLabel: VISIT_STATUS_STYLE[st].label,
            closerName,
            closerAvatar,
            pax: cleanPax,
            paxLabel: `${cleanPax} ${cleanPax === 1 ? 'convidado' : 'convidados'}`,
            notes: l.visitCommitment.notes,
            leadId: l.id,
          });
        }
      }

      if (l.tastingCommitment && l.tastingCommitment.scheduled && l.tastingCommitment.date) {
        const key = `lead-tst-${l.id}`;
        const slotT = slotOf(l.id, 'tasting', l.tastingCommitment.date, l.tastingCommitment.time);
        if (!seenKeys.has(key) && !(slotT && seenSlots.has(slotT))) {
          if (slotT) seenSlots.add(slotT);
          seenKeys.add(key);
          const isToday = l.tastingCommitment.date === todayStr;
          const closerName = l.tastingCommitment.responsibleName || sdrOrCloser?.name || l.sdrName || 'Equipe Bonomo';
          const closerAvatar = closerName.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
          const cleanPax = Math.max(1, l.tastingCommitment.pax || 3);
          const st = visitStatusOf(l.tastingCommitment.status);

          list.push({
            leadSource: 'tasting',
            id: l.tastingCommitment.id || key,
            type: 'tasting',
            typeLabel: 'Degustação Gastronômica',
            voucherCode: `AGD-${l.id.slice(0, 5).toUpperCase()}`,
            title: `Degustação Gastronômica • ${l.name}`,
            clientName: l.name,
            phone: l.phone,
            venueId: l.venueId || vObj?.id || '',
            venueName: vObj?.name || 'Negócio',
            space: vObj?.name || 'Negócio',
            date: l.tastingCommitment.date,
            time: l.tastingCommitment.time || '',
            relativeTime: isToday ? `Hoje às ${l.tastingCommitment.time || 'horário a definir'}` : `${l.tastingCommitment.date} às ${l.tastingCommitment.time || 'horário a definir'}`,
            isToday,
            status: st,
            statusLabel: VISIT_STATUS_STYLE[st].label,
            closerName,
            closerAvatar,
            pax: cleanPax,
            paxLabel: `${cleanPax} ${cleanPax === 1 ? 'convidado' : 'convidados'}`,
            notes: l.tastingCommitment.notes,
            leadId: l.id,
          });
        }
      }
    });

    // C. Tarefas de Visita/Degustação reais
    (tasks || []).forEach(t => {
      const typeStr = (t.customType || t.type || t.title || '').toLowerCase();
      if (!typeStr.includes('visita') && !typeStr.includes('degust')) return;
      const key = `task-${t.id}`;
      if (seenKeys.has(key) || (t.id && seenKeys.has(`app-${t.id}`))) return;
      const slotTask = slotOf(t.leadId || (t.customProperties as any)?.leadId, typeStr.includes('degust') ? 'tasting' : 'visit', t.dueDate, t.dueTime);
      if (slotTask && seenSlots.has(slotTask)) return;
      seenKeys.add(key);

      const isTasting = typeStr.includes('degust');
      const vObj = venues.find(v => v.id === t.venueId);
      const isToday = Boolean(t.dueDate && t.dueDate === todayStr);
      const closerName = t.customProperties?.closerName || t.createdByName || 'Consultor F5';
      const closerAvatar = closerName.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase();
      const cleanPax = Math.max(1, t.customProperties?.pax || 3);

      let st = visitStatusOf(t.status);
      if (st === 'scheduled' && (t.customProperties as any)?.confirmed) st = 'confirmed';

      list.push({
        id: t.id,
        type: isTasting ? 'tasting' : 'visit',
        typeLabel: isTasting ? 'Degustação Gastronômica' : 'Visita Comercial',
        voucherCode: (t.customProperties?.receiptCode?.replace('#', '') || `${isTasting ? 'AGD' : 'AGV'}-${t.id.slice(0, 5).toUpperCase()}`),
        title: t.title,
        clientName: t.customProperties?.leadName || t.leadName || 'Cliente Convidado',
        phone: t.customProperties?.leadPhone || '',
        venueId: t.venueId || vObj?.id || '',
        venueName: vObj?.name || 'Negócio',
        space: vObj?.name || 'Negócio',
        date: t.dueDate || todayStr,
        time: t.dueTime || '',
        relativeTime: isToday ? `Hoje às ${t.dueTime || 'horário a definir'}` : `${t.dueDate} às ${t.dueTime || 'horário a definir'}`,
        isToday,
        status: st,
        statusLabel: VISIT_STATUS_STYLE[st].label,
        closerName,
        closerAvatar,
        pax: cleanPax,
        paxLabel: `${cleanPax} ${cleanPax === 1 ? 'convidado' : 'convidados'}`,
        notes: t.description,
        leadId: t.leadId,
      });
    });

    return list.map(i => ({ ...i, closerPhoto: collaborators.find(c => c.name === i.closerName)?.avatarUrl || undefined }));
  }, [appointments, leads, tasks, venues, collaborators]);

  // Ações Rápidas
  const handleQuickConfirm = (itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (updateAppointment) {
      updateAppointment(itemId, { status: 'confirmed' });
    }
    toast.success('Presença confirmada com sucesso!');
  };

  // marcar presença, remarcar ou editar: SDR e especialista do agendamento, gerência comercial e direção; os demais só veem
  const canAct = (it: VisitOrTastingItem) => {
    if (canManageCommercial(currentUser)) return true;
    const appt: any = (appointments || []).find(a => a.id === it.id);
    const lead: any = it.leadId ? (leads || []).find(x => x.id === it.leadId) : undefined;
    return Boolean(currentUser?.id) && [appt?.responsibleCollaboratorId, appt?.sdrId, lead?.sdrId, lead?.closerId].includes(currentUser!.id);
  };
  const isEditableItem = (it: VisitOrTastingItem) => (Boolean(it.leadSource) || (appointments || []).some(a => a.id === it.id)) && canAct(it);
  /** Data, hora, convidados e observação: na agenda ou, quando o compromisso só existe na ficha, no próprio lead. */
  const updateItem = (id: string, patch: Record<string, any>) => {
    const it = appointmentsList.find(x => x.id === id);
    if (it?.leadSource && it.leadId) {
      const l = (leads || []).find(x => x.id === it.leadId);
      const c = it.leadSource === 'visit' ? l?.visitCommitment : l?.tastingCommitment;
      if (l && c) updateLeadData(l.id, (it.leadSource === 'visit' ? { visitCommitment: { ...c, ...patch } } : { tastingCommitment: { ...c, ...patch } }) as any);
      return;
    }
    void updateAppointment(id, patch as any).then(ok => { if (ok === false) toast.error('Não foi possível salvar a alteração.'); });
  };
  /** Troca a situação: agendamento oficial ou compromisso gravado no lead. Cancelado gera tarefa de remarcação para o SDR. */
  const changeItemStatus = (it: VisitOrTastingItem, st: VisitStatus) => {
    if ((st === 'completed' || st === 'no_show') && isPresenceTooEarly(it.date, it.time)) { toast.error(PRESENCE_TOO_EARLY_MESSAGE); return; }
    if (it.leadSource && it.leadId) {
      const l = (leads || []).find(x => x.id === it.leadId);
      const c = it.leadSource === 'visit' ? l?.visitCommitment : l?.tastingCommitment;
      if (!l || !c) return;
      const patch = { ...c, status: st as any, ...(st === 'cancelled' ? { cancelledAt: new Date().toISOString() } : {}), ...(st === 'completed' ? { completedAt: new Date().toISOString() } : {}) };
      updateLeadData(l.id, (it.leadSource === 'visit' ? { visitCommitment: patch } : { tastingCommitment: patch }) as any);
      if (st === 'cancelled' && l.sdrId && addTask) {
        const kind = it.leadSource === 'visit' ? 'visita' : 'degustação';
        addTask({ title: `Remarcar ${kind} de ${l.name || it.clientName}`, description: `A ${kind} de ${it.date.split('-').reverse().join('/')} foi cancelada. Entre em contato e remarque.`, dueDate: ymdOf(new Date()), dueTime: '', status: 'todo', priority: 'high', type: 'followup', leadId: l.id, venueId: l.venueId, assignedToIds: [l.sdrId], createdById: currentUser?.id, createdByName: currentUser?.name || 'Sistema' } as any);
        toast.info('Tarefa de remarcação criada para o SDR.');
      }
      return;
    }
    void updateAppointment(it.id, { status: st } as any).then(ok => { if (ok === false) toast.error('Não foi possível salvar a alteração.'); else if (st === 'cancelled') toast.info('Tarefa de remarcação criada para o SDR.'); });
  };

  // trocar o anfitrião direto pelo nome: só gerente geral, diretoria e Master
  const canSwapHost = canDeleteAppointment(currentUser);
  const hostIdOf = (it: VisitOrTastingItem) => {
    const appt = (appointments || []).find(a => a.id === it.id);
    return appt?.responsibleCollaboratorId || collaborators.find(c => c.name === it.closerName)?.id || '';
  };
  const hostOptions = (it: VisitOrTastingItem) => {
    const current = hostIdOf(it);
    const team = collaboratorsOfVenues(collaborators, it.venueId).filter(c => c.active !== false && !(c as any).isDev && c.role !== 'financeiro' && !String(c.email || '').endsWith('@agentes.f5system.local'));
    const mine = collaborators.find(c => c.id === current);
    return (mine && !team.some(c => c.id === current) ? [mine, ...team] : team).map(c => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };
  const changeHost = async (it: VisitOrTastingItem, hostId: string) => {
    const host = collaborators.find(c => c.id === hostId);
    if (!host || hostId === hostIdOf(it)) return;
    const appt = (appointments || []).find(a => a.id === it.id);
    const lead = it.leadId ? (leads || []).find(x => x.id === it.leadId) : undefined;
    const commitment = it.type === 'visit' ? lead?.visitCommitment : it.type === 'tasting' ? lead?.tastingCommitment : undefined;
    const patch = { responsibleCollaboratorId: host.id, responsibleName: host.name };
    let ok = true;
    // quando o agendamento é o da ficha do lead, a troca vale para os dois e fica no histórico
    if (lead && commitment && (!appt || commitment.appointmentId === appt.id || commitment.date === appt.date)) {
      ok = await updateCommercialCommitment(lead.id, it.type, { time: commitment.time || it.time, pax: commitment.pax || it.pax, ...patch });
    } else if (appt) {
      ok = await updateAppointment(appt.id, patch);
    } else return;
    if (ok) toast.success(`Anfitrião alterado para ${host.name}.`); else toast.error('Não foi possível trocar o anfitrião.');
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedVenueFilter('all');
    setSelectedStatusFilter('all');
    setSelectedCloserFilter(isSdrOrCloser ? 'mine' : 'all');
  };

  const isPending = (a: VisitOrTastingItem) => (a.status === 'scheduled' || a.status === 'confirmed') && isPastAppointment(a.date, a.time);
  const pendingCount = appointmentsList.filter(isPending).length;

  // Filtragem
  const filteredList = useMemo(() => {
    let result = appointmentsList;

    if (currentTab.startsWith('type:')) {
      const wanted = currentTab.slice(5);
      result = result.filter(a => (wanted === 'padrao' ? isStandardKey(a.type) : a.type === wanted));
    } else if (currentTab === 'visits') {
      result = result.filter(a => a.type === 'visit');
    } else if (currentTab === 'tastings') {
      result = result.filter(a => a.type === 'tasting');
    } else if (currentTab === 'history') {
      result = result.filter(a => a.status === 'completed' || a.status === 'cancelled' || a.status === 'no_show' || a.status === 'rescheduled');
    }

    // Lista: de windowStart (padrão: hoje) em diante, sem data final. Voltar na data mostra também o passado. O histórico fica sem limite de datas.
    if (onlyPending) {
      result = result.filter(isPending);
    } else if (currentTab !== 'history' && viewMode !== 'table') {
      result = result.filter(a => a.date >= windowStart);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(a =>
        a.voucherCode.toLowerCase().includes(q) ||
        a.clientName.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.venueName.toLowerCase().includes(q) ||
        a.closerName.toLowerCase().includes(q)
      );
    }

    if (selectedVenueFilter !== 'all') {
      result = result.filter(a =>
        a.venueId === selectedVenueFilter ||
        a.venueName.toLowerCase().includes(selectedVenueFilter.toLowerCase())
      );
    }

    // remarcados e cancelados ficam somente na Tabela
    if (viewMode !== 'table') result = result.filter(a => a.status !== 'rescheduled' && a.status !== 'cancelled');

    if (selectedStatusFilter !== 'all') {
      result = result.filter(a => a.status === selectedStatusFilter);
    }

    if (selectedCloserFilter === 'mine') {
      const me = currentUser?.id;
      const myName = String(currentUser?.name || '').toLowerCase();
      result = result.filter(a => {
        const l = a.leadId ? (leads || []).find(x => x.id === a.leadId) : undefined;
        return (myName && a.closerName.toLowerCase() === myName) || (me && (l?.sdrId === me || l?.closerId === me));
      });
    } else if (selectedCloserFilter !== 'all') {
      result = result.filter(a => a.closerName.toLowerCase().includes(selectedCloserFilter.toLowerCase()));
    }

    return result;
  }, [appointmentsList, currentTab, viewMode, onlyPending, windowStart, searchQuery, selectedVenueFilter, selectedStatusFilter, selectedCloserFilter, leads, currentUser?.id, currentUser?.name]);

  // Agrupamento por data (Sem datas vazias)
  const groupedByDate = useMemo(() => {
    const sorted = [...filteredList].sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return a.time.localeCompare(b.time);
    });

    const groups: {
      date: string;
      formattedDate: string;
      isToday: boolean;
      isTomorrow: boolean;
      items: VisitOrTastingItem[];
    }[] = [];

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowStr = `${tomorrowDate.getFullYear()}-${String(tomorrowDate.getMonth() + 1).padStart(2, '0')}-${String(tomorrowDate.getDate()).padStart(2, '0')}`;

    const map = new Map<string, VisitOrTastingItem[]>();
    sorted.forEach(item => {
      const d = item.date || 'Sem data';
      if (!map.has(d)) map.set(d, []);
      map.get(d)!.push(item);
    });

    map.forEach((items, dateKey) => {
      const isToday = dateKey === todayStr;
      const isTomorrow = dateKey === tomorrowStr;

      let formattedDate = dateKey;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        const [y, m, d] = dateKey.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const weekday = dt.toLocaleDateString('pt-BR', { weekday: 'long' });
        const capitalizedWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
        formattedDate = `${capitalizedWeekday}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
      }

      groups.push({
        date: dateKey,
        formattedDate,
        isToday,
        isTomorrow,
        items
      });
    });

    return groups;
  }, [filteredList]);

  useEffect(() => {
    const read = () => {
      let next: any = null;
      try { next = JSON.parse(sessionStorage.getItem('f5_focus_appointment') || 'null'); sessionStorage.removeItem('f5_focus_appointment'); } catch { /* sem armazenamento */ }
      if (!next?.date) return;
      setFocus(next); setOnlyPending(false);
      setViewMode('list'); setCurrentTab('all'); setSearchQuery(''); setSelectedVenueFilter('all'); setSelectedStatusFilter('all'); setSelectedCloserFilter('all');
      setWindowStart(next.date);
    };
    read();
    window.addEventListener('f5:focus-appointment', read);
    return () => window.removeEventListener('f5:focus-appointment', read);
  }, []);
  const isFocused = (a: VisitOrTastingItem) => Boolean(focus) && (a.id === focus!.id || (a.leadId === focus!.leadId && a.date === focus!.date && a.time.slice(0, 5) === String(focus!.time || '').slice(0, 5)));

  // o calendário é a própria Agenda: vai para a Programação levando o que está filtrado aqui
  const openCalendar = () => {
    const closer = selectedCloserFilter === 'all' || selectedCloserFilter === 'mine' ? undefined : collaborators.find(c => c.name.toLowerCase() === selectedCloserFilter.toLowerCase())?.id;
    const venueId = selectedVenueFilter !== 'all' ? selectedVenueFilter : activeVenueId && activeVenueId !== 'all' ? activeVenueId : undefined;
    const filter: AgendaHandoff = {
      venueIds: venueId ? [venueId] : venues.map(v => v.id),
      venueId,
      type: currentTab.startsWith('type:') ? currentTab.slice(5) : undefined,
      statuses: selectedStatusFilter !== 'all' ? [selectedStatusFilter] : currentTab === 'history' ? ['completed', 'no_show'] : undefined,
      mine: selectedCloserFilter === 'mine',
      ownerId: closer,
      query: searchQuery.trim() || undefined,
      date: windowStart,
    };
    try { sessionStorage.setItem(AGENDA_HANDOFF_KEY, JSON.stringify(filter)); } catch { /* sem armazenamento: abre a Agenda como está */ }
    onNavigateTab?.('agenda');
  };

  const viewSwitch = (
    <div role="tablist" aria-label="Modo de visualização" style={{ display: 'inline-flex', padding: 3, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', gap: 2 }}>
      {([['list', 'Lista', List], ['table', 'Tabela', Table2]] as const).map(([id, label, Icon]) => (
        <button key={id} type="button" role="tab" aria-selected={viewMode === id} onClick={() => { setViewMode(id); if (id === 'list' && (selectedStatusFilter === 'rescheduled' || selectedStatusFilter === 'cancelled')) setSelectedStatusFilter('all'); }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 800, background: viewMode === id ? 'var(--adm-accent)' : 'transparent', color: viewMode === id ? 'var(--brand-on, #fff)' : 'var(--adm-text-body)' }}>
          <Icon size={14} />{label}
        </button>
      ))}
    </div>
  );

  const tableEl = (
          <VisitsTastingsTable
            fullscreen={tableFull}
            groups={[...groupedByDate].reverse().map(g => ({ ...g, items: [...g.items].sort((a, b) => a.time.localeCompare(b.time)) }))}
            statusStyle={VISIT_STATUS_STYLE}
            canEdit={(id) => { const it = appointmentsList.find(x => x.id === id); return Boolean(it && isEditableItem(it)); }}
            canEditStatus={(id) => { const it = appointmentsList.find(x => x.id === id); return Boolean(it && isEditableItem(it)); }}
            onStatus={(id, st) => { const it = appointmentsList.find(x => x.id === id); if (it) changeItemStatus(it, st); }}
            onUpdate={(id, patch) => { const { status, ...rest } = patch; if (status) { const it = appointmentsList.find(x => x.id === id); if (it) changeItemStatus(it, status); } if (Object.keys(rest).length) updateItem(id, rest); }}
            onOpenLead={onOpenLead}
            renderHost={canSwapHost ? (it => isEditableItem(it) ? <HostSelect name={it.closerName} value={hostIdOf(it)} options={hostOptions(it)} onChange={id => void changeHost(it, id)} /> : null) : undefined}
          />
  );

  return (
    <div 
      className="custom-scrollbar"
      style={{ 
        height: '100%',
        minHeight: 0,
        flex: 1,
        overflowY: 'auto',
        padding: '12px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        background: 'var(--adm-bg-app)', 
        color: 'var(--adm-text-body)', 
        fontFamily: "'Inter', sans-serif" 
      }}
    >
      {viewMode === 'table' && tableFull && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'var(--adm-bg-app)', display: 'flex', flexDirection: 'column', padding: 12, gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Tabela de Agendamentos · {filteredList.length} {filteredList.length === 1 ? 'agendamento' : 'agendamentos'}</div>
            <button type="button" onClick={() => setTableFull(false)} title="Minimizar" aria-label="Minimizar tabela"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, overflow: 'hidden' }}>{tableEl}</div>
        </div>
      )}

      {/* ── BARRA DE CONTROLE: BUSCA E FILTROS ── */}
      <div style={{
        background: 'var(--adm-bg-card)',
        border: '1px solid var(--adm-border)',
        borderRadius: '12px',
        padding: '8px 12px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        boxShadow: 'var(--adm-shadow)',
      }}>
        <div style={{ display: filtersOpen ? 'flex' : 'none', order: 2, flexBasis: '100%', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingTop: 8, borderTop: '1px solid var(--adm-border)' }}>
        {/* Campo de Busca */}
        <div style={{ position: 'relative', minWidth: '260px', flex: '1 1 260px', maxWidth: '380px' }}>
          <Search size={15} color="var(--adm-text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar lead, closer, código..."
            style={{
              width: '100%',
              fontSize: '0.76rem',
              padding: '8px 12px 8px 36px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-input)',
              color: 'var(--adm-text-title)',
              outline: 'none',
              fontFamily: "'Inter', sans-serif",
              transition: 'border-color 0.15s ease',
            }}
          />
        </div>

        {/* Filtros Dropdowns Estruturados */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Filtro de Casas de Festa */}
          <Select
            value={selectedVenueFilter}
            onChange={(e) => {
              setSelectedVenueFilter(e.target.value);
              if (e.target.value !== 'all' && setActiveVenueId) {
                setActiveVenueId(e.target.value);
              }
            }}
            style={{
              fontSize: '0.76rem',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-input)',
              color: 'var(--adm-text-title)',
              outline: 'none',
              cursor: 'pointer',
              fontFamily: "'Inter', sans-serif",
            }}
          >
            <option value="all">Todas as Casas de Festa ({venues?.length || 0})</option>
            {venues?.map(v => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </Select>

          {/* Filtro de Tipo */}
          <Select
            value={currentTab}
            onChange={(e) => setCurrentTab(e.target.value as any)}
            style={{
              fontSize: '0.76rem',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-input)',
              color: 'var(--adm-text-title)',
              outline: 'none',
              cursor: 'pointer',
              fontFamily: "'Inter', sans-serif",
            }}
          >
            <option value="all">Todos os agendamentos</option>
            {typeFilterOptions.map(t => <option key={t.key} value={`type:${t.key}`}>{t.label}</option>)}
            <option value="history">Histórico & Realizadas</option>
          </Select>

          {/* Filtro Status Integrado */}
          <Select
            value={selectedStatusFilter}
            onChange={(e) => setSelectedStatusFilter(e.target.value)}
            style={{
              fontSize: '0.76rem',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-input)',
              color: 'var(--adm-text-title)',
              outline: 'none',
              cursor: 'pointer',
              fontFamily: "'Inter', sans-serif",
            }}
          >
            <option value="all">Todos os Status</option>
            <option value="confirmed">Confirmado</option>
            <option value="scheduled">Agendado</option>
            {viewMode === 'table' && <option value="rescheduled">Remarcado</option>}
            {viewMode === 'table' && <option value="cancelled">Cancelado</option>}
            <option value="completed">Compareceu</option>
            <option value="no_show">Faltou</option>
          </Select>

          {(pendingCount > 0 || onlyPending) && viewMode !== 'table' && (
            <button type="button" aria-pressed={onlyPending} onClick={() => setOnlyPending(x => !x)} title="Já passaram e ninguém registrou o que aconteceu"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 11px', borderRadius: 8, border: '1px solid #D97706', background: onlyPending ? '#D97706' : 'transparent', color: onlyPending ? '#fff' : '#D97706', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}>
              <Clock size={14} />Pendentes ({pendingCount})
            </button>
          )}
          {/* Navegação de datas: o início da lista volta e avança de 7 em 7 dias (não vale para o histórico) */}
          {currentTab !== 'history' && !onlyPending && viewMode === 'list' && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <button type="button" aria-label="Semana anterior" title="Semana anterior" onClick={() => setWindowStart(d => addDaysStr(d, -7))}
                style={{ display: 'inline-flex', padding: '7px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
                <ChevronLeft size={15} />
              </button>
              <DateField value={windowStart} onChange={(e) => e.target.value && setWindowStart(e.target.value)} aria-label="Mostrar a partir de" />
              <button type="button" aria-label="Próxima semana" title="Próxima semana" onClick={() => setWindowStart(d => addDaysStr(d, 7))}
                style={{ display: 'inline-flex', padding: '7px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
                <ChevronRight size={15} />
              </button>
              {windowStart !== ymdOf(new Date()) && (
                <button type="button" onClick={() => setWindowStart(ymdOf(new Date()))}
                  style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700 }}>
                  Hoje
                </button>
              )}
            </div>
          )}

          {/* Filtro Consultor / Closer */}
          <Select
            value={selectedCloserFilter}
            onChange={(e) => setSelectedCloserFilter(e.target.value)}
            style={{
              fontSize: '0.76rem',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-input)',
              color: 'var(--adm-text-title)',
              outline: 'none',
              cursor: 'pointer',
              fontFamily: "'Inter', sans-serif",
            }}
          >
            <option value="all">Todos os Anfitriões</option>
            <option value="mine">Meus agendamentos</option>
            {collaborators?.map(c => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </Select>

          {/* Botão Limpar Filtros */}
          <button
            type="button"
            onClick={handleResetFilters}
            style={{
              padding: '8px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-surface-subtle)',
              color: 'var(--adm-text-muted)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
            title="Limpar Filtros"
          >
            <RotateCcw size={15} />
          </button>
        </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginLeft: 'auto', order: 1 }}>
          {(() => {
            const activeFilters = [searchQuery.trim() !== '', selectedVenueFilter !== 'all', selectedStatusFilter !== 'all', currentTab !== 'all', selectedCloserFilter !== (isSdrOrCloser ? 'mine' : 'all')].filter(Boolean).length;
            return (
              <button type="button" aria-expanded={filtersOpen} title={filtersOpen ? 'Fechar filtros' : 'Abrir filtros'}
                onClick={() => setFiltersOpen(o => { const n = !o; try { localStorage.setItem('f5_visits_filters_open', n ? '1' : '0'); } catch { /* ignore */ } return n; })}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: filtersOpen ? 'var(--adm-bg-input)' : 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
                <Settings2 size={15} />Filtros{activeFilters > 0 && <span style={{ minWidth: 16, height: 16, padding: '0 4px', borderRadius: 8, background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', fontSize: '0.62rem', fontWeight: 900, display: 'grid', placeItems: 'center' }}>{activeFilters}</span>}
              </button>
            );
          })()}
          {viewSwitch}
          {onNavigateTab && (
            <button type="button" onClick={openCalendar} title="Abrir a Agenda com os mesmos filtros"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              <CalendarDays size={15} />Ver no calendário<ArrowUpRight size={14} />
            </button>
          )}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Botão de Planejamento da Grade */}
          {canManageCommercial(currentUser) && (
            <button
              type="button"
              onClick={() => setIsAgendaModalOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                background: 'rgba(245, 158, 11, 0.1)',
                color: '#D97706',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              title="Configurar regras semanais e grade de horários da agenda"
            >
              <CalendarDays size={15} color="#D97706" />
              <span>Grade</span>
            </button>
          )}

          {/* Agendar: um menu com os tipos de agendamento do negócio */}
          <div style={{ position: 'relative' }}>
            <button type="button" aria-haspopup="menu" aria-expanded={scheduleMenu} onClick={() => setScheduleMenu(o => !o)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--brand, #0284C7)', background: 'var(--brand, #0284C7)', color: 'var(--brand-on, #fff)', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
              <Plus size={15} />Agendar<ChevronDown size={14} />
            </button>
            {scheduleMenu && (
              <>
                <div onClick={() => setScheduleMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 41, minWidth: 200, padding: 4, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', boxShadow: '0 12px 30px rgba(0,0,0,0.3)' }}>
                  {scheduleTypeOptions.map(t => (
                    <button key={t.key} type="button" role="menuitem" onClick={() => { setScheduleMenu(false); setCommitmentModalType(t.key); setIsCommitmentModalOpen(true); }}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: 7, border: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{t.label}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* ── TABELA OPERACIONAL SEMANAL (ESPELHANDO PROTOTYPE-VISITAS-PLANILHA.HTML) ── */}
      <div style={{
        background: 'var(--adm-bg-card)',
        border: '1px solid var(--adm-border)',
        borderRadius: '12px',
        overflow: 'hidden',
        flexShrink: 0,
        boxShadow: 'var(--adm-shadow)',
      }}>
        <div style={{
          padding: '14px 20px',
          borderBottom: '1px solid var(--adm-border)',
          background: 'var(--adm-bg-surface-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h3 style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0, letterSpacing: '-0.01em' }}>
              {viewMode === 'table' ? 'Tabela de Agendamentos (todo o histórico)' : 'Lista de Agendamentos (a partir da data escolhida)'}
            </h3>
            <span style={{
              fontSize: '0.7rem',
              fontWeight: 800,
              fontFamily: "'JetBrains Mono', monospace",
              padding: '2px 8px',
              borderRadius: '999px',
              background: 'rgba(var(--brand-rgb, 14, 165, 233), 0.15)',
              border: '1px solid rgba(var(--brand-rgb, 14, 165, 233), 0.3)',
              color: 'var(--brand-light, #38BDF8)',
            }}>
              {filteredList.length} {filteredList.length === 1 ? 'Agendamento' : 'Agendamentos'}
            </span>
          </div>
          {viewMode === 'table' && (
            <button type="button" onClick={() => setTableFull(true)} title="Tabela em tela cheia"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
              <Maximize2 size={14} />Tela cheia
            </button>
          )}
        </div>

        {viewMode === 'table' && !tableFull && tableEl}
        <div style={{ overflowX: 'auto', display: viewMode === 'table' ? 'none' : undefined }}>
          <table style={{ width: '100%', textAlign: 'left', fontSize: '0.75rem', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{
                background: 'var(--adm-bg-surface)',
                borderBottom: '1px solid var(--adm-border)',
                color: 'var(--adm-text-muted)',
                fontSize: '0.68rem',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}>
                <th style={{ padding: '7px 14px' }}>Horário & Tipo</th>
                <th style={{ padding: '7px 14px' }}>Cliente / Homenageado</th>
                <th style={{ padding: '7px 14px' }}>Casa de Festa & Pax</th>
                <th style={{ padding: '7px 14px' }}>Anfitrião / Closer</th>
                <th style={{ padding: '7px 14px' }}>Status Integrado</th>
                <th style={{ padding: '7px 14px', textAlign: 'center' }}>Voucher Oficial</th>
                <th style={{ padding: '7px 14px', textAlign: 'right' }}>Ações Rápidas</th>
              </tr>
            </thead>
            <tbody>
              {groupedByDate.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--adm-text-muted)' }}>
                    <Calendar size={32} color="var(--adm-text-muted)" style={{ margin: '0 auto 10px auto' }} />
                    <p style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--adm-text-title)', margin: '0 0 4px 0' }}>Nenhum agendamento encontrado para os filtros selecionados.</p>
                    <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 }}>Crie um novo agendamento ou ajuste os parâmetros de busca acima.</p>
                  </td>
                </tr>
              ) : (
                groupedByDate.map(group => (
                  <React.Fragment key={group.date}>
                    {/* Cabeçalho Visual da Data (Sem datas vazias) */}
                    <tr style={{
                      background: 'var(--adm-bg-surface-subtle)',
                      borderTop: '1px solid var(--adm-border)',
                      borderBottom: '1px solid var(--adm-border)',
                    }}>
                      <td colSpan={7} style={{ padding: '7px 14px', color: 'var(--adm-text-title)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--adm-accent, var(--brand, #0284C7))', display: 'inline-block' }} />
                            <span style={{ fontSize: '0.86rem', fontWeight: 800, letterSpacing: '-0.01em' }}>{group.formattedDate}</span>
                            <span style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: 'var(--adm-bg-card)',
                              color: 'var(--adm-text-body)',
                              border: '1px solid var(--adm-border)',
                            }}>
                              {group.items.length} {group.items.length === 1 ? 'agendamento' : 'agendamentos'}
                            </span>
                          </div>
                          <div>
                            {group.isToday && (
                              <span style={{
                                fontSize: '0.66rem',
                                fontWeight: 900,
                                textTransform: 'uppercase',
                                padding: '3px 8px',
                                borderRadius: '4px',
                                background: '#F59E0B',
                                color: '#000000',
                                letterSpacing: '0.05em',
                              }}>
                                HOJE
                              </span>
                            )}
                            {group.isTomorrow && (
                              <span style={{
                                fontSize: '0.66rem',
                                fontWeight: 900,
                                textTransform: 'uppercase',
                                padding: '3px 8px',
                                borderRadius: '4px',
                                background: 'var(--brand, #0284C7)',
                                color: 'var(--brand-on, #fff)',
                                letterSpacing: '0.05em',
                              }}>
                                AMANHÃ
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>

                    {/* Linhas de Agendamento daquela Data */}
                    {group.items.map(app => {
                      const isVisit = app.type === 'visit';
                      return (
                        <tr
                          key={app.id}
                          ref={isFocused(app) ? el => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                          style={{
                            borderBottom: '1px solid var(--adm-border)',
                            boxShadow: isFocused(app) ? 'inset 4px 0 0 var(--adm-accent)' : undefined,
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--adm-bg-card-hover)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          {/* Horário & Tipo */}
                          <td style={{ padding: '7px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '0.88rem', fontWeight: 900, fontFamily: "'JetBrains Mono', monospace", color: 'var(--adm-text-title)' }}>{app.time}</span>
                              <span style={{
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                padding: '2px 7px',
                                borderRadius: '4px',
                                border: isVisit ? '1px solid rgba(var(--brand-rgb, 14, 165, 233), 0.3)' : '1px solid rgba(168, 85, 247, 0.3)',
                                background: isVisit ? 'rgba(var(--brand-rgb, 14, 165, 233), 0.12)' : 'rgba(168, 85, 247, 0.12)',
                                color: isVisit ? 'var(--brand, #0284C7)' : '#9333EA',
                              }}>
                                {app.typeLabel}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px', fontFamily: "'JetBrains Mono', monospace" }}>#{app.voucherCode}</div>
                          </td>

                          {/* Cliente / Homenageado */}
                          <td style={{ padding: '7px 14px' }}>
                            <div 
                              onClick={() => {
                                if (app.leadId && onOpenLead) onOpenLead(app.leadId);
                              }}
                              style={{
                                fontWeight: 800,
                                color: 'var(--adm-text-title)',
                                fontSize: '0.78rem',
                                cursor: app.leadId && onOpenLead ? 'pointer' : 'default',
                              }}
                            >
                              {app.clientName}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>{app.title}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--brand, #0284C7)', fontWeight: 700, marginTop: '2px', fontFamily: "'JetBrains Mono', monospace" }}>{app.phone}</div>
                          </td>

                          {/* Casa de Festa & Pax (Sem salão/jardim) */}
                          <td style={{ padding: '7px 14px' }}>
                            <div style={{ fontWeight: 700, color: 'var(--adm-text-title)', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Building2 size={14} color="var(--brand, #0284C7)" />
                              <span>{app.venueName}</span>
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#10B981', fontWeight: 700, marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <Users size={12} />
                              <span>{app.paxLabel}</span>
                            </div>
                          </td>

                          {/* Anfitrião / Closer com Avatar de Destaque */}
                          <td style={{ padding: '7px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                background: 'linear-gradient(135deg, #F59E0B, #D97706)',
                                padding: '1.5px',
                                flexShrink: 0,
                                boxShadow: '0 2px 6px rgba(245, 158, 11, 0.2)',
                              }}>
                                <div style={{
                                  width: '100%',
                                  height: '100%',
                                  borderRadius: '50%',
                                  background: 'var(--adm-bg-card)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#D97706',
                                  fontSize: '0.64rem',
                                  fontWeight: 900,
                                  fontFamily: "'JetBrains Mono', monospace",
                                }}>
                                  {app.closerPhoto
                                    ? <img loading="lazy" decoding="async" src={app.closerPhoto} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} onError={e => { e.currentTarget.style.display = 'none'; }} />
                                    : app.closerAvatar}
                                </div>
                              </div>
                              <div>
                                {canSwapHost && isEditableItem(app)
                                  ? <HostSelect name={app.closerName} value={hostIdOf(app)} options={hostOptions(app)} onChange={id => void changeHost(app, id)} />
                                  : <div style={{ fontWeight: 700, color: 'var(--adm-text-title)', fontSize: '0.78rem' }}>{app.closerName}</div>}
                                <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>Anfitrião Designado</div>
                              </div>
                            </div>
                          </td>

                          {/* Status Integrado */}
                          <td style={{ padding: '7px 14px' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                              <div>
                                {(() => {
                                  const sc = VISIT_STATUS_STYLE[app.status] || VISIT_STATUS_STYLE.scheduled;
                                  if (isEditableItem(app)) return (
                                    <Select value={app.status} onChange={e => changeItemStatus(app, e.target.value as VisitStatus)} menuMinWidth={190}
                                      style={{ fontSize: '0.72rem', padding: '3px 8px', borderRadius: 8, border: `1px solid ${sc.border}`, background: sc.bg, color: sc.color, fontWeight: 800 }}>
                                      {(Object.keys(VISIT_STATUS_STYLE) as VisitStatus[]).map(k => <option key={k} value={k}>{VISIT_STATUS_STYLE[k].label}</option>)}
                                    </Select>
                                  );
                                  return (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 800, background: sc.bg, color: sc.color, border: `1px solid ${sc.border}` }}>
                                      <sc.Icon size={12} />{sc.label}
                                    </span>
                                  );
                                })()}
                              </div>
                              <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                                {isPending(app) ? <strong style={{ color: '#D97706' }}>Pendente: marcar se compareceu</strong> : (VISIT_STATUS_STYLE[app.status] || VISIT_STATUS_STYLE.scheduled).hint}
                              </div>
                            </div>
                          </td>

                          {/* Voucher Oficial */}
                          <td style={{ padding: '7px 14px', textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={() => setSelectedVoucherModal(app)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 12px',
                                borderRadius: '8px',
                                background: 'rgba(var(--brand-rgb, 14, 165, 233), 0.15)',
                                border: '1px solid rgba(var(--brand-rgb, 14, 165, 233), 0.3)',
                                color: 'var(--brand, #0284C7)',
                                fontWeight: 800,
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                              }}
                            >
                              <Ticket size={14} />
                              <span>Ver Voucher</span>
                            </button>
                          </td>

                          {/* Ações Rápidas */}
                          <td style={{ padding: '7px 14px', textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>

                              {app.status !== 'completed' && canAct(app) && (
                                <button
                                  type="button"
                                  onClick={(e) => handleQuickConfirm(app.id, e)}
                                  style={{
                                    padding: '6px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--adm-border)',
                                    background: 'var(--adm-bg-surface)',
                                    color: 'var(--brand, #0284C7)',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                  }}
                                  title="Confirmar Presença"
                                >
                                  <Check size={14} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── MODAL VOUCHER OFICIAL DO SISTEMA (AdminAppointmentReceiptModal) ── */}
      {selectedVoucherModal && (
        <AdminAppointmentReceiptModal
          receipt={{
            id: selectedVoucherModal.id,
            leadId: selectedVoucherModal.leadId,
            type: selectedVoucherModal.type,
            code: selectedVoucherModal.voucherCode,
            leadName: selectedVoucherModal.clientName,
            leadPhone: selectedVoucherModal.phone,
            venueId: selectedVoucherModal.venueId,
            venueName: selectedVoucherModal.venueName,
            venueAddress: venues.find(v => v.id === selectedVoucherModal.venueId)?.address || 'Negócio',
            venueLogoUrl: venues.find(v => v.id === selectedVoucherModal.venueId)?.logoUrl,
            dateStr: selectedVoucherModal.date,
            timeStr: selectedVoucherModal.time,
            pax: selectedVoucherModal.pax,
            closerName: selectedVoucherModal.closerName,
            closerRoleTitle: 'Consultor de Recepções',
            notes: selectedVoucherModal.notes,
          }}
          onClose={() => setSelectedVoucherModal(null)}
          footer={selectedVoucherModal.leadId && onOpenLead ? (
            <button type="button" onClick={() => { const id = selectedVoucherModal.leadId!; setSelectedVoucherModal(null); onOpenLead(id); }}
              style={{ width: '100%', minHeight: 44, borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <ArrowUpRight size={16} />Abrir lead
            </button>
          ) : undefined}
        />
      )}

      {/* ── MODAL DE AGENDAMENTO OFICIAL ── */}
      {isCommitmentModalOpen && (
        <AdminScheduleCommitmentModal
          initialType={commitmentModalType}
          onClose={() => setIsCommitmentModalOpen(false)}
          onScheduled={() => {
            setIsCommitmentModalOpen(false);
            toast.success(`${commitmentModalType === 'visit' ? 'Visita' : commitmentModalType === 'tasting' ? 'Degustação' : appointmentTypeLabel(commitmentModalType, activeVenueId)} agendado(a) com sucesso!`);
          }}
        />
      )}

      {/* ── MODAL DE GRADE & DISPONIBILIDADE DA AGENDA ── */}
      {isAgendaModalOpen && (
        <AdminAgendaAvailabilityModal
          venueId={activeVenueId || undefined}
          initialType="visit"
          onClose={() => setIsAgendaModalOpen(false)}
        />
      )}
    </div>
  );
};
