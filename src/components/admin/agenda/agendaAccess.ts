// Regras de visibilidade da Agenda. O isolamento entre Masters vem do contexto (scoped*); aqui
// só se decide, por pessoa, o que cada papel enxerga. Restrição aplicada no cliente (as policies
// de banco são por unidade, não por pessoa).
import type { Collaborator } from '../../../types/admin';
import { accessSectorsOf, isUserManager, isUserMaster } from '../../../utils/accessPermissions';
import type { AgendaItemKind } from './agendaTypes';

const hasAny = (sectors: string[], ...wanted: string[]) => wanted.some(s => sectors.includes(s));

/** Se o usuário pode ver itens desse tipo nas agendas de unidade. */
export const canSeeKindInVenue = (user: Partial<Collaborator> | null | undefined, kind: AgendaItemKind): boolean => {
  if (!user) return false;
  if (isUserMaster(user) || isUserManager(user)) return true;
  const sectors = accessSectorsOf(user);
  switch (kind) {
    case 'visit':
    case 'tasting':
      return hasAny(sectors, 'comercial', 'sdr', 'closer', 'crm');
    case 'appointment':
      return hasAny(sectors, 'comercial', 'sdr', 'closer', 'crm', 'pos_venda');
    case 'deadline':
    case 'closing':
    case 'party':
      return hasAny(sectors, 'comercial', 'sdr', 'closer', 'crm', 'pos_venda', 'gerencia');
    default:
      return false; // tarefas só na agenda pessoal
  }
};
