import type { AdminTask, Client, Collaborator, CommercialFunnel, Lead } from '../types/admin';
import type { Appointment } from '../types';
import { getCommercialRolesInVenue, isCommercialCollaborator } from './funnelResponsibility';
import { isUserDirector } from './accessPermissions';
import { commercialJobRoles, jobRoleLabel, type CustomJobRole, type JobRoleAliases, type JobRoleOrder, roleRank } from './jobRoles';

/**
 * Perfil e ATIVOS de cada colaborador. Funcoes puras sobre dados que o contexto ja carrega em memoria
 * (nao fazem consulta ao banco: orcamento do Supabase gratuito).
 *
 * Ativo por perfil: comercial = leads em aberto; pos-venda = contratos administrados; todos = tarefas e compromissos.
 * Gerentes nao tem ativos (os ativos sao os times deles): mostram resultado de gestao (managerResults.ts).
 */

export type CollabSectorKey = 'diretoria' | 'gerencia' | 'comercial' | 'pos_venda' | 'marketing' | 'financeiro';

export type ProfileKind =
  | 'closer' | 'sdr' | 'sdr_closer'
  | 'gerente_comercial' | 'gerente_geral' | 'gerente_pos_venda'
  | 'pos_venda' | 'marketing' | 'financeiro' | 'outro';

export const PROFILE_KIND_LABEL: Record<ProfileKind, string> = {
  closer: 'Closer',
  sdr: 'SDR',
  sdr_closer: 'SDR e Closer',
  gerente_comercial: 'Gerente comercial',
  gerente_geral: 'Gerente geral',
  gerente_pos_venda: 'Gerente de pós-venda',
  pos_venda: 'Pós-venda',
  marketing: 'Marketing',
  financeiro: 'Financeiro',
  outro: 'Colaborador',
};

/** Gerentes nao tem ativos: o perfil mostra a visao de gestao. */
export const isManagerKind = (k: ProfileKind): boolean => k === 'gerente_comercial' || k === 'gerente_geral' || k === 'gerente_pos_venda';

/** Setores do colaborador (`sectors`, com o mesmo fallback pelo cargo-base usado na lista). */
export const collaboratorSectors = (c: Collaborator): CollabSectorKey[] => {
  const found = new Set<CollabSectorKey>();
  // `marketing_tecnologia` (id novo do setor) e o mesmo setor `marketing` da lista de equipe
  const norm = (s: string) => (s === 'marketing_tecnologia' ? 'marketing' : s) as CollabSectorKey;
  (c.sectors || []).forEach(s => found.add(norm(s)));
  (c.permissions || []).forEach(p => { if (typeof p === 'string' && p.startsWith('sector:')) found.add(norm(p.replace('sector:', ''))); });
  if (c.department) found.add(norm(c.department));
  // Diretoria: Master, Diretor(a) e quem tem cargo `diretoria:*`
  if (c.role === 'master' || c.role === 'diretor' || c.role === 'diretoria' || (c.jobRoles || []).some(r => r.startsWith('diretoria:'))) found.add('diretoria');
  // Master tem acesso global: sempre todos os setores (inclui os que forem criados depois)
  if (c.role === 'master') ['diretoria', 'gerencia', 'comercial', 'pos_venda', 'marketing', 'financeiro'].forEach(k => found.add(k as CollabSectorKey));
  if (c.role === 'master' || c.role === 'admin' || c.role === 'gerencia') {
    found.add('gerencia');
    if (found.size === 1) { found.add('comercial'); found.add('pos_venda'); }
  } else if (c.role === 'pos_venda') found.add('pos_venda');
  else if ((c.role as string) === 'financeiro') found.add('financeiro');
  else if (found.size === 0) found.add('comercial');
  return sectorHierarchy.filter(k => found.has(k));
};

