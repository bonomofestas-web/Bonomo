import type { Collaborator, AdminRole } from '../types/admin';
import { hasJobRole, HEAD_GROWTH_ROLE } from './jobRoles';

export interface AccessLevelOption {
  id: AdminRole;
  label: string;
  badgeLabel: string;
  description: string;
}

/**
 * Os Níveis Oficiais de Acesso do F5 System:
 * 1. Master: Diretor Master (Diretoria Geral com acesso a toda a rede)
 * 2. Diretor: Diretoria Executiva (acesso pleno às unidades autorizadas)
 * 3. Gerência: Gerentes de unidade(s)
 * 4. Pós-Venda: Sucesso do Cliente e Anfitriãs
 * 5. Comercial: Atendimento, Vendas e SDR/Closer unificados
 */
export const OFFICIAL_ACCESS_LEVELS: AccessLevelOption[] = [
  {
    id: 'master',
    label: 'Diretor(a) Master',
    badgeLabel: 'Diretor(a) Master',
    description: 'Diretoria Geral • Acesso irrestrito a toda a rede',
  },
  {
    id: 'diretor',
    label: 'Diretor(a)',
    badgeLabel: 'Diretor(a)',
    description: 'Diretoria • Poder de master nos negócios autorizados',
  },
  {
    id: 'admin',
    label: 'Gerência',
    badgeLabel: 'Gerência',
    description: 'Gestão do negócio, equipe, funis e metas',
  },
  {
    id: 'pos_venda',
    label: 'Pós-Venda',
    badgeLabel: 'Pós-Venda',
    description: 'Sucesso do cliente, aniversariantes e anfitriãs',
  },
  {
    id: 'comercial',
    label: 'Comercial',
    badgeLabel: 'Comercial',
    description: 'Atendimento comercial, WhatsApp e funis de vendas',
  },
];

/**
 * Retorna se o usuário é Master (ou root dev)
 */
export const isUserMaster = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  const role = (user.role || '').toLowerCase();
  return role === 'master' || role === 'dev' || Boolean(user.isDev);
};

/**
 * Retorna se o usuário é Diretor (Diretoria Executiva)
 */
export const isUserDirector = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserMaster(user)) return true;
  const role = (user.role || '').toLowerCase();
  if (role === 'diretor' || role === 'diretoria') return true;
  if (user.department === 'diretoria') return true;
  if (user.sectors && user.sectors.includes('diretoria')) return true;
  const title = ((user as any).roleTitle || '').toLowerCase();
  if (title.includes('direto')) return true;
  // QUALQUER cargo do setor Diretoria (inclusive os criados à mão) tem o poder de diretor; e o Head de Growth
  return Boolean((user as any).jobRoles?.some((r: string) => r.startsWith('diretoria:'))) || hasJobRole(user as any, HEAD_GROWTH_ROLE);
};

/**
 * Retorna se o usuário possui nível de Gerência
 */
export const isUserManager = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserMaster(user) || isUserDirector(user)) return true;
  const role = (user.role || '').toLowerCase();
  if (role === 'admin' || role === 'gerencia') return true;
  if (user.sectors && user.sectors.includes('gerencia')) return true;
  return false;
};

/**
 * Tipo do evento do contrato: so gerencia (gerente de pos-venda, gerente geral, diretor/acesso geral, master/admin).
 * Predicado unico, tambem verificado no servico (nao so na tela).
 */
export const canChangeEventType = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserMaster(user) || isUserDirector(user) || isUserManager(user)) return true;
  const role = (user.role || '').toLowerCase();
  if (role === 'gerente') return true;
  if (user.department === 'gerencia' || user.department === 'diretoria') return true;
  if (user.sectors && (user.sectors.includes('gerencia') || user.sectors.includes('diretoria'))) return true;
  const title = ((user as any).roleTitle || '').toLowerCase();
  if (title.includes('geren') || title.includes('direto')) return true;
  return hasJobRole(user as any, 'pos_venda:gerente') || hasJobRole(user as any, 'gerencia:gerente_geral') || hasJobRole(user as any, 'diretoria:diretor');
};

/** Ajustar o horario da festa: Pos-Venda, Gerencia, Diretoria e Master (o banco confere de novo). */
export const canAdjustEventTime = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserDirector(user) || isUserManager(user)) return true;
  const role = String(user.role || '').toLowerCase();
  const sectors: string[] = (user.sectors || []) as string[];
  return ['admin', 'pos_venda', 'gerente', 'gerencia'].includes(role)
    || ['pos_venda', 'gerencia', 'diretoria'].includes(String(user.department || ''))
    || sectors.some(s => s === 'pos_venda' || s === 'gerencia' || s === 'diretoria')
    || Boolean((user as any).jobRoles?.some((r: string) => /^(pos_venda|gerencia|diretoria):/.test(r)));
};

