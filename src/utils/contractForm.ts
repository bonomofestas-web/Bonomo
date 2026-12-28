/**
 * Formulário de contrato da conta (qualquer tipo de negócio). A fonte é o banco (workspace_settings.contract_form);
 * as bases abaixo repetem o que o código tinha antes e só valem se a leitura falhar.
 */
import { useSyncExternalStore } from 'react';
import { isServices } from './segment';
import type { FunnelFieldType } from '../types/admin';

import type { CoverValue } from '../components/admin/agenda/coverCatalog';
export interface ContractFieldToggle { on: boolean; label: string; required: boolean }
export interface EventPersonSlot { role: string; label: string; placeholder: string; optional?: boolean }
export interface ContractEventType { value: string; label: string; person: string; personPlaceholder: string; people: { heading: string; slots: EventPersonSlot[] }; cover?: CoverValue }
export type EventBlockKey = 'eventType' | 'eventDate' | 'eventShift' | 'eventTime' | 'guestCount' | 'honoree';
/** Campo adicional criado pelo Master. `sources`: campos da ficha que preenchem ("native:<chave>" ou "<funil>:<campo>"). */
export interface ContractExtraFieldDef { id: string; label: string; type: FunnelFieldType; options?: string[]; required?: boolean; sources?: string[]; agenda?: { show: boolean; color?: string; cover?: CoverValue } }
/** Valor guardado no contrato (contracts.extra_fields): o nome vai junto para o registro continuar legível. */
export interface ContractExtraValue { label: string; type: FunnelFieldType; value: string | number | boolean }
export type ContractExtraValues = Record<string, ContractExtraValue>;
export interface ContractForm {
  version: number;
  eventBlock: { on: boolean; label: string; fields: Record<EventBlockKey, ContractFieldToggle> };
  packageField: ContractFieldToggle;
  required: { signedContract: boolean; signalReceipt: boolean };
  eventTypes: ContractEventType[];
  shifts: Array<{ value: string; label: string }>;
  fields: ContractExtraFieldDef[];
  /** Quando o responsável passou pelo passo a passo de venda e contrato. */
  setupAt?: string;
}

