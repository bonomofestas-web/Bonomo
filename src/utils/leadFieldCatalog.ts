import type { Lead, CommercialFunnel, FunnelCustomField } from '../types/admin.js';
import { isServices, bySegment } from './segment.js';

/**
 * Catálogo dos campos da ficha comercial, layout por funil e verificação de dados exigidos por etapa.
 * Fonte única: a ficha (ordem e seções), o editor do funil e a trava de evolução (app e servidor) usam este arquivo.
 * Sem dependência de React, para poder rodar também no servidor (api/).
 */

export interface LeadFieldDef {
  key: string;
  label: string;
  /** Seção em que o campo aparece no layout padrão (igual à ficha de antes). */
  defaultSection: string;
  /** true: campo que a ficha sabe desenhar e mover entre seções. false: só serve como exigência de etapa (fica no bloco de contatos). */
  inSheet: boolean;
  isFilled: (lead: Lead) => boolean;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim().length > 0 : v !== undefined && v !== null && String(v).trim().length > 0);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;

export const SHEET_SECTION_RESP = 'resp';
export const SHEET_SECTION_BUSINESS = 'negocio';
export const SHEET_SECTION_EVENT = 'evento';
export const SHEET_SECTION_PROFILE = 'perfil';
export const SHEET_SECTION_FORM = 'formulario';

/** Tipo que a ficha mostra para cada campo do sistema. `text` e `list` podem ser trocados pelo usuário; os demais são fixos. */
export type NativeFieldKind = 'person' | 'money' | 'number' | 'date' | 'yesno' | 'fixed_list' | 'text' | 'list';

export const NATIVE_KIND_LABEL: Record<NativeFieldKind, string> = {
  person: 'Pessoa da equipe',
  money: 'Valor em R$',
  number: 'Número',
  date: 'Data',
  yesno: 'Sim ou não',
  fixed_list: 'Lista do sistema',
  text: 'Texto',
  list: 'Lista de seleção',
};

const FIELD_KIND: Record<string, NativeFieldKind> = {
  sdrId: 'person', closerId: 'person', temperature: 'fixed_list', urgencyLevel: 'fixed_list',
  dealValue: 'money', downPayment: 'money', installments: 'number', estimatedGuests: 'number', eventYear: 'number',
  eventDate: 'date', hasCreditCard: 'yesno', eventType: 'list',
  desiredPeriod: 'text', packageSold: 'text', paymentMethod: 'text', decisionMakers: 'text', neighborhood: 'text', profession: 'text',
};

export const DEFAULT_EVENT_TYPES = ['15 Anos', 'Casamento', 'Infantil', 'Formatura', 'Corporativo', 'Outro'];

export const nativeKind = (key: string): NativeFieldKind => FIELD_KIND[key] || 'text';
/** Só responsáveis (pessoas), temperatura e urgência têm tipo fixo: o sistema depende dos valores deles. */
export const canChangeKind = (key: string) => key !== 'dealValue' && !['person', 'fixed_list'].includes(nativeKind(key));

/** Tipo do campo como está no layout. `default` = o tipo original do sistema (valor, número, data, sim ou não). */
export type SheetFieldType = 'default' | 'text' | 'select';
export const defaultFieldType = (key: string): SheetFieldType => {
  const kind = nativeKind(key);
  return kind === 'list' ? 'select' : kind === 'text' ? 'text' : 'default';
};
export const fieldTypeOf = (f: { key: string; type?: SheetFieldType }): SheetFieldType => f.type || defaultFieldType(f.key);
/** true: o usuário mudou o tipo ou as opções, e a ficha desenha a linha genérica. */
export const isConfiguredField = (f: { key: string; type?: SheetFieldType; options?: string[] }) =>
  canChangeKind(f.key) && (fieldTypeOf(f) !== defaultFieldType(f.key) || Boolean(f.options && fieldTypeOf(f) === 'select'));