/**
 * REGRA MANDATÓRIA: somente Diretor (e Master) e Gerente Comercial podem transferir um lead de unidade!
 * Usuários de Pós-Venda e Comercial NÃO possuem essa permissão.
 */
export const canChangeLeadVenue = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  return isUserMaster(user) || isUserDirector(user) || hasJobRole(user as any, 'comercial:gerente');
};

/**
 * Mapeia qualquer papel ou legado para o rótulo oficial amigável
 */
export const formatAccessRoleLabel = (role?: string): string => {
  if (!role) return 'Sem cargo';
  const clean = role.toLowerCase().trim();
  switch (clean) {
    case 'master':
      return 'Diretor(a) Master';
    case 'diretor':
    case 'diretoria':
      return 'Diretor(a)';
    case 'dev':
      return 'Desenvolvedor';
    case 'admin':
    case 'gerencia':
      return 'Gerência';
    case 'pos_venda':
      return 'Pós-Venda';
    case 'comercial':
    case 'crm':
    case 'sdr':
    case 'closer':
      return 'Comercial';
    case 'financeiro':
      return 'Financeiro';
    default:
      return role;
  }
};

/**
 * Quem pode abrir o contrato a partir da Agenda de Eventos: gerencia/master ou quem atua nos DOIS setores
 * (comercial e pos-venda). Quem e so comercial ve o resumo, sem o botao.
 */
export const canAccessContractFromAgenda = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (canChangeEventType(user)) return true;
  const sectors = user.sectors || [];
  return sectors.includes('comercial') && sectors.includes('pos_venda');
};

/** Marcar/alterar SDR e Closer dos contratos: gerencia, master e gerente comercial. */
export const canEditContractTeam = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  return canChangeEventType(user) || hasJobRole(user as any, 'comercial:gerente');
};

/**
 * Financeiro: só Master, Diretoria e quem tem o setor/papel Financeiro.
 * Gerência, comercial e pós-venda NÃO enxergam valores do financeiro.
 */
export const canAccessFinance = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserMaster(user) || isUserDirector(user)) return true;
  if ((user.role || '').toLowerCase() === 'financeiro') return true;
  return Boolean(user.sectors && user.sectors.includes('financeiro'));
};

/**
 * Contratos aprovados e documentos do contrato (PDF): so financeiro e pos-venda (alem de master, diretor e gerencia).
 * O comercial acompanha a venda ate "Preenchido" e nao ve os aprovados nem abre o documento.
 */
export const canViewContractDocument = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserMaster(user) || isUserDirector(user) || isUserManager(user)) return true;
  const role = (user.role || '').toLowerCase();
  if (role === 'financeiro' || role === 'pos_venda') return true;
  const sectors = user.sectors || [];
  return sectors.includes('financeiro') || sectors.includes('pos_venda');
};
export const canSeeApprovedContracts = canViewContractDocument;

/** Setores do colaborador, normalizados (marketing_tecnologia conta como marketing). */
const normalizedSectors = (user?: Partial<Collaborator> | null): string[] => {
  // ter um cargo (fixo ou criado à mão) dentro de um setor dá o acesso do setor
  const fromJobs = (((user as any)?.jobRoles || []) as string[]).map(r => r.split(':')[0]).map(s => (s === 'gerencia' || s === 'diretoria' ? '' : s)).filter(Boolean);
  const list = [...(user?.sectors || []), ...(user?.department ? [user.department] : []), ...fromJobs];
  return Array.from(new Set(list.map(s => (s === 'marketing_tecnologia' ? 'marketing' : s))));
};

/** Colaborador que atua só no Marketing (sem gestão e sem outro setor). */
export const isMarketingOnlyUser = (user?: Partial<Collaborator> | null): boolean => {
  if (!user || isUserManager(user)) return false;
  const sectors = normalizedSectors(user);
  return sectors.length > 0 && sectors.every(s => s === 'marketing');
};

/** Comunicação (Mensagens/WhatsApp, Mensagens Rápidas, Contatos, Acesso Rápido): todos, exceto quem é só do Marketing. */
export const canUseCommunication = (user?: Partial<Collaborator> | null): boolean => !isMarketingOnlyUser(user);

/** Marketing: setor Marketing e gestão. */
export const canUseMarketing = (user?: Partial<Collaborator> | null): boolean =>
  Boolean(user) && (isUserManager(user!) || normalizedSectors(user!).includes('marketing'));

