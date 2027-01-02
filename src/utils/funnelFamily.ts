// Subfunis: um funil pode viver dentro de uma etapa de outro (um nível só).
// Principal e subfunis valem como um funil para busca e contagem. Subfunil de etapa herda avatares, regras e equipe
// do principal, e o numero do principal ja vem ligado (gatilhos no banco: 20270201620000).

interface FunnelLike { id: string; parentFunnelId?: string | null; parentStageId?: string | null; isPostSale?: boolean; duplicateRuleConfig?: { _parentSourceIds?: string[]; _linkWon?: boolean; _linkLost?: boolean } | null }

let families = new Map<string, string[]>();
/** subfunil -> numeros do principal ligados manualmente nele */
let borrowed = new Map<string, { parentId: string; sourceIds: string[] }>();

/** Atualizado pelo contexto sempre que os funis mudam. */
export const registerFunnelFamilies = (funnels: FunnelLike[]): void => {
  const byRoot = new Map<string, string[]>();
  for (const f of funnels) {
    // só o subfunil de ETAPA vale como o mesmo funil; o de funil inteiro (pós-venda) tem caixa de entrada própria
    const root = (f.parentStageId && f.parentFunnelId) || f.id;
    byRoot.set(root, [...(byRoot.get(root) || []), f.id]);
  }
  const next = new Map<string, string[]>();
  for (const ids of byRoot.values()) if (ids.length > 1) ids.forEach(id => next.set(id, ids));
  families = next;
  borrowed = new Map(funnels.filter(f => f.parentFunnelId && f.duplicateRuleConfig?._parentSourceIds?.length)
    .map(f => [f.id, { parentId: f.parentFunnelId!, sourceIds: f.duplicateRuleConfig!._parentSourceIds! }]));
};

/** O numero atende este funil? O proprio, ou um do principal ligado a mao no subfunil. */
export const sourceServesFunnel = (s: { id: string; funnelId?: string | null }, funnelId?: string | null): boolean => {
  if (!funnelId || !s.funnelId) return false;
  if (s.funnelId === funnelId) return true;
  const link = borrowed.get(funnelId);
  return Boolean(link && s.funnelId === link.parentId && link.sourceIds.includes(s.id));
};

export const familyFunnelIds = (funnelId: string): string[] => families.get(funnelId) || [funnelId];

export const sameFunnelFamily = (a?: string | null, b?: string | null): boolean =>
  Boolean(a && b && (a === b || familyFunnelIds(a).includes(b)));

interface StageFunnel extends FunnelLike {
  parentStageId?: string | null;
  subfunnelRules?: { entry_stage?: string };
  stages?: Array<{ id: string; isWon?: boolean; isLoss?: boolean }>;
}

/** O ganho (ou o perdido) deste subfunil vale também no funil principal? Ganho: ligado só no comercial. */
export const isLinkedToParent = (sub: FunnelLike, kind: 'won' | 'lost'): boolean =>
  kind === 'won' ? sub.duplicateRuleConfig?._linkWon ?? !sub.isPostSale : sub.duplicateRuleConfig?._linkLost ?? true;

/** O funil e os subfunis dele (o que o quadro do funil mostra). */
export const scopeFunnelIds = (funnels: FunnelLike[], funnelId: string): string[] =>
  [funnelId, ...funnels.filter(f => f.parentFunnelId === funnelId).map(f => f.id)];

/** Primeira etapa de trabalho ao entrar num subfunil: a de mesmo id da etapa-mãe, se houver. */
export const subEntryStage = (sub: StageFunnel): string => {
  const stages = sub.stages || [];
  return (stages.find(s => s.id === sub.subfunnelRules?.entry_stage)
    || stages.find(s => s.id === sub.parentStageId)
    || stages.find(s => !s.isWon && !s.isLoss && s.id !== 'new_lead' && s.id !== 'onboarding')
    || stages[0])?.id || 'new_lead';
};

/**
 * Para onde o lead vai quando recebe uma etapa, considerando subfunis.
 * boardFunnelId = quadro onde a pessoa soltou o card (quando diferente do funil do lead).
 */
export function resolveFamilyMove(
  funnels: StageFunnel[],
  leadFunnelId: string | undefined,
  stageId: string,
  boardFunnelId?: string,
): { funnelId: string | undefined; stageId: string } {
  const own = funnels.find(f => f.id === leadFunnelId);
  if (!own) return { funnelId: leadFunnelId, stageId };
  let funnel = own;
  const parent = own.parentFunnelId ? funnels.find(f => f.id === own.parentFunnelId) : undefined;
  const has = (f: StageFunnel) => Boolean(f.stages?.some(s => s.id === stageId));
  // Sai do subfunil: soltou no quadro principal, ou a etapa só existe no principal
  if (parent && (boardFunnelId === parent.id || (!has(own) && has(parent)))) funnel = parent;
  // Ganho/perdido do próprio subfunil, quando ligado, leva o lead para o ganho/perdido do principal
  if (parent && funnel === own) {
    const stage = own.stages?.find(s => s.id === stageId);
    const kind = stage?.isWon ? 'won' : stage?.isLoss ? 'lost' : null;
    const target = kind && isLinkedToParent(own, kind) ? parent.stages?.find(s => (kind === 'won' ? s.isWon : s.isLoss)) : undefined;
    if (target) return { funnelId: parent.id, stageId: target.id };
  }
  const sub = funnels.find(f => f.parentFunnelId === funnel.id && f.parentStageId === stageId);
  if (sub) return { funnelId: sub.id, stageId: sub.id === own.id ? '' : subEntryStage(sub) };
  return { funnelId: funnel.id, stageId };
}

type OutcomeStage = { id: string; isWon?: boolean; isLoss?: boolean };
const isWonOutcome = (s: OutcomeStage) => Boolean(s.isWon) || s.id === 'deal_closed' || s.id === 'contract_signed';
const isLostOutcome = (s: OutcomeStage) => Boolean(s.isLoss) || s.id === 'lost';

/**
 * Etapas que a ficha oferece. No subfunil de etapa (comercial) entram o ganho e o perdido do funil principal,
 * quando ele não tem os próprios: escolher um deles leva o lead para o principal (resolveFamilyMove).
 */
export const withParentOutcomes = <S extends OutcomeStage>(
  funnel: (FunnelLike & { stages?: S[] }) | null | undefined,
  funnels: Array<FunnelLike & { stages?: S[] }>,
): S[] => {
  const own = funnel?.stages || [];
  if (!funnel?.parentFunnelId || !funnel.parentStageId || funnel.isPostSale) return own;
  const parent = funnels.find(f => f.id === funnel.parentFunnelId)?.stages || [];
  const extra = [isWonOutcome, isLostOutcome]
    .filter(is => !own.some(is))
    .map(is => parent.find(is))
    .filter((s): s is S => Boolean(s));
  return [...own, ...extra];
};