/** Colunas que aceitam qualquer texto. Nas outras, o que foi escolhido fica em customFieldValues e a coluna recebe o valor derivado. */
export const TEXT_COLUMNS = ['eventType', 'eventYear', 'desiredPeriod', 'packageSold', 'paymentMethod', 'decisionMakers', 'neighborhood', 'profession'];
export const fichaValueKey = (key: string) => `ficha_${key}`;

/** Valor para a coluna do sistema a partir do texto escolhido ("50 a 80" vira 80). undefined = não dá para derivar. */
export function deriveNativeValue(key: string, label: string): number | boolean | undefined {
  const kind = nativeKind(key);
  if (kind === 'yesno') return /^\s*sim/i.test(label) ? true : /^\s*n[aã]o/i.test(label) ? false : undefined;
  if (kind !== 'number' && kind !== 'money') return undefined;
  const found = (label.match(/\d[\d.]*(,\d+)?/g) || []).map(n => Number(n.replace(/\./g, '').replace(',', '.'))).filter(Number.isFinite);
  return found.length ? Math.max(...found) : undefined;
}

export const DEFAULT_OPTION_LABELS: Record<string, Array<{ id: string; label: string }>> = {
  temperature: [{ id: 'hot', label: 'Quente' }, { id: 'warm', label: 'Morno' }, { id: 'cold', label: 'Frio' }],
  urgencyLevel: [{ id: 'baixa', label: 'Baixa' }, { id: 'media', label: 'Média' }, { id: 'alta', label: 'Alta' }, { id: 'imediata', label: 'Imediata / Crítica' }],
};

export const LEAD_FIELD_CATALOG: LeadFieldDef[] = [
  { key: 'sdrId', label: 'SDR', defaultSection: SHEET_SECTION_RESP, inSheet: true, isFilled: l => str(l.sdrId) || str(l.sdrName) },
  { key: 'closerId', get label() { return bySegment('Especialista', 'Closer'); }, defaultSection: SHEET_SECTION_RESP, inSheet: true, isFilled: l => str(l.closerId) || str(l.closerName) },
  { key: 'temperature', label: 'Temperatura', defaultSection: SHEET_SECTION_BUSINESS, inSheet: true, isFilled: l => str(l.temperature) },
  { key: 'dealValue', label: 'Valor Venda', defaultSection: SHEET_SECTION_BUSINESS, inSheet: true, isFilled: l => num(l.dealValue) },
  { key: 'downPayment', label: 'Entrada', defaultSection: SHEET_SECTION_BUSINESS, inSheet: true, isFilled: l => num(l.downPayment) },
  { key: 'installments', label: 'Parcelas', defaultSection: SHEET_SECTION_BUSINESS, inSheet: true, isFilled: l => num(l.installments) },
  { key: 'hasCreditCard', label: 'Cartão de crédito', defaultSection: SHEET_SECTION_BUSINESS, inSheet: true, isFilled: l => l.hasCreditCard !== undefined && l.hasCreditCard !== null },
  { key: 'eventType', label: 'Tipo de evento', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.eventType) },
  { key: 'estimatedGuests', label: 'Nº de pessoas', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => num(l.estimatedGuests) },
  { key: 'desiredPeriod', label: 'Período', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.desiredPeriod) },
  { key: 'packageSold', label: 'Pacote', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.packageSold) || str(l.interestService) },
  { key: 'paymentMethod', label: 'Pagamento', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.paymentMethod) },
  { key: 'eventDate', label: 'Data do evento', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.eventDate) || str(l.partyDate) },
  { key: 'eventYear', label: 'Ano do evento', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.eventYear) },
  { key: 'urgencyLevel', label: 'Urgência', defaultSection: SHEET_SECTION_EVENT, inSheet: true, isFilled: l => str(l.urgencyLevel) },
  { key: 'decisionMakers', label: 'Decisores', defaultSection: SHEET_SECTION_PROFILE, inSheet: true, isFilled: l => str(l.decisionMakers) },
  { key: 'neighborhood', label: 'Bairro', defaultSection: SHEET_SECTION_PROFILE, inSheet: true, isFilled: l => str(l.neighborhood) },
  { key: 'profession', label: 'Profissão', defaultSection: SHEET_SECTION_PROFILE, inSheet: true, isFilled: l => str(l.profession) },
  // Só como exigência de etapa (ficam no bloco de contatos da ficha)
  { key: 'name', label: 'Nome', defaultSection: '', inSheet: false, isFilled: l => str(l.name) },
  { key: 'phone', label: 'Telefone', defaultSection: '', inSheet: false, isFilled: l => str(l.phone) },
  { key: 'email', label: 'E-mail', defaultSection: '', inSheet: false, isFilled: l => str(l.email) },
  { key: 'cpf', label: 'CPF', defaultSection: '', inSheet: false, isFilled: l => str(l.cpf) },
  { key: 'address', label: 'Endereço', defaultSection: '', inSheet: false, isFilled: l => str(l.address) },
  { key: 'debutanteName', label: 'Aniversariante', defaultSection: '', inSheet: false, isFilled: l => str(l.debutanteName) },
  { key: 'debutanteBirthDate', label: 'Aniversário', defaultSection: '', inSheet: false, isFilled: l => str(l.debutanteBirthDate) },
];