/** Quem só tem acesso ao Marketing (o Início e o menu abrem direto na visão de Marketing). */
export const isMarketingOnly = (user?: Partial<Collaborator> | null): boolean => {
  if (!user || isUserManager(user)) return false;
  const sectors = accessSectorsOf(user);
  return sectors.length > 0 && sectors.every(s => s === 'marketing');
};

/**
 * Setores que a pessoa acessa (fonte única para menu e para a trava de telas).
 * Master, Diretoria (inclui Head de Growth) e dev acessam todos. Sem setor cadastrado: deduz pelo papel.
 */
export const accessSectorsOf = (user?: Partial<Collaborator> | null): string[] => {
  if (!user) return [];
  if (isUserDirector(user)) return ['comercial', 'pos_venda', 'gerencia', 'financeiro', 'marketing'];
  const role = (user.role || '').toLowerCase();
  const list = normalizedSectors(user);
  if (list.length > 0) return list;
  if (role === 'admin') return ['gerencia', 'comercial', 'pos_venda'];
  if (role === 'pos_venda') return ['pos_venda'];
  return ['comercial'];
};

export type SectorAccessLevel = 'none' | 'view' | 'act';
export type AccessSector = 'comercial' | 'pos_venda' | 'financeiro' | 'marketing' | 'gerencia';

/** Setor do cargo (jobrole "setor:cargo"); marketing_tecnologia conta como marketing. */
const jobSector = (jobRole: string) => {
  const s = jobRole.split(':')[0];
  return s === 'marketing_tecnologia' ? 'marketing' : s;
};

/**
 * Regra de acesso por setor:
 * - setor marcado no cadastro = VÊ (consegue abrir e ver tudo);
 * - cargo naquele setor = INTERAGE (move, edita, envia), conforme as atribuições do cargo;
 * - Master, Diretoria e dev interagem em tudo; Gerência geral (cargo em gerência, admin) também.
 * Cadastro antigo sem nenhum cargo: interage no setor do próprio papel (crm/sdr/closer, pos_venda, financeiro).
 */
export const sectorAccess = (user: Partial<Collaborator> | null | undefined, sector: AccessSector): SectorAccessLevel => {
  if (!user) return 'none';
  if (isUserDirector(user)) return 'act';
  const role = (user.role || '').toLowerCase();
  const jobs = ((user as any).jobRoles || []) as string[];
  // Financeiro é setor fechado: gerência não entra por ser gerência (só com o setor/papel Financeiro)
  if (sector === 'financeiro') return canAccessFinance(user) ? (jobs.some(j => jobSector(j) === 'financeiro') || role === 'financeiro' || jobs.length === 0 ? 'act' : 'view') : 'none';
  // cargo de gerência interage em tudo; papel admin/gerência só vale sozinho em cadastro antigo (sem nenhum cargo)
  if (jobs.some(j => jobSector(j) === 'gerencia') || ((role === 'admin' || role === 'gerencia') && jobs.length === 0)) return 'act';
  if (!accessSectorsOf(user).includes(sector)) return 'none';
  if (jobs.some(j => jobSector(j) === sector)) return 'act';
  if (jobs.length === 0) {
    const roleSector = ['crm', 'sdr', 'closer', 'comercial'].includes(role) ? 'comercial' : role === 'pos_venda' ? 'pos_venda' : role === 'financeiro' ? 'financeiro' : role === 'marketing' ? 'marketing' : null;
    if (roleSector === sector) return 'act';
  }
  return 'view';
};

/** Pode agir em lead de QUALQUER pessoa: Diretoria/Master, gerência ou gerente do setor. Os demais só nos próprios e nos em aberto. */
export const canActOnAnyLead = (user: Partial<Collaborator> | null | undefined, sector: AccessSector): boolean => {
  if (!user) return false;
  if (isUserDirector(user) || (user as { isDev?: boolean }).isDev) return true;
  if (sectorAccess(user, sector) !== 'act') return false;
  const role = (user.role || '').toLowerCase();
  const jobs = ((user as any).jobRoles || []) as string[];
  if (jobs.length === 0) return role === 'admin' || role === 'gerencia';
  return jobs.some(j => jobSector(j) === 'gerencia') || jobs.includes(`${sector}:gerente`);
};

/** Fornecedores e colaboradores (Contatos, busca, Parceiros): Master, Diretoria, Gerência geral e quem tem o Pós-venda. */
export const canAccessPartners = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if ((user as { isDev?: boolean }).isDev || isUserMaster(user)) return true;
  if ((user.sectors || []).some(s => s === 'gerencia' || s === 'diretoria')) return true;
  return sectorAccess(user, 'pos_venda') !== 'none';
};