/** Cargo explicito de marketing (ex.: gestor de trafego) sem cargo de gerencia: a pessoa e do marketing mesmo com acesso amplo. */
const hasMarketingJob = (c: Collaborator): boolean => {
  const jobs = c.jobRoles || [];
  return jobs.some(r => r.startsWith('marketing:') || r.startsWith('marketing_tecnologia:')) && !jobs.some(r => r.startsWith('gerencia:') || r.startsWith('diretoria:'));
};

/** Diretoria: Master, Diretor(a), cargo `diretoria:*` ou titulo de diretor (ex.: socia diretora). */
const isDirectoria = (c: Collaborator): boolean => isUserDirector(c);

/** Setor principal: define em qual secao do Time a pessoa aparece. */
/** Ordem hierárquica dos setores definida pela conta (Equipe > Cargos). O primeiro é o mais alto. */
const DEFAULT_SECTOR_ORDER: CollabSectorKey[] = ['diretoria', 'gerencia', 'comercial', 'pos_venda', 'marketing', 'financeiro'];
export const sectorHierarchy: CollabSectorKey[] = [...DEFAULT_SECTOR_ORDER];
const sectorKey = (id: string) => (id === 'marketing_tecnologia' ? 'marketing' : id) as CollabSectorKey;

export const applySectorOrder = (orderedIds: string[]) => {
  const wanted = orderedIds.map(sectorKey).filter(k => DEFAULT_SECTOR_ORDER.includes(k));
  const next = Array.from(new Set(wanted));
  // gerência não é um setor configurável: fica logo abaixo da diretoria
  if (!next.includes('gerencia')) next.splice(next.indexOf('diretoria') + 1, 0, 'gerencia');
  for (const k of DEFAULT_SECTOR_ORDER) if (!next.includes(k)) next.push(k);
  sectorHierarchy.splice(0, sectorHierarchy.length, ...next);
};

export const primarySectorOf = (c: Collaborator): CollabSectorKey => {
  const sectors = collaboratorSectors(c);
  // com cargos em setores diferentes, manda o cargo do setor mais alto na hierarquia
  if (c.role !== 'master') {
    const withJob = (c.jobRoles || []).map(r => sectorKey(r.split(':')[0])).filter(k => sectorHierarchy.includes(k));
    if (withJob.length) return [...withJob].sort((a, b) => sectorHierarchy.indexOf(a) - sectorHierarchy.indexOf(b))[0];
  }
  if ((c.jobRoles || []).includes('marketing_tecnologia:head_growth')) return 'marketing';
  if (isDirectoria(c)) return 'diretoria';
  if (c.role !== 'master' && hasMarketingJob(c) && sectors.includes('marketing')) return 'marketing';
  // Cargo explicito do financeiro vence o papel base (ex.: papel pos_venda com cargo Analista financeiro)
  if (c.role !== 'master' && sectors.includes('financeiro') && (c.jobRoles || []).some(r => r.startsWith('financeiro:'))) return 'financeiro';
  if (sectors.includes('gerencia') && (c.role === 'master' || c.role === 'admin' || c.role === 'gerencia' || (c.jobRoles || []).some(r => r.startsWith('gerencia:')))) return 'gerencia';
  if (commercialJobRoles(c).defined) return 'comercial';
  if (sectors.includes('pos_venda') && c.role === 'pos_venda') return 'pos_venda';
  if (sectors.includes('marketing') && !sectors.includes('pos_venda')) return 'marketing';
  if (sectors.includes('pos_venda') && !isCommercialCollaborator(c)) return 'pos_venda';
  if (sectors.includes('pos_venda') && !sectors.includes('comercial')) return 'pos_venda';
  if (sectors.includes('comercial')) return c.role === 'pos_venda' ? 'pos_venda' : 'comercial';
  return sectors[0] || 'comercial';
};