export const LEAD_FIELD_BY_KEY: Record<string, LeadFieldDef> = Object.fromEntries(LEAD_FIELD_CATALOG.map(f => [f.key, f]));

/* ───────── Layout da ficha ───────── */

export interface SheetLayoutField {
  key: string;
  hidden?: boolean;
  /** Campo padrão apagado deste funil (o valor nos leads do funil foi limpo). Pode ser adicionado de volta no editor. */
  removed?: boolean;
  required?: boolean;
  /** Nome dado pelo usuário (vale na ficha e na exigência de etapa). */
  label?: string;
  /** Para que serve o campo (ajuda na ficha e guia do avatar de IA). */
  description?: string;
  /** Troca o tipo de um campo do sistema. */
  type?: SheetFieldType;
  options?: string[];
  /** Temperatura e urgência: nomes das opções fixas. */
  optionLabels?: Record<string, string>;
}
export interface SheetLayoutSection { id: string; title: string; fields: SheetLayoutField[] }
export interface SheetLayout { sections: SheetLayoutSection[] }

const DEFAULT_TITLES: Record<string, string> = {
  [SHEET_SECTION_RESP]: 'Responsáveis',
  [SHEET_SECTION_BUSINESS]: 'Negócio',
  [SHEET_SECTION_EVENT]: 'Evento',
  [SHEET_SECTION_PROFILE]: 'Perfil do contratante',
  [SHEET_SECTION_FORM]: 'Formulário do site',
};

