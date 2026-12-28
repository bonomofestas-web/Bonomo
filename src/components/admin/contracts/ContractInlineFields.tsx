import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Check, FileText, Loader2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { contractService } from '../../../services/contractService';
import { DateField } from '../../ui/DateField';
import { Select } from '../../ui/Select';
import { eventTypeKey, formatEventType } from '../../../utils/roleLabels';
import type { Contract } from '../../../types/admin';
import { eventFieldOn, eventTypeOf, useContractForm, type ContractExtraValues } from '../../../utils/contractForm';
import { ContractExtraFields } from './ContractExtraFields';

const toMoney = (n?: number) => (n && n > 0 ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const fromMoney = (v: string) => {
  const c = v.replace(/[^\d,.]/g, '');
  return Number(c.includes(',') ? c.replace(/\./g, '').replace(',', '.') : c.replace(/\./g, '')) || 0;
};

type Values = Record<'eventDate' | 'eventType' | 'guestCount' | 'total' | 'name' | 'phone' | 'email' | 'cpf' | 'address' | 'honoree', string>;

/** Cadastro do contrato primeiro; o que faltar vem do contato já vinculado. */
function valuesOf(c: Contract): Values {
  const snap = (c.clientSnapshot || {}) as any;
  const contact = ((c as any).contact || {}) as any;
  return {
    eventDate: (c.eventDate || '').split('T')[0],
    eventType: eventTypeKey(c.eventType),
    guestCount: c.guestCount ? String(c.guestCount) : '',
    total: toMoney(c.totalAmount),
    name: snap.payerName || snap.name || contact.name || '',
    phone: snap.phone || contact.primaryPhone || contact.primary_phone || '',
    email: snap.email || contact.email || '',
    cpf: snap.cpf || contact.cpf || '',
    address: snap.address || contact.address || '',
    honoree: snap.birthdayPersonName || '',
  };
}

/** O que gravar para um campo; null = valor incompleto, ainda não salva. */
function patchOf(key: keyof Values, value: string): Record<string, any> | null {
  const text = value.trim();
  switch (key) {
    case 'eventDate': return { eventDate: value || null };
    case 'eventType': return { eventType: value };
    case 'guestCount': return { guestCount: Number(text) || 0 };
    case 'total': return fromMoney(text) > 0 ? { totalAmount: fromMoney(text) } : null;
    case 'name': return text ? { clientSnapshot: { name: text, payerName: text } } : null;
    case 'phone': return text.replace(/\D/g, '').length >= 10 ? { clientSnapshot: { phone: text } } : null;
    case 'email': return { clientSnapshot: { email: text } };
    case 'cpf': return { clientSnapshot: { cpf: text } };
    case 'address': return { clientSnapshot: { address: text } };
    case 'honoree': return { clientSnapshot: { birthdayPersonName: text } };
  }
}

const labelStyle: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', display: 'block', marginBottom: 3 };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 600, outline: 'none' };

const Heading: React.FC<{ icon: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }> = ({ icon, children, aside }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 8 }}>
    {icon} {children}
    <span style={{ marginLeft: 'auto' }}>{aside}</span>
  </div>
);

interface Props {
  contract: Contract;
  masterId: string;
  readOnly: boolean;
  /** Muda quando o contrato é alterado por fora (janela "Mais dados") */
  version: number;
  onSaved: () => void;
}