export const PARTY_CONTRACT_FORM: ContractForm = {"version":1,"eventBlock":{"on":true,"label":"Festa","fields":{"eventType":{"on":true,"label":"Tipo de evento","required":true},"eventDate":{"on":true,"label":"Data da festa","required":true},"eventShift":{"on":true,"label":"Turno da festa","required":false},"eventTime":{"on":true,"label":"Horário","required":false},"guestCount":{"on":true,"label":"Convidados","required":true},"honoree":{"on":true,"label":"Homenageada","required":true}}},"packageField":{"on":true,"label":"Pacote","required":false},"required":{"signedContract":true,"signalReceipt":true},"eventTypes":[{"value":"15_anos","label":"15 Anos","person":"Nome da debutante","personPlaceholder":"Quem vai ser homenageada","people":{"heading":"Debutante","slots":[{"role":"debutante","label":"Debutante","placeholder":"Nome da debutante"}]}},{"value":"casamento","label":"Casamento","person":"Nome dos noivos","personPlaceholder":"Ex.: Ana e Pedro","people":{"heading":"Noivos","slots":[{"role":"noivo","label":"Noiva / Noivo","placeholder":"Nome do(a) noivo(a)"},{"role":"noivo","label":"Noiva / Noivo","placeholder":"Nome do(a) segundo(a) noivo(a)","optional":true}]}},{"value":"aniversario","label":"Aniversário","person":"Nome do(a) aniversariante","personPlaceholder":"Quem faz aniversário","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}},{"value":"infantil","label":"Infantil","person":"Nome do(a) aniversariante","personPlaceholder":"Quem faz aniversário","people":{"heading":"Aniversariante","slots":[{"role":"aniversariante","label":"Criança","placeholder":"Nome da criança"}]}},{"value":"formatura","label":"Formatura","person":"Nome do(a) formando(a)","personPlaceholder":"Quem se forma","people":{"heading":"Empresa responsável","slots":[{"role":"empresa","label":"Empresa","placeholder":"Nome da empresa"}]}},{"value":"bodas","label":"Bodas","person":"Nome dos homenageados","personPlaceholder":"Ex.: Maria e João","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}},{"value":"corporativo","label":"Corporativo","person":"Nome da empresa ou evento","personPlaceholder":"Ex.: Confraternização ACME","people":{"heading":"Empresa responsável","slots":[{"role":"empresa","label":"Empresa","placeholder":"Nome da empresa"}]}},{"value":"outro","label":"Outro","person":"Nome do(a) homenageado(a)","personPlaceholder":"Quem é homenageado","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}}],"shifts":[{"value":"manha","label":"Manhã"},{"value":"tarde","label":"Tarde"},{"value":"noite","label":"Noite"},{"value":"dia_inteiro","label":"Dia inteiro"}],"fields":[]};

/** Base de qualquer negócio: entrega do serviço com a data que vai para a agenda. Os demais campos a conta liga ou cria. */
export const SERVICES_CONTRACT_FORM: ContractForm = {
  version: 1,
  eventBlock: {
    on: true, label: 'Entrega do serviço',
    fields: {
      eventType: { on: false, label: 'Tipo de serviço', required: true },
      eventDate: { on: true, label: 'Data da entrega', required: false },
      eventShift: { on: false, label: 'Turno', required: false },
      eventTime: { on: false, label: 'Horário', required: false },
      guestCount: { on: false, label: 'Quantidade de pessoas', required: false },
      honoree: { on: false, label: 'Pessoa homenageada', required: false },
    },
  },
  packageField: { on: true, label: 'O que foi vendido', required: false },
  required: { signedContract: false, signalReceipt: false },
  eventTypes: [],
  shifts: PARTY_CONTRACT_FORM.shifts,
  fields: [],
};

/** Completa o que vier do banco com a base (configuração antiga ou parcial nunca quebra a tela). */
export const normalizeContractForm = (raw: unknown): ContractForm => {
  const base = isServices() ? SERVICES_CONTRACT_FORM : PARTY_CONTRACT_FORM;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ContractForm>;
  return {
    version: 1,
    eventBlock: { ...base.eventBlock, ...r.eventBlock, fields: { ...base.eventBlock.fields, ...r.eventBlock?.fields } },
    packageField: { ...base.packageField, ...r.packageField },
    required: { ...base.required, ...r.required },
    eventTypes: Array.isArray(r.eventTypes) ? r.eventTypes : base.eventTypes,
    shifts: r.shifts?.length ? r.shifts : base.shifts,
    fields: Array.isArray(r.fields) ? r.fields : [],
    setupAt: r.setupAt,
  };
};

export type ContractModelId = 'party' | 'services' | 'blank';
export const CONTRACT_MODELS: Array<{ id: ContractModelId; name: string; hint: string }> = [
  { id: 'party', name: 'Festas e eventos', hint: 'Tipo de evento, data, turno, convidados, homenageado e pacote. Exige contrato assinado e sinal.' },
  { id: 'services', name: 'Serviços', hint: 'O que foi vendido e a data da entrega, que vai para a agenda.' },
  { id: 'blank', name: 'Em branco', hint: 'Só o básico. Você cria os campos que quiser.' },
];
export const contractModel = (id: ContractModelId): ContractForm => {
  if (id === 'party') return { ...PARTY_CONTRACT_FORM };
  if (id === 'services') return { ...SERVICES_CONTRACT_FORM };
  const { fields } = SERVICES_CONTRACT_FORM.eventBlock;
  return { ...SERVICES_CONTRACT_FORM, eventBlock: { ...SERVICES_CONTRACT_FORM.eventBlock, on: false, fields: { ...fields, eventDate: { ...fields.eventDate, on: false } } } };
};

let current: ContractForm | null = null;
let fallback: ContractForm | null = null;
let fallbackServices = false;
const listeners = new Set<() => void>();

export const setContractForm = (raw: unknown | null) => { current = raw ? normalizeContractForm(raw) : null; listeners.forEach(l => l()); };
export const isContractFormLoaded = () => current !== null;
/** Para regras fora de componentes React (serviços). */
export const getContractForm = (): ContractForm => {
  if (current) return current;
  if (!fallback || fallbackServices !== isServices()) { fallbackServices = isServices(); fallback = fallbackServices ? SERVICES_CONTRACT_FORM : PARTY_CONTRACT_FORM; }
  return fallback;
};
export const useContractForm = (): ContractForm => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getContractForm, getContractForm);

/** Item do bloco do evento visível (bloco ligado e item ligado). */
export const eventFieldOn = (form: ContractForm, key: EventBlockKey) => form.eventBlock.on && form.eventBlock.fields[key].on;
export const eventFieldRequired = (form: ContractForm, key: EventBlockKey) => eventFieldOn(form, key) && form.eventBlock.fields[key].required;
export const eventTypeOf = (form: ContractForm, value?: string | null): ContractEventType | undefined => form.eventTypes.find(t => t.value === value);

/** Conta sem o campo que define o tipo grava "outro": o padrão de festa só vale para quem usa tipos. */
export const fallbackEventType = (partyDefault: string) => (eventFieldOn(getContractForm(), 'eventType') ? partyDefault : 'outro');

/** A data só trava o dia do negócio quando a entrega ocupa o espaço (tem turno ou quantidade de pessoas); um prazo de entrega não. */
export const contractBlocksDay = () => eventFieldOn(getContractForm(), 'eventShift') || eventFieldOn(getContractForm(), 'guestCount');

// ---- Editor: os campos "marcados" (colunas do contrato) e os criados pela conta formam uma lista só. ----
/** Tipo de campo que pode receber cada marcação. */
export const ROLE_BY_TYPE: Partial<Record<FunnelFieldType, EventBlockKey>> = { date: 'eventDate', select: 'eventType', number: 'guestCount', text: 'honoree' };
export const TYPE_BY_ROLE: Partial<Record<EventBlockKey, FunnelFieldType>> = { eventDate: 'date', eventType: 'select', guestCount: 'number', honoree: 'text' };
export const ROLE_MARK: Record<EventBlockKey, string> = { eventDate: 'Data da agenda', eventType: 'Define o tipo do contrato', eventTime: 'Horário da agenda', eventShift: 'Turno', guestCount: 'Quantidade de pessoas', honoree: 'Pessoa homenageada' };

export const newEventType = (label: string): ContractEventType => ({
  value: `tipo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, label,
  person: 'Nome do(a) responsável', personPlaceholder: '', people: { heading: 'Responsável', slots: [{ role: 'aniversariante', label: 'Responsável', placeholder: 'Nome' }] },
});

/** Seção desligada passa a significar "nenhum campo marcado", para ligar um não trazer os outros de volta. */
export const openForEdit = (form: ContractForm): ContractForm => {
  if (form.eventBlock.on) return form;
  const fields = Object.fromEntries(Object.entries(form.eventBlock.fields).map(([k, f]) => [k, { ...f, on: false }])) as ContractForm['eventBlock']['fields'];
  return { ...form, eventBlock: { ...form.eventBlock, fields } };
};

export const setRole = (form: ContractForm, key: EventBlockKey, patch: Partial<ContractFieldToggle>): ContractForm => {
  const fields = { ...form.eventBlock.fields, [key]: { ...form.eventBlock.fields[key], ...patch } };
  return { ...form, eventBlock: { ...form.eventBlock, fields, on: Object.values(fields).some(f => f.on) } };
};

/** Campo criado vira o campo marcado. Numa lista, as opções viram os tipos (o de mesmo nome mantém capa e pessoas). */
export const markField = (form: ContractForm, id: string): ContractForm => {
  const def = form.fields.find(f => f.id === id);
  const key = def && ROLE_BY_TYPE[def.type];
  if (!def || !key || form.eventBlock.fields[key].on) return form;
  const next = setRole(form, key, { on: true, label: def.label || ROLE_MARK[key], required: Boolean(def.required) });
  const options = (def.options || []).map(o => o.trim()).filter(Boolean);
  return {
    ...next,
    fields: form.fields.filter(f => f.id !== id),
    eventTypes: key === 'eventType' && options.length ? options.map(o => form.eventTypes.find(t => t.label === o) || newEventType(o)) : form.eventTypes,
  };
};

/** O caminho de volta: o campo marcado vira um campo comum, sem perder nome, obrigatório e opções. */
export const unmarkField = (form: ContractForm, key: EventBlockKey): ContractForm => {
  const type = TYPE_BY_ROLE[key];
  const current = form.eventBlock.fields[key];
  const next = setRole(form, key, { on: false });
  if (!type) return next;
  const def: ContractExtraFieldDef = { id: `ct_${Date.now().toString(36)}`, label: current.label, type, required: current.required, ...(type === 'select' ? { options: form.eventTypes.map(t => t.label) } : {}) };
  return { ...next, fields: [def, ...form.fields] };
};

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';
type SheetRecord = { customFieldValues?: Record<string, unknown> | null } | null | undefined;

/** Valores que vêm da ficha para os campos adicionais (cópia: mudar a ficha depois não mexe no contrato). */
export const prefillExtra = (form: ContractForm, src: { lead?: SheetRecord; client?: { funnelFieldValues?: Record<string, Record<string, unknown>> } | null }): ContractExtraValues => {
  const out: ContractExtraValues = {};
  const lead = src.lead as (Record<string, unknown> & { customFieldValues?: Record<string, unknown> }) | null | undefined;
  for (const def of form.fields) {
    for (const s of def.sources || []) {
      let v: unknown;
      if (s.startsWith('native:')) {
        const key = s.slice(7);
        v = lead?.customFieldValues?.[`ficha_${key}`] ?? lead?.[key];
      } else {
        const [funnelId, fieldId] = s.split(':');
        v = lead?.customFieldValues?.[fieldId] ?? src.client?.funnelFieldValues?.[funnelId]?.[fieldId];
      }
      if (!isEmpty(v) && ['string', 'number', 'boolean'].includes(typeof v)) {
        out[def.id] = { label: def.label, type: def.type, value: v as string | number | boolean };
        break;
      }
    }
  }
  return out;
};

export const missingExtra = (form: ContractForm, values?: ContractExtraValues | null): string[] =>
  form.fields.filter(d => d.required && isEmpty(values?.[d.id]?.value)).map(d => d.label);

export const formatExtraValue = (v: ContractExtraValue): string => {
  if (v.type === 'money') return Number(v.value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (v.type === 'date') return String(v.value).split('-').reverse().join('/');
  if (v.type === 'todo') return v.value ? 'Sim' : 'Não';
  return String(v.value);
};