/** Tipo de perfil: decide quais ativos ou qual visao de gestao aparecem. Cargo definido prevalece sobre a equipe dos funis. */
export const resolveProfileKind = (c: Collaborator, funnels: CommercialFunnel[], venueIds: string[]): ProfileKind => {
  const jobs = c.jobRoles || [];
  if (c.role !== 'master' && hasMarketingJob(c)) return 'marketing';
  if (jobs.includes('gerencia:gerente_geral') || ((c.role === 'master' || c.role === 'diretor' || c.role === 'diretoria' || c.role === 'admin' || c.role === 'gerencia') && !jobs.some(r => r.startsWith('comercial:') || r.startsWith('pos_venda:')))) {
    return 'gerente_geral';
  }
  if (jobs.includes('comercial:gerente') && !jobs.includes('comercial:sdr') && !jobs.includes('comercial:closer')) return 'gerente_comercial';
  if (jobs.some(r => r.startsWith('pos_venda:') && /gerente|coordena|lider/.test(r))) return 'gerente_pos_venda';

  const primary = primarySectorOf(c);
  if (primary === 'pos_venda') return 'pos_venda';
  if (primary === 'marketing') return 'marketing';
  if (primary === 'financeiro') return 'financeiro';
  if (primary === 'comercial') {
    let sdr = false;
    let closer = false;
    (venueIds.length ? venueIds : ['all']).forEach(v => {
      const r = getCommercialRolesInVenue(funnels, v, c);
      sdr = sdr || r.sdr;
      closer = closer || r.closer;
    });
    if (sdr && closer) return 'sdr_closer';
    if (closer) return 'closer';
    if (sdr) return 'sdr';
    return commercialJobRoles(c).manager ? 'gerente_comercial' : 'outro';
  }
  return 'outro';
};

/** Posicao hierarquica da pessoa no setor principal: menor cargo (posicao) entre os dela; sem cargo vai para o fim. */
export const collaboratorRank = (c: Collaborator, order: JobRoleOrder, custom: CustomJobRole[]): number => {
  const sector = primarySectorOf(c);
  const ranks = (c.jobRoles || []).filter(r => r.split(':')[0] === sector).map(r => roleRank(r, order, custom));
  return ranks.length > 0 ? Math.min(...ranks) : 9999;
};

/** Cargos legiveis (labels de jobRoles; custom pelo catalogo) para chips. */
export const jobRoleLabels = (c: Collaborator, custom: CustomJobRole[], aliases: JobRoleAliases = {}): string[] => {
  const isMaster = c.role === 'master' || Boolean((c as any).isMaster);
  let roles = (c.jobRoles || []).slice();

  if (isMaster) {
    if (!roles.includes('diretoria:master')) {
      roles = ['diretoria:master', ...roles.filter(r => r !== 'diretoria:diretor')];
    }
  } else {
    // Regra inviolável: cargo Diretor Master pertence unicamente ao Master da conta
    roles = roles.filter(r => r !== 'diretoria:master');
  }

  // Se não tem jobRoles cadastrados, mas tem customJobTitle preenchido: usa customJobTitle
  if (roles.length === 0 && c.customJobTitle?.trim()) {
    return [c.customJobTitle.trim()];
  }

  return roles.map(r => jobRoleLabel(r, custom, aliases));
};

/* ───────── Leads (comercial) ───────── */

export interface LeadClassifier {
  isClosed: (l: Lead) => boolean;
  isLost: (l: Lead) => boolean;
  /** Lead de funil de pos-venda: fora das metricas comerciais. */
  isPostSale: (l: Lead) => boolean;
  isOpen: (l: Lead) => boolean;
}