export type CatalogArea = 'comercial' | 'pos_venda';

/** Catálogo (Produtos e Serviços): quem vê e quem edita cada área. Espelha f5_catalog_level() no banco. */
export const catalogAccess = (user: Partial<Collaborator> | null | undefined, area: CatalogArea): SectorAccessLevel | 'edit' => {
  if (!user) return 'none';
  if (isUserDirector(user) || (user as { isDev?: boolean }).isDev) return 'edit';
  const role = (user.role || '').toLowerCase();
  const jobs = ((user as any).jobRoles || []) as string[];
  if (jobs.some(j => jobSector(j) === 'gerencia') || ((role === 'admin' || role === 'gerencia') && jobs.length === 0) || jobs.includes(`${area}:gerente`)) return 'edit';
  const sectors = accessSectorsOf(user);
  if (sectors.includes('gerencia') || sectors.includes('pos_venda')) return 'view';
  return area === 'comercial' && sectors.includes('comercial') ? 'view' : 'none';
};

export const SECTOR_LABELS: Record<AccessSector, string> = {
  comercial: 'Comercial', pos_venda: 'Pós-venda', financeiro: 'Financeiro', marketing: 'Marketing', gerencia: 'Gerência',
};

/**
 * Gerente que não é diretor nem master (usado pela Agenda: vê só colaboradores das próprias unidades).
 */
export const isUserManagerOnly = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  return isUserManager(user) && !isUserDirector(user);
};

/**
 * Colaboradores cuja agenda o usuário pode ligar na Agenda.
 * Master: todos do tenant (a lista já vem escopada). Gerente: quem divide alguma unidade com ele.
 * Demais papéis: nenhum (só a própria agenda).
 */
export const viewableAgendaCollaborators = <T extends Partial<Collaborator> & { id: string }>(
  user: Partial<Collaborator> | null | undefined,
  collaborators: T[],
): T[] => {
  if (!user) return [];
  if (isUserMaster(user)) return collaborators.filter(c => c.id !== user.id);
  if (!isUserManagerOnly(user)) return [];
  const mine = new Set<string>([...(user.venueIds || []), ...(user.venueId && user.venueId !== 'all' ? [user.venueId] : [])]);
  if (mine.size === 0) return [];
  return collaborators.filter(c => {
    if (c.id === user.id) return false;
    const theirs = [...(c.venueIds || []), ...(c.venueId && c.venueId !== 'all' ? [c.venueId] : [])];
    return theirs.some(v => mine.has(v));
  });
};

/** Negócios de um colaborador (venueIds + venueId principal). Vazio = sem restrição ('all' ou sem cadastro). */
export const collaboratorVenueIds = (c: Partial<Collaborator>): string[] => {
  if (c.venueId === 'all') return [];
  return Array.from(new Set([...(c.venueIds || []), ...(c.venueId ? [c.venueId] : [])].filter(v => v && v !== 'all')));
};

/** Negócios de um funil: a principal + as compartilhadas, sem as desativadas. Vazio = funil global. */
export const funnelVenueIds = (f?: { venueId?: string; sharedVenueIds?: string[]; disabledVenueIds?: string[] } | null): string[] => {
  if (!f || !f.venueId || f.venueId === 'all') return [];
  const off = new Set(f.disabledVenueIds || []);
  return Array.from(new Set([f.venueId, ...(f.sharedVenueIds || [])])).filter(v => v && v !== 'all' && !off.has(v));
};

/**
 * REGRA GERAL: em tudo que é de uma ou mais unidades (funil, lead, contrato, agenda), só aparecem os colaboradores
 * dessas unidades. Master do tenant sempre aparece. Sem unidade no contexto (vazio/'all'), não filtra.
 */
export const collaboratorsOfVenues = <T extends Partial<Collaborator>>(collaborators: T[], venueIds?: Array<string | null | undefined> | string | null): T[] => {
  const list = (Array.isArray(venueIds) ? venueIds : [venueIds]).filter((v): v is string => !!v && v !== 'all');
  if (list.length === 0) return collaborators;
  const want = new Set(list);
  return collaborators.filter(c => {
    if (c.role === 'master') return true;
    const theirs = collaboratorVenueIds(c);
    return theirs.length === 0 || theirs.some(v => want.has(v));
  });
};

/**
 * Gestão do comercial: gerente comercial, gerência geral, diretoria e Master.
 * Vale para configurar a agenda e o funil comercial, vaga extra, horário fora da grade e ativar/trocar o agente.
 */