/** Layout padrão = a ficha de antes: mesmas seções, mesma ordem, tudo visível. Campos personalizados do funil entram no fim de "Negócio"/"Evento". */
export function defaultSheetLayout(customFields: FunnelCustomField[] = []): SheetLayout {
  // Contas que não são casa de festas: só o padrão (SDR, Closer, valor da venda e temperatura, renomeáveis) e as respostas de formulário; o resto cada conta monta
  const sections: SheetLayoutSection[] = isServices()
    ? [
        { id: SHEET_SECTION_RESP, title: DEFAULT_TITLES[SHEET_SECTION_RESP], fields: [{ key: 'sdrId' }, { key: 'closerId' }] },
        { id: SHEET_SECTION_BUSINESS, title: DEFAULT_TITLES[SHEET_SECTION_BUSINESS], fields: [{ key: 'dealValue' }, { key: 'temperature' }] },
      ]
    : [SHEET_SECTION_RESP, SHEET_SECTION_BUSINESS, SHEET_SECTION_EVENT, SHEET_SECTION_PROFILE].map(id => ({
        id,
        title: DEFAULT_TITLES[id],
        fields: LEAD_FIELD_CATALOG.filter(f => f.inSheet && f.defaultSection === id).map(f => ({ key: f.key })),
      }));
  // Respostas de formulário do site ficam numa seção à parte
  const formFields = customFields.filter(cf => cf.section === 'form');
  if (formFields.length) sections.push({ id: SHEET_SECTION_FORM, title: DEFAULT_TITLES[SHEET_SECTION_FORM], fields: formFields.map(cf => ({ key: `cf_${cf.id}`, required: Boolean(cf.required) })) });
  customFields.filter(cf => !cf.section || cf.section === 'commercial' || cf.section === 'event').forEach(cf => {
    const target = cf.section === 'event' && !isServices() ? SHEET_SECTION_EVENT : SHEET_SECTION_BUSINESS;
    sections.find(s => s.id === target)!.fields.push({ key: `cf_${cf.id}`, required: Boolean(cf.required) });
  });
  return { sections };
}

type FunnelLike = Pick<CommercialFunnel, 'customFields'> & { sheetLayout?: SheetLayout; duplicateRuleConfig?: any };

/** Travados: o primeiro responsável (SDR), o valor da venda e a temperatura. Podem ser renomeados, nunca retirados. */
export const isLockedField = (key: string) => key === 'sdrId' || key === 'dealValue' || key === 'temperature';

/** Pacote (liga a ficha ao catálogo): pode ser ocultado, nunca apagado. */
export const isHideOnlyField = (key: string) => key === 'packageSold';

const enforceLocked = (sections: SheetLayoutSection[]): SheetLayoutSection[] =>
  sections.map(s => ({ ...s, fields: s.fields.map(f => (isLockedField(f.key) ? { ...f, hidden: false } : isHideOnlyField(f.key) && f.removed ? { ...f, removed: false, hidden: true } : f)) }));

/** Layout salvo do funil, completado: campo novo do catálogo ou personalizado que não está no layout entra no fim (nada some sem querer). */
export function resolveSheetLayout(funnel?: FunnelLike | null): SheetLayout {
  const saved: SheetLayout | undefined = funnel?.sheetLayout || funnel?.duplicateRuleConfig?._sheetLayout;
  const base = defaultSheetLayout(funnel?.customFields || []);
  if (!saved || !Array.isArray(saved.sections) || saved.sections.length === 0) return base;
  const known = new Set<string>();
  // campo extra excluído, ou que passou para a aba Origem, sai da ficha
  const extras = new Set((funnel?.customFields || []).filter(c => c.section !== 'origin').map(c => `cf_${c.id}`));
  const sections = saved.sections.map(s => ({ id: s.id, title: s.title, fields: (s.fields || []).filter(f => { known.add(f.key); return !f.key.startsWith('cf_') || extras.has(f.key); }) }));
  const missing: SheetLayoutField[] = [];
  base.sections.forEach(s => s.fields.forEach(f => { if (!known.has(f.key)) missing.push(f); }));
  if (missing.length) {
    // campo de formulário do site que ainda não está no layout salvo vai para a seção própria
    const formKeys = new Set((funnel?.customFields || []).filter(c => c.section === 'form').map(c => `cf_${c.id}`));
    const toForm = missing.filter(m => formKeys.has(m.key));
    const rest = missing.filter(m => !formKeys.has(m.key));
    if (toForm.length) {
      const at = sections.findIndex(s => s.id === SHEET_SECTION_FORM);
      if (at >= 0) sections[at] = { ...sections[at], fields: [...sections[at].fields, ...toForm] };
      else sections.push({ id: SHEET_SECTION_FORM, title: DEFAULT_TITLES[SHEET_SECTION_FORM], fields: toForm });
    }
    if (rest.length) {
      const idx = sections.length - 1 - (sections[sections.length - 1].id === SHEET_SECTION_FORM ? 1 : 0);
      const last = sections[Math.max(0, idx)];
      sections[Math.max(0, idx)] = { ...last, fields: [...last.fields, ...rest] };
    }
  }
  return { sections: enforceLocked(sections) };
}