export const buildLeadClassifier = (funnels: CommercialFunnel[]): LeadClassifier => {
  const won = new Set<string>();
  const loss = new Set<string>();
  const postSaleFunnels = new Set<string>();
  funnels.forEach(f => {
    if (f.isPostSale) postSaleFunnels.add(f.id);
    (f.stages || []).forEach(s => { if (s.isWon) won.add(s.id); if (s.isLoss) loss.add(s.id); });
  });
  const isClosed = (l: Lead) => l.stage === 'contract_signed' || won.has(String(l.stage));
  const isLost = (l: Lead) => !isClosed(l) && (loss.has(String(l.stage)) || l.stage === 'lost' || (loss.size === 0 && !!l.lossReason));
  const isPostSale = (l: Lead) => !!l.funnelId && postSaleFunnels.has(l.funnelId);
  return {
    isClosed, isLost, isPostSale,
    isOpen: (l: Lead) => !isPostSale(l) && !l.isRemovedFromFunnel && !l.isArchived && !isClosed(l) && !isLost(l),
  };
};

/* ───────── Pos-venda ───────── */

const ACTIVE_CLIENT_STAGES = new Set(['onboarding', 'planning', 'suppliers', 'final_alignment', 'party_day']);
/** Contrato administrado ativo: em andamento no pos-venda (fora de entrada, concluido, cancelado e arquivado). */
export const isActiveContract = (c: Client): boolean => ACTIVE_CLIENT_STAGES.has(String(c.stage));
export const contractValue = (c: Client): number => Number(c.baseContractValue ?? c.dealValue ?? 0);

/* ───────── Tarefas e compromissos ───────── */

const OPEN_TASK = new Set(['todo', 'in_progress', 'waiting']);
export const isOpenTask = (t: AdminTask): boolean => OPEN_TASK.has(String(t.status));
export const isOverdueTask = (t: AdminTask, todayISO: string): boolean => isOpenTask(t) && !!t.dueDate && t.dueDate < todayISO;

const UPCOMING_APPT = new Set(['scheduled', 'confirmed', 'in_progress', 'rescheduled']);

export interface AssetSummary {
  leads: number;          // leads comerciais em aberto
  contracts: number;      // contratos administrados ativos (pos-venda)
  tasks: number;          // tarefas em aberto
  overdueTasks: number;
  appointments: number;   // compromissos futuros
}

export interface AssetContext {
  leads: Lead[];
  clients: Client[];
  tasks: AdminTask[];
  appointments: Appointment[];
  funnels: CommercialFunnel[];
  todayISO: string;
}

const blank = (): AssetSummary => ({ leads: 0, contracts: 0, tasks: 0, overdueTasks: 0, appointments: 0 });

/** Resumo dos ativos de varias pessoas em uma unica passada pelos dados (sem N varreduras). */
export const summarizeAssets = (ctx: AssetContext): Map<string, AssetSummary> => {
  const out = new Map<string, AssetSummary>();
  const get = (id: string) => { let r = out.get(id); if (!r) { r = blank(); out.set(id, r); } return r; };
  const cls = buildLeadClassifier(ctx.funnels);

  ctx.leads.forEach(l => {
    if (!cls.isOpen(l)) return;
    if (l.sdrId) get(l.sdrId).leads += 1;
    if (l.closerId && l.closerId !== l.sdrId) get(l.closerId).leads += 1;
  });
  ctx.clients.forEach(c => { if (c.assignedSuccessManagerId && isActiveContract(c)) get(c.assignedSuccessManagerId).contracts += 1; });
  ctx.tasks.forEach(t => {
    if (!isOpenTask(t)) return;
    const overdue = isOverdueTask(t, ctx.todayISO);
    (t.assignedToIds || []).forEach(id => { const r = get(id); r.tasks += 1; if (overdue) r.overdueTasks += 1; });
  });

  // Compromissos: tabela de agenda + visitas/degustacoes dos leads (sem contar duas vezes o mesmo agendamento)
  const seen = new Set<string>();
  ctx.appointments.forEach(a => {
    if (!a.responsibleCollaboratorId || !UPCOMING_APPT.has(String(a.status)) || a.date < ctx.todayISO) return;
    seen.add(a.id);
    get(a.responsibleCollaboratorId).appointments += 1;
  });
  ctx.leads.forEach(l => {
    [l.visitCommitment, l.tastingCommitment].forEach(c => {
      if (!c || c.status !== 'scheduled' || !c.date || c.date < ctx.todayISO) return;
      if (c.appointmentId && seen.has(c.appointmentId)) return;
      const id = c.responsibleCollaboratorId || c.responsibleId;
      if (id) get(id).appointments += 1;
    });
  });
  return out;
};