export const canManageCommercial = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserDirector(user) || hasJobRole(user as any, 'comercial:gerente')) return true;
  // SDR nunca, mesmo com o setor Gerência marcado no cadastro
  const isSdr = (user.role || '').toLowerCase() === 'sdr' || hasJobRole(user as any, 'comercial:sdr');
  return !isSdr && isUserManager(user);
};

/**
 * Pode interferir no agente de IA deste funil (assumir, desativar, ativar, responder com o agente no lead)?
 * Espelho de public.f5_agent_can_intervene: a trava vale somente para SDR (que não seja também Especialista).
 * Master/Diretor/Admin/Dev sempre; sem regra no funil, todos; com regra, para o SDR, os cargos (jobRoles ou setor 'gerencia') e as pessoas liberadas em agentRules.
 */
export const canInterveneAgent = (
  user?: Partial<Collaborator> | null,
  rules?: { intervener_roles?: string[]; intervener_ids?: string[] } | null,
  lead?: { closerId?: string | null } | null,
): boolean => {
  if (!user) return false;
  // o especialista do proprio lead sempre atende (o banco aplica a mesma regra)
  if (user.id && lead?.closerId === user.id) return true;
  if (isUserDirector(user) || (user.role || '').toLowerCase() === 'admin') return true;
  const jobs = new Set(user.jobRoles || []);
  const isSdr = (user.role || '').toLowerCase() === 'sdr' || jobs.has('comercial:sdr');
  if (!isSdr || jobs.has('comercial:closer') || jobs.has('comercial:gerente')) return true;
  if (!rules || (!Array.isArray(rules.intervener_roles) && !Array.isArray(rules.intervener_ids))) return true;
  if (user.id && (rules.intervener_ids || []).includes(user.id)) return true;
  return (rules.intervener_roles || []).some(r => jobs.has(r) || (r === 'gerencia' && (user.sectors || []).includes('gerencia')));
};

/** Pausar o avatar (Standby ou somente humano): Diretoria, Gerente geral e quem o funil libera. Mesma regra do banco. */
export const canPauseAgent = (
  user?: Partial<Collaborator> | null,
  rules?: { intervener_roles?: string[]; intervener_ids?: string[] } | null,
): boolean => {
  if (!user) return false;
  if (isUserDirector(user) || (user as { isDev?: boolean }).isDev || hasJobRole(user as any, 'gerencia:gerente_geral')) return true;
  if (user.id && (rules?.intervener_ids || []).includes(user.id)) return true;
  const jobs = new Set(user.jobRoles || []);
  return (rules?.intervener_roles || []).some(r => jobs.has(r) || (r === 'gerencia' && (user.sectors || []).includes('gerencia')));
};

/** Desfazer uma venda ainda não aprovada (excluir o pré-contrato): Diretoria, Master e gerências */
export const canUndoSale = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  const roles = [user.role, (user as any).commercialRole].map(r => String(r || '').toLowerCase());
  return isUserDirector(user) || roles.some(r => r === 'gerente_geral' || r === 'gerente_comercial');
};

/**
 * Excluir um agendamento e trocar o especialista dele: só gerente geral e diretoria (Master/dev inclusos).
 * Os demais colaboradores cancelam e editam data, horário, status e número de pessoas.
 */
export const canDeleteAppointment = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  return isUserDirector(user) || hasJobRole(user as any, 'gerencia:gerente_geral');
};

/** CPF, RG e endereço do cliente: diretoria, gerente geral, financeiro e quem tiver a permissão marcada no cadastro. */
export const canViewSensitiveClientData = (user?: Partial<Collaborator> | null): boolean => {
  if (!user) return false;
  if (isUserDirector(user) || hasJobRole(user as any, 'gerencia:gerente_geral')) return true;
  if ((user.role || '').toLowerCase() === 'financeiro' || (user.sectors || []).includes('financeiro')) return true;
  return (user.permissions || []).includes('view_sensitive_data');
};

/** Apagar notas: gerência, diretoria e Master apagam qualquer uma; os demais, só a própria. */
export const canDeleteNote = (user?: Partial<Collaborator> | null, authorId?: string): boolean => {
  if (!user) return false;
  if (authorId && authorId === user.id) return true;
  if (user.isDev || isUserDirector(user)) return true;
  const role = (user.role || '').toLowerCase();
  return role === 'admin' || role === 'gerencia' || user.department === 'gerencia'
    || Boolean(user.sectors?.includes('gerencia'))
    || Boolean((user as any).jobRoles?.some((r: string) => r.startsWith('gerencia:')));
};
