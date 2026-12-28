// Visão do formulário de contrato: resumo do que está configurado e prévia de como quem preenche vai ver.
import React from 'react';
import { Paperclip } from 'lucide-react';
import { PartyBanner } from '../agenda/PartyBanner';
import { eventFieldOn, ROLE_MARK, type ContractForm, type EventBlockKey } from '../../../utils/contractForm';

const KEYS: EventBlockKey[] = ['eventType', 'eventDate', 'eventShift', 'eventTime', 'guestCount', 'honoree'];
const TYPE_NAME: Record<string, string> = { text: 'Texto', long_text: 'Texto longo', number: 'Número', money: 'Dinheiro', date: 'Data', select: 'Lista', link: 'Link', todo: 'Sim / Não' };
const ATTACHMENTS = [['signedContract', 'Contrato assinado'], ['signalReceipt', 'Comprovante do sinal']] as const;
const muted = 'var(--adm-text-muted)';
const heading: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: muted };

const eventFields = (form: ContractForm) => (form.eventBlock.on ? KEYS.filter(k => form.eventBlock.fields[k].on).map(k => ({ key: k, ...form.eventBlock.fields[k] })) : []);

const Chip: React.FC<{ label: string; required?: boolean; detail?: string }> = ({ label, required, detail }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
    {label}
    {detail && <span style={{ fontWeight: 600, color: muted }}>{detail}</span>}
    {required && <span style={{ fontSize: '0.62rem', fontWeight: 800, color: 'var(--adm-accent)', textTransform: 'uppercase' }}>obrigatório</span>}
  </span>
);
const Group: React.FC<{ name: string; empty?: string; children: React.ReactNode }> = ({ name, children }) => (
  <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <span style={heading}>{name}</span>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{children}</div>
  </section>
);
const nothing = (text: string) => <span style={{ fontSize: '0.78rem', color: muted }}>{text}</span>;

export const ContractSummary: React.FC<{ form: ContractForm }> = ({ form }) => {
  const fields = eventFields(form);
  const types = eventFieldOn(form, 'eventType') ? form.eventTypes : [];
  const attachments = ATTACHMENTS.filter(([k]) => form.required[k]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Group name={form.eventBlock.on ? form.eventBlock.label : 'Entrega do serviço'}>
        {fields.map(f => <Chip key={f.key} label={f.label} detail={f.key === 'eventDate' || f.key === 'eventType' ? ROLE_MARK[f.key] : undefined} required={f.required && f.key !== 'eventShift'} />)}
        {form.packageField.on && <Chip label={form.packageField.label} required={form.packageField.required} />}
        {form.fields.map(f => <Chip key={f.id} label={f.label} detail={`${TYPE_NAME[f.type] || f.type}${f.agenda?.show ? ' · prazo na agenda' : ''}`} required={f.required} />)}
        {!fields.length && !form.packageField.on && !form.fields.length && nothing('Nenhum campo configurado.')}
      </Group>
      {types.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={heading}>Tipos e capas</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
            {types.map(t => <PartyBanner key={t.value} title={t.label} type={t.label} cover={t.cover} height={86} />)}
          </div>
        </section>
      )}
      <Group name="Anexos obrigatórios">
        {attachments.length ? attachments.map(([k, name]) => <Chip key={k} label={name} />) : nothing('Nenhum anexo é exigido.')}
      </Group>
    </div>
  );
};

export const ContractPreview: React.FC<{ form: ContractForm; typeIndex: number }> = ({ form, typeIndex }) => {
  const type = form.eventTypes[typeIndex] || form.eventTypes[0];
  const fields = eventFields(form);
  const hasTypes = fields.some(f => f.key === 'eventType');
  const box = (label: string, required: boolean, value = '') => (
    <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
      <span style={{ fontSize: '0.68rem', fontWeight: 700, color: muted }}>{label || 'Sem nome'}{required && <span style={{ color: '#DC2626' }}> *</span>}</span>
      <span style={{ height: 30, borderRadius: 7, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', padding: '0 8px', fontSize: '0.74rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>{value}</span>
    </div>
  );
  return (
    <div aria-label="Prévia do contrato" style={{ border: '1px dashed var(--adm-border)', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={heading}>Prévia: como quem preenche vai ver</span>
      {hasTypes && type && <PartyBanner title={type.label || 'Novo tipo'} type={type.label} cover={type.cover} height={96} />}
      <div style={{ fontSize: '0.72rem', color: muted }}>Cliente, valor, pagamento, equipe e anexos sempre fazem parte do contrato.</div>
      {(form.eventBlock.on || form.packageField.on) && (
        <>
          <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{form.eventBlock.on ? form.eventBlock.label : 'Venda'}</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {fields.filter(f => f.key !== 'eventShift').map(f => f.key === 'honoree' && type && hasTypes ? box(type.person, f.required) : box(f.label, f.required, f.key === 'eventType' ? type?.label : ''))}
            {form.packageField.on && box(form.packageField.label, form.packageField.required)}
          </div>
        </>
      )}
      {form.fields.length > 0 && (
        <>
          <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>Mais informações</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{form.fields.map(f => <React.Fragment key={f.id}>{box(f.label, Boolean(f.required), f.type === 'select' ? f.options?.[0] : '')}</React.Fragment>)}</div>
        </>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {ATTACHMENTS.map(([k, name]) => <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', fontWeight: 700, color: muted, border: '1px dashed var(--adm-border)', borderRadius: 7, padding: '5px 8px' }}><Paperclip size={11} />{name}{form.required[k] && <span style={{ color: '#DC2626' }}>*</span>}</span>)}
      </div>
    </div>
  );
};
