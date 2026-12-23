import { isUserDirector, sectorAccess } from './accessPermissions';
import type { Collaborator, CommercialFunnel, FunnelStageConfig, Lead, StageResponsibility } from '../types/admin';

// Regras de papel (SDR/Closer), visibilidade e responsabilidade por etapa do funil.
// Fonte unica usada pelo Kanban, pela configuracao do funil e pelas notificacoes.
// Isolamento: sempre receba colaboradores ja escopados por master (scopedMasterId).

type CollabLike = Pick<Collaborator, 'id' | 'role'> &
  Partial<Pick<Collaborator, 'active' | 'isDev' | 'venueId' | 'venueIds' | 'sectors' | 'department' | 'masterId' | 'jobRoles'>>;

export interface FunnelMemberRoles { sdr: boolean; closer: boolean }

export const isManagerLike = (c: Pick<Collaborator, 'role'> & Partial<Pick<Collaborator, 'isDev'>>): boolean =>
  c.role === 'master' || c.role === 'admin' || c.role === 'gerencia' || c.role === 'dev' || Boolean(c.isDev);

const COMMERCIAL_ROLES = ['comercial', 'crm', 'sdr', 'closer'];

/**
 * Quem atua no comercial (aparece em funis, responsáveis e rankings). Quem só tem o setor Comercial marcado para ver
 * (ex.: marketing e tecnologia, somente leitura) não entra: precisa de cargo comercial (ou ser Master/Diretoria/Gerência).
 */
export const isCommercialCollaborator = (c: CollabLike): boolean =>
  COMMERCIAL_ROLES.includes(c.role) ||
  (((c.sectors || []).includes('comercial') || c.department === 'comercial') && sectorAccess(c as Partial<Collaborator>, 'comercial') === 'act');

/** Papel do colaborador no funil. Se o funil nao define equipe, usa o cargo do colaborador. */
export function getFunnelMemberRoles(funnel: CommercialFunnel | undefined, c: CollabLike): FunnelMemberRoles {
  const sdrIds = new Set([...(funnel?.teamMemberIds || []), ...(funnel?.assignedSdrIds || [])]);
  const closerIds = new Set(funnel?.closerIds || []);
  if (sdrIds.size > 0 || closerIds.size > 0) {
    return { sdr: sdrIds.has(c.id), closer: closerIds.has(c.id) };
  }
  if (c.role === 'sdr') return { sdr: true, closer: false };
  if (c.role === 'closer') return { sdr: false, closer: true };
  const commercial = isCommercialCollaborator(c);
  return { sdr: commercial, closer: commercial };
}

/**
 * Papeis (SDR/Closer) de um colaborador em uma unidade, somando os funis COMERCIAIS dela.
 * O cargo no cadastro e generico (crm, admin...): quem e SDR ou Closer vem da equipe de cada funil.
 */
export function getCommercialRolesInVenue(funnels: CommercialFunnel[], venueId: string, c: CollabLike): FunnelMemberRoles {
  // Cargo definido no cadastro (acesso x cargo) prevalece sobre a equipe dos funis
  const jobRoles = (c as { jobRoles?: string[] }).jobRoles || [];
  if (jobRoles.some(r => r.startsWith('comercial:'))) {
    // Gerente comercial (pode assumir qualquer posição) e cargos criados à mão valem como SDR e Closer
    const any = jobRoles.some(r => r === 'comercial:gerente' || r.startsWith('comercial:x:'));
    return { sdr: any || jobRoles.includes('comercial:sdr'), closer: any || jobRoles.includes('comercial:closer') };
  }
  const venueFunnels = funnels.filter(f => !f.isPostSale && (f.venueId === venueId || (f.sharedVenueIds || []).includes(venueId)));
  if (venueFunnels.length === 0) return getFunnelMemberRoles(undefined, c);
  return venueFunnels.reduce<FunnelMemberRoles>((acc, f) => {
    const r = getFunnelMemberRoles(f, c);
    return { sdr: acc.sdr || r.sdr, closer: acc.closer || r.closer };
  }, { sdr: false, closer: false });
}

/** Pode ver a etapa? Lista especifica > visibilidade por papel > livre. Gestao enxerga tudo. */
export function canCollaboratorSeeStage(
  funnel: CommercialFunnel | undefined,
  stage: FunnelStageConfig | undefined,
  c: CollabLike,
): boolean {
  if (isManagerLike(c) || isUserDirector(c as any)) return true;
  if (!stage) return true;
  if (stage.allowedCollaboratorIds && stage.allowedCollaboratorIds.length > 0) {
    return stage.allowedCollaboratorIds.includes(c.id);
  }
  if (stage.visibility === 'sdr') return getFunnelMemberRoles(funnel, c).sdr;
  if (stage.visibility === 'closer') return getFunnelMemberRoles(funnel, c).closer;
  return true;
}

const hasVenueAccess = (c: CollabLike, venueId?: string): boolean => {
  if (!venueId || venueId === 'all') return true;
  if (c.venueId === 'all') return true;
  const ids = c.venueIds && c.venueIds.length > 0 ? c.venueIds : (c.venueId ? [c.venueId] : []);
  return ids.length === 0 || ids.includes(venueId);
};

const hasFunnelAccess = (funnel: CommercialFunnel | undefined, c: CollabLike, people: CollabLike[]): boolean => {
  const allowed = funnel?.allowedCollaboratorIds;
  // lista só com agentes de IA não restringe a equipe
  return !allowed || !allowed.some(id => people.some(p => p.id === id)) || allowed.includes(c.id);
};