export const emptyAssetSummary = blank;

/* ───────── Listas detalhadas (perfil) ───────── */

export const leadsOf = (id: string, leads: Lead[], cls: LeadClassifier): Lead[] =>
  leads.filter(l => (l.sdrId === id || l.closerId === id) && cls.isOpen(l));

export const contractsOf = (id: string, clients: Client[]): Client[] =>
  clients.filter(c => c.assignedSuccessManagerId === id && isActiveContract(c));

export const upsellSalesOf = (id: string, clients: Client[], startsOn?: string, endsOn?: string) => {
  const rows: { client: Client; sale: NonNullable<Client['upsellSales']>[number] }[] = [];
  clients.forEach(c => (c.upsellSales || []).forEach(s => {
    if (s.responsibleId !== id) return;
    const d = (s.saleDate || '').slice(0, 10);
    if (startsOn && d < startsOn) return;
    if (endsOn && d > endsOn) return;
    rows.push({ client: c, sale: s });
  }));
  return rows;
};

export const tasksOf = (id: string, tasks: AdminTask[]): AdminTask[] => tasks.filter(t => (t.assignedToIds || []).includes(id) && isOpenTask(t));

export const appointmentsOf = (id: string, appointments: Appointment[], todayISO: string): Appointment[] =>
  appointments.filter(a => a.responsibleCollaboratorId === id && UPCOMING_APPT.has(String(a.status)) && a.date >= todayISO);

/** Soma dos ativos de varias pessoas (faixa de resumo do Time). */
export const summarizeAssetsTotal = (list: (AssetSummary | undefined)[]): AssetSummary =>
  list.reduce<AssetSummary>((acc, s) => (s ? {
    leads: acc.leads + s.leads, contracts: acc.contracts + s.contracts, tasks: acc.tasks + s.tasks,
    overdueTasks: acc.overdueTasks + s.overdueTasks, appointments: acc.appointments + s.appointments,
  } : acc), blank());

/**
 * Localiza de forma flexível e resiliente um colaborador por ID ou Nome (exato, primeiro nome ou parcial).
 * Evita que 'Yuri' não encontre 'YURI BONOMO' ou que divergências de case/sobrenome impeçam a exibição do avatar.
 */
export const findCollaboratorMatch = (
  collaborators: Collaborator[],
  id?: string,
  name?: string
): Collaborator | undefined => {
  if (id) {
    const byId = collaborators.find(c => c.id === id);
    if (byId) return byId;
  }
  if (!name || typeof name !== 'string') return undefined;
  const clean = name.trim().toLowerCase();
  if (!clean || clean === 'sem responsável' || clean === 'não atribuído' || clean === 'sem sdr' || clean === 'sem closer' || clean === 'outro colaborador') {
    return undefined;
  }
  // 1. Match exato por nome
  const exact = collaborators.find(c => c.name?.trim().toLowerCase() === clean);
  if (exact) return exact;

  // 2. Match parcial / Primeiro nome (Ex: 'Yuri' -> 'YURI BONOMO', ou 'Yuri Bonomo' -> 'Yuri')
  const cleanFirst = clean.split(' ')[0];
  return collaborators.find(c => {
    if (!c.name) return false;
    const cClean = c.name.trim().toLowerCase();
    const cFirst = cClean.split(' ')[0];
    return (
      cClean.includes(clean) ||
      clean.includes(cClean) ||
      (cleanFirst.length >= 3 && cFirst === cleanFirst)
    );
  });
};