/* ───────── Exigência por etapa ───────── */

export interface MissingField { key: string; label: string }

export const isFieldFilled = (lead: Lead, key: string): boolean =>
  Boolean(LEAD_FIELD_BY_KEY[key]?.isFilled(lead)) || str((lead.customFieldValues || {})[fichaValueKey(key)]);

/** Nomes que o usuário deu aos campos do sistema neste funil. */
export function sheetFieldLabels(funnel?: { sheetLayout?: SheetLayout; duplicateRuleConfig?: any } | null): Record<string, string> {
  const saved: SheetLayout | undefined = funnel?.sheetLayout || funnel?.duplicateRuleConfig?._sheetLayout;
  return Object.fromEntries((saved?.sections || []).flatMap(s => s.fields || []).filter(f => f.label).map(f => [f.key, f.label!]));
}

/** Campos exigidos pela etapa de destino que o lead ainda não tem. Etapas de ganho e perda ficam fora (têm fluxo próprio). */
type GateFunnel = { stages?: Array<{ id: string; isWon?: boolean; isLoss?: boolean; requiredFieldKeys?: string[]; exitRequiredFieldKeys?: string[] }>; customFields?: FunnelCustomField[]; sheetLayout?: SheetLayout; duplicateRuleConfig?: any } | undefined | null;

/** Campos exigidos para o lead SAIR da etapa em que está (mover para Perdido nunca é barrado). */
export function leadMissingToLeave(lead: Lead, funnel: GateFunnel, fromStageId: string, toStageId?: string): MissingField[] {
  const stage = funnel?.stages?.find(s => s.id === fromStageId);
  if (!stage || stage.isWon || stage.isLoss || !stage.exitRequiredFieldKeys?.length) return [];
  if (toStageId && toStageId === fromStageId) return [];
  if (toStageId && (funnel?.stages?.find(s => s.id === toStageId)?.isLoss || toStageId === 'lost')) return [];
  return missingForKeys(lead, funnel, stage.exitRequiredFieldKeys);
}

export function leadMissingForStage(lead: Lead, funnel: GateFunnel, stageId: string): MissingField[] {
  const stage = funnel?.stages?.find(s => s.id === stageId);
  if (!stage || stage.isWon || stage.isLoss || !stage.requiredFieldKeys?.length) return [];
  return missingForKeys(lead, funnel, stage.requiredFieldKeys);
}

function missingForKeys(lead: Lead, funnel: GateFunnel, keys: string[]): MissingField[] {
  const out: MissingField[] = [];
  const labels = sheetFieldLabels(funnel);
  const savedLayout: SheetLayout | undefined = funnel?.sheetLayout || funnel?.duplicateRuleConfig?._sheetLayout;
  const removedKeys = new Set((savedLayout?.sections || []).flatMap(sec => sec.fields || []).filter(f => f.removed).map(f => f.key));
  keys.forEach(key => {
    if (removedKeys.has(key)) return; // campo padrão apagado do funil não é mais exigido
    if (key.startsWith('cf_')) {
      const cf = funnel?.customFields?.find(f => `cf_${f.id}` === key);
      const v = (lead.customFieldValues || {})[cf?.id || ''];
      const filled = Array.isArray(v) ? v.length > 0 : (v !== undefined && v !== null && v !== '' && v !== false);
      if (cf && !filled) out.push({ key, label: cf.label });
      return;
    }
    const def = LEAD_FIELD_BY_KEY[key];
    if (def && !isFieldFilled(lead, key)) out.push({ key, label: labels[key] || def.label });
  });
  return out;
}