/** Ficha editável do pré-contrato: escreve e salva sozinho (ao parar de digitar ou ao sair do campo). */
export const ContractInlineFields: React.FC<Props> = ({ contract, masterId, readOnly, version, onSaved }) => {
  const [values, setValues] = useState<Values>(() => valuesOf(contract));
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saved = useRef<Values>(values);
  const timers = useRef<Partial<Record<keyof Values, number>>>({});
  const latest = useRef<Values>(values);
  // um salvamento por vez: cada um relê o cadastro antes de juntar o campo novo
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const form = useContractForm();
  const show = (key: Parameters<typeof eventFieldOn>[1]) => eventFieldOn(form, key);
  const lbl = (key: Parameters<typeof eventFieldOn>[1]) => form.eventBlock.fields[key].label;
  const types = form.eventTypes.map(t => t.value);
  const typeLabel = (v: string) => eventTypeOf(form, v)?.label || formatEventType(v);

  // Campos adicionais: salvam na mesma fila dos demais, ao parar de digitar
  const [extra, setExtra] = useState<ContractExtraValues>(contract.extraFields || {});
  const extraPending = useRef<{ contractId: string; values: ContractExtraValues } | null>(null);
  const extraTimer = useRef<number | undefined>(undefined);
  const saveExtra = () => {
    window.clearTimeout(extraTimer.current);
    const pending = extraPending.current;
    extraPending.current = null;
    if (!pending || readOnly) return;
    setState('saving');
    chain.current = chain.current.then(async () => {
      const res = await contractService.updateContractBasics({ contractId: pending.contractId, masterId, patch: { extraFields: pending.values } });
      if (!res.success) { setState('idle'); toast.error(res.message || 'Não foi possível salvar.'); return; }
      setState('saved');
      onSaved();
    });
  };
  const changeExtra = (next: ContractExtraValues) => {
    setExtra(next);
    extraPending.current = { contractId: contract.id, values: next };
    window.clearTimeout(extraTimer.current);
    extraTimer.current = window.setTimeout(() => flushExtra.current(), 1200);
  };
  const flushExtra = useRef(saveExtra);
  flushExtra.current = saveExtra;
  useEffect(() => () => flushExtra.current(), [contract.id]);
  useEffect(() => { setExtra(contract.extraFields || {}); }, [contract.id, version]); // eslint-disable-line react-hooks/exhaustive-deps

  // Só recarrega ao trocar de contrato (ou editar por fora): a resposta do banco não atropela a digitação
  useEffect(() => {
    const next = valuesOf(contract);
    saved.current = next;
    latest.current = next;
    setValues(next);
    setState('idle');
  }, [contract.id, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (key: keyof Values) => {
    window.clearTimeout(timers.current[key]);
    delete timers.current[key];
    const value = latest.current[key];
    if (readOnly || value === saved.current[key]) return;
    const patch = patchOf(key, value);
    if (!patch) return;
    const before = saved.current[key];
    saved.current = { ...saved.current, [key]: value };
    const contractId = contract.id;
    setState('saving');
    chain.current = chain.current.then(async () => {
      const res = await contractService.updateContractBasics({ contractId, masterId, patch });
      if (!res.success) {
        saved.current = { ...saved.current, [key]: before };
        setState('idle');
        toast.error(res.message || 'Não foi possível salvar.');
        return;
      }
      setState('saved');
      onSaved();
    });
  };

  // Fechou a ficha no meio da digitação: grava o que ficou pendente
  const flush = useRef(() => { });
  flush.current = () => (Object.keys(timers.current) as Array<keyof Values>).forEach(save);
  useEffect(() => () => flush.current(), [contract.id]);

  const change = (key: keyof Values, value: string, now = false) => {
    latest.current = { ...latest.current, [key]: value };
    setValues(latest.current);
    window.clearTimeout(timers.current[key]);
    if (now) { save(key); return; }
    timers.current[key] = window.setTimeout(() => flush.current(), 1500);
  };

  const field = (key: keyof Values, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, wide = false) => (
    <div style={{ gridColumn: wide ? '1 / -1' : undefined, minWidth: 0 }}>
      <label style={labelStyle}>{label}</label>
      <input {...props} value={values[key]} readOnly={readOnly} style={inputStyle}
        onChange={e => change(key, e.target.value)} onBlur={() => save(key)} />
    </div>
  );

  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 };
  const status = state === 'saving'
    ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}><Loader2 size={12} className="animate-spin" /> Salvando</span>
    : state === 'saved' ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', color: '#059669' }}><Check size={12} /> Salvo</span> : null;

  return (
    <>
      <div>
        <Heading icon={<Calendar size={14} color="#06B6D4" />} aside={status}>{form.eventBlock.on ? `${form.eventBlock.label} e valor` : 'Valor'}</Heading>
        <div style={grid}>
          {show('eventDate') && (
            <div>
              <label style={labelStyle}>{lbl('eventDate')}</label>
              <DateField value={values.eventDate} disabled={readOnly} onChange={e => change('eventDate', e.target.value, true)} style={inputStyle} />
            </div>
          )}
          {show('eventType') && (
            <div>
              <label style={labelStyle}>{lbl('eventType')}</label>
              <Select value={values.eventType} disabled={readOnly} onChange={e => change('eventType', e.target.value, true)} style={inputStyle}>
                {(types.includes(values.eventType) ? types : [values.eventType, ...types]).map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
              </Select>
            </div>
          )}
          {show('guestCount') && field('guestCount', lbl('guestCount'), { inputMode: 'numeric', placeholder: '0' })}
          {field('total', 'Valor total (R$)', { inputMode: 'decimal', placeholder: '0,00' })}
        </div>
      </div>
      <div>
        <Heading icon={<Users size={14} color="#8B5CF6" />}>Contratante</Heading>
        <div style={grid}>
          {field('name', 'Nome', {}, true)}
          {field('phone', 'Telefone', { inputMode: 'tel' })}
          {field('cpf', 'CPF', { inputMode: 'numeric', placeholder: '000.000.000-00' })}
          {field('email', 'E-mail', { type: 'email' }, true)}
          {field('address', 'Endereço', {}, true)}
          {show('honoree') && field('honoree', lbl('honoree') === 'Homenageada' ? 'Aniversariante ou homenageados' : lbl('honoree'), {}, true)}
        </div>
      </div>
      {form.fields.length > 0 && (
        <div>
          <Heading icon={<FileText size={14} color="var(--brand, #14A9D7)" />}>Outros dados do contrato</Heading>
          <ContractExtraFields form={form} values={extra} onChange={changeExtra} readOnly={readOnly} inputStyle={inputStyle} />
        </div>
      )}
    </>
  );
};
