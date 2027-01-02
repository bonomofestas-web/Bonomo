// Quem pode ser responsável por uma tarefa do comercial.
// Tarefa de um lead: só o SDR, o especialista e o avatar vinculado a ele. Sem lead: só quem está em alguma pipeline.
// Isolamento: funis e avatares recebidos aqui já vêm escopados pelo master.

import type { CommercialFunnel, Lead } from '../types/admin';
import type { Avatar } from '../hooks/useAvatars';

type LeadLike = Pick<Lead, 'sdrId' | 'closerId' | 'funnelId'>;

const teamOf = (f: CommercialFunnel): string[] => [...(f.teamMemberIds || []), ...(f.assignedSdrIds || []), ...(f.closerIds || [])];

/** Pessoas vinculadas a alguma pipeline comercial. Vazio = nenhuma equipe configurada (não filtra). */
export function pipelinePeopleIds(funnels: CommercialFunnel[]): Set<string> {
  return new Set(funnels.filter(f => !f.isPostSale).flatMap(teamOf));
}

/** SDR e especialista do lead; sem nenhum dos dois, a equipe da pipeline dele. Vazio = não filtra. */
export function leadPeopleIds(lead: LeadLike, funnels: CommercialFunnel[]): Set<string> {
  const owners = [lead.sdrId, lead.closerId].filter(Boolean) as string[];
  if (owners.length) return new Set(owners);
  const own = funnels.find(f => f.id === lead.funnelId);
  const parent = funnels.find(f => f.id === own?.parentFunnelId);
  const team = [own, parent].flatMap(f => (f ? teamOf(f) : []));
  return team.length ? new Set(team) : pipelinePeopleIds(funnels);
}

/** O avatar que está com o lead agora; se nenhum, os que atendem a pipeline dele. */
export function leadAvatars(lead: LeadLike, avatars: Avatar[], currentAgentId?: string): Avatar[] {
  const active = avatars.filter(a => a.active);
  const current = active.filter(a => a.id === currentAgentId);
  return current.length ? current : active.filter(a => a.funnelIds.includes(lead.funnelId || ''));
}

export const onlyPeople = <C extends { id: string }>(list: C[], ids: Set<string>): C[] =>
  ids.size ? list.filter(c => ids.has(c.id)) : list;