/** Colaboradores comerciais ativos que enxergam a etapa (sem gestao), dentro do tenant e da unidade. */
export function getStageViewers(
  funnel: CommercialFunnel | undefined,
  stage: FunnelStageConfig | undefined,
  collaborators: CollabLike[],
  opts: { venueId?: string; masterId?: string } = {},
): CollabLike[] {
  return collaborators.filter(c =>
    c.active !== false &&
    !isManagerLike(c) &&
    isCommercialCollaborator(c) &&
    (!opts.masterId || !c.masterId || c.masterId === opts.masterId) &&
    hasVenueAccess(c, opts.venueId) &&
    hasFunnelAccess(funnel, c, collaborators) &&
    canCollaboratorSeeStage(funnel, stage, c),
  );
}

/** Donos atuais do lead nesta etapa, conforme a responsabilidade (mutua = SDR e Closer). */
export function getStageOwnerIds(
  stage: FunnelStageConfig | undefined,
  lead: Pick<Lead, 'sdrId' | 'closerId'>,
): string[] {
  const resp: StageResponsibility = stage?.responsibility || 'both';
  const ids: string[] = [];
  if (resp !== 'closer' && lead.sdrId) ids.push(lead.sdrId);
  if (resp !== 'sdr' && lead.closerId) ids.push(lead.closerId);
  return ids;
}

/**
 * Quem deve ser notificado sobre um lead: so o dono; se nao ha dono, quem poderia ser dono.
 * Etapa vista por um unico colaborador torna esse colaborador o responsavel implicito.
 * Com roleta ativa e sem dono, ninguem e notificado (o sorteado sera notificado ao receber o lead).
 */
export function getLeadNotificationRecipientIds(
  funnel: CommercialFunnel | undefined,
  stage: FunnelStageConfig | undefined,
  lead: Pick<Lead, 'sdrId' | 'closerId' | 'venueId'>,
  collaborators: CollabLike[],
  opts: { masterId?: string } = {},
): string[] {
  const owners = getStageOwnerIds(stage, lead);
  if (owners.length > 0) {
    // Dono explicito do lead sempre e notificado, exceto se for um colaborador sabidamente inativo.
    // (a lista local pode nao conter o proprio Master; a RLS de INSERT valida o pertencimento ao tenant)
    const inactive = new Set(collaborators.filter(c => c.active === false).map(c => c.id));
    return owners.filter(id => !inactive.has(id));
  }
  const venueId = lead.venueId;
  const venueDist = venueId ? funnel?.venueDistributionConfig?.[venueId] : undefined;
  const mode = venueDist && venueDist.distributionMode && venueDist.distributionMode !== 'inherit'
    ? venueDist.distributionMode
    : funnel?.distributionMode;
  if (mode === 'round_robin') return [];

  // Sem dono: so a equipe EXPLICITA do funil (sem fallback por cargo/setor) e com a unidade do lead vinculada.
  const sdrIds = new Set([
    ...(funnel?.teamMemberIds || []),
    ...(funnel?.assignedSdrIds || []),
    ...(venueDist?.assignedSdrIds || []),
  ]);
  const closerIds = new Set(funnel?.closerIds || []);
  if (sdrIds.size === 0 && closerIds.size === 0) return [];

  const resp: StageResponsibility = stage?.responsibility || 'both';
  return collaborators
    .filter(c => {
      const isSdr = sdrIds.has(c.id);
      const isCloser = closerIds.has(c.id);
      if (!(resp === 'both' ? (isSdr || isCloser) : resp === 'sdr' ? isSdr : isCloser)) return false;
      return c.active !== false &&
        (!opts.masterId || !c.masterId || c.masterId === opts.masterId) &&
        hasExplicitVenueLink(c, venueId) &&
        hasFunnelAccess(funnel, c, collaborators) &&
        canCollaboratorSeeStage(funnel, stage, c);
    })
    .map(c => c.id);
}

/** Vinculo explicito com a unidade: lista vazia NAO vale como "todas" (usado nos avisos). */
const hasExplicitVenueLink = (c: CollabLike, venueId?: string): boolean => {
  if (!venueId || venueId === 'all' || c.venueId === 'all') return true;
  const ids = c.venueIds && c.venueIds.length > 0 ? c.venueIds : (c.venueId ? [c.venueId] : []);
  return ids.includes(venueId);
};

/**
 * Verifica se um colaborador está explicitamente marcado/atribuído em um lead
 * (SDR ou Closer atuais; sem nenhum dos dois, responsável direto ou participante).
 * Usado para liberar visualização em modo somente leitura quando não está marcado.
 */
export function isCollaboratorAssignedToLead(
  lead: Pick<Lead, 'sdrId' | 'closerId' | 'sdrName' | 'closerName' | 'assignedTo' | 'participants'> | null | undefined,
  user: { id?: string; name?: string } | null | undefined,
): boolean {
  if (!lead || !user) return false;
  const userName = (user.name || '').trim().toLowerCase();
  const matchesName = (stored?: string) => {
    const v = (stored || '').trim().toLowerCase();
    if (!v || !userName) return false;
    return v === userName || userName.includes(v) || v.includes(userName)
      || (userName.split(/\s+/)[0].length >= 3 && v.split(/\s+/)[0] === userName.split(/\s+/)[0]);
  };
  // com SDR ou Especialista definidos, valem os atuais: nome antigo e histórico de quem já mexeu não dão o lead a ninguém
  if (user.id && (lead.sdrId === user.id || lead.closerId === user.id)) return true;
  if (!lead.sdrId && matchesName(lead.sdrName)) return true;
  if (!lead.closerId && matchesName(lead.closerName)) return true;
  if (lead.sdrId || lead.closerId) return false;
  return matchesName(lead.assignedTo)
    || Boolean(user.id && (lead.participants || []).some(p => p.collaboratorId === user.id));
}
