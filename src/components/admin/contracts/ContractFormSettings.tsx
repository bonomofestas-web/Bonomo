import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Checkbox, MultiSelect, Select, Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { announceAgendaChange } from '../agenda/agendaSections';
import { CoverButton } from '../agenda/CoverPicker';
import { PartyBanner } from '../agenda/PartyBanner';
import { ContractPreview, ContractSummary } from './ContractFormViews';
import { LEAD_FIELD_CATALOG } from '../../../utils/leadFieldCatalog';
import { eventFieldOn, getContractForm, markField, newEventType, openForEdit, ROLE_BY_TYPE, ROLE_MARK, setContractForm, setRole, TYPE_BY_ROLE, unmarkField, useContractForm, type ContractExtraFieldDef, type ContractForm, type EventBlockKey } from '../../../utils/contractForm';
import type { FunnelFieldType } from '../../../types/admin';

/** Configuração do formulário de contrato do workspace (só o responsável principal). */
const TYPES: Array<{ id: FunnelFieldType; label: string }> = [
  { id: 'text', label: 'Texto' }, { id: 'long_text', label: 'Texto longo' }, { id: 'number', label: 'Número' }, { id: 'money', label: 'Dinheiro (R$)' }, { id: 'date', label: 'Data' },
  { id: 'select', label: 'Lista' }, { id: 'link', label: 'Link' }, { id: 'todo', label: 'Sim / Não' },
];
// ordem em que os campos marcados aparecem; os de horário e turno têm formato próprio
const ROLE_KEYS: EventBlockKey[] = ['eventType', 'eventDate', 'eventShift', 'eventTime', 'guestCount', 'honoree'];
const ROLE_FORMAT: Record<EventBlockKey, string> = { eventType: 'Lista', eventDate: 'Data', eventShift: 'Turno (na proposta)', eventTime: 'Horário', guestCount: 'Número', honoree: 'Texto' };

const input: React.CSSProperties = { background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: 'var(--adm-text-title)', padding: '7px 10px', fontSize: '0.82rem', minWidth: 0, outline: 'none' };
const card: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 };
const title: React.CSSProperties = { fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const hint: React.CSSProperties = { fontSize: '0.76rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const icon: React.CSSProperties = { display: 'inline-grid', placeItems: 'center', width: 30, height: 30, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', cursor: 'pointer', flexShrink: 0 };
const addBtn: React.CSSProperties = { alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px dashed var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-accent)', fontSize: '0.78rem', fontWeight: 800, padding: '7px 12px', cursor: 'pointer' };
const small: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 };

type Step = 'campos' | 'tipos' | 'anexos';
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Abre sempre no resumo; a edição só entra pelo botão. */
export const ContractFormSettings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { funnels, currentUser } = useAdminState();
  const isOwner = Boolean(currentUser?.id) && currentUser?.id === (currentUser?.masterId || currentUser?.id);
  const saved = useContractForm();
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<Step>('campos');
  const [typeIndex, setTypeIndex] = useState(0);
  const [form, setForm] = useState<ContractForm>(() => copy(getContractForm()));
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<ContractForm>) => setForm(f => ({ ...f, ...p }));
  const block = (p: Partial<ContractForm['eventBlock']>) => patch({ eventBlock: { ...form.eventBlock, ...p } });
  const role = (key: EventBlockKey, p: Partial<ContractForm['eventBlock']['fields'][EventBlockKey]>) => setForm(f => setRole(f, key, p));
  const [hasContracts, setHasContracts] = useState(false);
  const startEdit = () => {
    setForm(openForEdit(copy(saved))); setStep('campos'); setEditing(true);
    const spaceId = currentUser?.masterId || currentUser?.id;
    if (spaceId) void supabase.from('contracts').select('id', { count: 'exact', head: true }).eq('master_id', spaceId).then(({ count }) => setHasContracts(Boolean(count)));
  };
  // o que já foi preenchido fica no contrato, mas não muda de lugar sozinho
  const confirmChange = () => !hasContracts || window.confirm('Já existem contratos. Os valores preenchidos continuam guardados, mas não passam para o novo formato do campo. Continuar?');
  const field = (i: number, p: Partial<ContractExtraFieldDef>) => patch({ fields: form.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const moveField = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= form.fields.length) return; const next = [...form.fields]; [next[i], next[j]] = [next[j], next[i]]; patch({ fields: next }); };

  // Campos da ficha que podem preencher um campo do contrato: os nativos e os personalizados de cada funil
  const sheetOptions = [
    ...LEAD_FIELD_CATALOG.map(f => ({ id: `native:${f.key}`, label: f.label })),
    ...funnels.flatMap(fn => (fn.customFields || []).filter(c => c.section !== 'origin').map(c => ({ id: `${fn.id}:${c.id}`, label: `${c.label} · ${fn.name}` }))),
  ];

  const save = async () => {
    if (form.fields.some(f => !f.label.trim()) || ROLE_KEYS.some(k => eventFieldOn(form, k) && !form.eventBlock.fields[k].label.trim())) { toast.error('Dê um nome a todos os campos.'); return; }
    if (eventFieldOn(form, 'eventType') && !form.eventTypes.length) { toast.error('Cadastre pelo menos um tipo em "Tipos e capas".'); return; }
    if (form.eventTypes.some(t => !t.label.trim())) { toast.error('Dê um nome a todos os tipos.'); return; }
    const clean: ContractForm = {
      ...form,
      fields: form.fields.map(f => ({ ...f, label: f.label.trim(), options: f.type === 'select' ? (f.options || []).map(o => o.trim()).filter(Boolean) : undefined })),
    };
    setSaving(true);
    const { error } = await supabase.rpc('space_set_contract_form', { p_form: clean });
    setSaving(false);
    if (error) { toast.error(error.message || 'Não foi possível salvar.'); return; }
    setContractForm(clean);
    announceAgendaChange();
    toast.success('Contrato configurado. Vale para os próximos preenchimentos.');
    setEditing(false);
  };

  const check = (label: string, checked: boolean, onChange: () => void) => (
    <span style={small}><Switch size="sm" checked={checked} onChange={onChange} /> {label}</span>
  );

  // todo item tem o mesmo controle de obrigatório, sempre na mesma coluna
  const requiredSlot = (checked: boolean, onChange: () => void) => <span style={{ ...small, width: 112 }}><Switch size="sm" checked={checked} onChange={onChange} /> Obrigatório</span>;
  // tipos como cartões: a capa é o que se vê; o escolhido abre os campos embaixo
  const at = Math.min(typeIndex, form.eventTypes.length - 1);
  const chosen = form.eventTypes[at];
  const setType = (p: Partial<typeof chosen>) => patch({ eventTypes: form.eventTypes.map((x, j) => (j === at ? { ...x, ...p } : x)) });
  const addType = () => {
    patch({ eventTypes: [...form.eventTypes, newEventType('')] });
    setTypeIndex(form.eventTypes.length);
  };
  const typeList = (
    <>
      <p style={hint}>{eventFieldOn(form, 'honoree') ? 'Toque em um tipo para mudar o nome, a capa e como chamar a pessoa homenageada.' : 'Toque em um tipo para mudar o nome e a capa.'}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
        {form.eventTypes.map((t, i) => (
          <button key={t.value} type="button" aria-pressed={i === at} onClick={() => setTypeIndex(i)}
            style={{ padding: 3, borderRadius: 14, border: `2px solid ${i === at ? 'var(--adm-accent)' : 'transparent'}`, background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', minWidth: 0 }}>
            <PartyBanner title={t.label || 'Novo tipo'} type={t.label} cover={t.cover} height={86} />
          </button>
        ))}
        <button type="button" onClick={addType} style={{ ...addBtn, alignSelf: 'stretch', justifyContent: 'center', minHeight: 92, borderRadius: 12 }}><Plus size={16} /> Novo tipo</button>
      </div>
      {chosen && (
        <div style={{ ...card, borderColor: 'var(--adm-accent)' }}>
          <label style={{ ...small, flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>Nome do tipo<input style={input} value={chosen.label} maxLength={40} onChange={e => setType({ label: e.target.value })} /></label>
          {eventFieldOn(form, 'honoree') && <label style={{ ...small, flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>Como pedir o nome no contrato<input style={input} value={chosen.person} placeholder="Ex.: Nome do(a) responsável" maxLength={60} onChange={e => setType({ person: e.target.value })} /></label>}
          <div style={{ ...row, justifyContent: 'space-between' }}>
            {/* cover null = volta para a automática */}
            <CoverButton value={chosen.cover} title={chosen.label || 'Evento'} type={chosen.label} onSave={cover => setType({ cover: cover || undefined })} />
            {<button type="button" style={{ ...addBtn, borderStyle: 'solid', color: '#DC2626' }} onClick={() => { patch({ eventTypes: form.eventTypes.filter((_, j) => j !== at) }); setTypeIndex(0); }}><Trash2 size={13} /> Remover tipo</button>}
          </div>
        </div>
      )}
    </>
  );
  const typesOn = eventFieldOn(form, 'eventType');
  const steps: Array<[Step, string]> = [['campos', 'Campos'], ...(typesOn ? [['tipos', 'Tipos e capas'] as [Step, string]] : []), ['anexos', 'Anexos']];
  const cancel = () => { setForm(copy(saved)); setEditing(false); };
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
      <div style={{ flex: 1 }}>
        <div style={{ ...title, fontSize: '1rem' }}>{editing ? 'Editando o contrato' : 'Contrato'}</div>
        <p style={hint}>{editing ? 'A prévia ao lado mostra como o contrato vai ficar para quem preenche. Contratos já aprovados não mudam.' : 'O que o contrato pede neste workspace.'}</p>
      </div>
      {!editing && isOwner && <button type="button" onClick={startEdit} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.82rem', padding: '8px 16px', cursor: 'pointer' }}><Pencil size={14} /> Editar</button>}
      <button type="button" aria-label="Fechar" onClick={onClose} style={icon}><X size={16} /></button>
    </div>
  );

  const body = !editing ? (
    <div style={{ flex: 1, overflowY: 'auto', padding: 18 }}>
      <ContractSummary form={saved} />
      {!isOwner && <p style={{ ...hint, marginTop: 12 }}>Só o responsável principal pode editar.</p>}
    </div>
  ) : null;

  const window_ = (
      <div role="dialog" aria-modal="true" aria-label="Contrato" style={{ width: '100%', maxWidth: editing ? 1120 : 760, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        {header}
        {body || (<>
        <div role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '10px 18px 0' }}>
          {steps.map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-selected={step === id} onClick={() => setStep(id)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 999, border: `1px solid ${step === id ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: step === id ? 'var(--adm-accent)' : 'transparent', color: step === id ? '#fff' : 'var(--adm-text-muted)', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{step === id && <Check size={13} />}{name}</button>
          ))}
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 18, display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '1.4 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {step === 'tipos' && typesOn && typeList}
          {step === 'anexos' && <div style={card}>
            <span style={title}>Anexos</span>
            {([['signedContract', 'Contrato assinado'], ['signalReceipt', 'Comprovante do sinal']] as const).map(([k, name]) => (
              <div key={k} style={row}>
                <span style={{ ...small, flex: 1 }}>{name}</span>
                {requiredSlot(form.required[k], () => patch({ required: { ...form.required, [k]: !form.required[k] } }))}
              </div>
            ))}
          </div>}

          {step === 'campos' && <div style={card}>
            <span style={title}>Entrega do serviço</span>
            <div style={row}><span style={small}>Nome da seção</span><input style={{ ...input, flex: '1 1 200px' }} value={form.eventBlock.label} maxLength={40} onChange={e => block({ label: e.target.value })} /></div>
            <p style={hint}>Todos os campos podem ser renomeados ou excluídos. A marcação diz ao sistema o que aquele campo representa.</p>
            {!eventFieldOn(form, 'eventDate') && <p style={{ ...hint, color: '#D97706', fontWeight: 700 }}>Sem um campo de data marcado como Data da agenda, o contrato não aparece na agenda.</p>}
            {ROLE_KEYS.filter(k => eventFieldOn(form, k)).map(key => {
              const f = form.eventBlock.fields[key];
              return (
                <div key={key} style={{ ...card, padding: 10, gap: 8, borderColor: 'var(--adm-accent)' }}>
                  <div style={row}>
                    <input style={{ ...input, flex: '2 1 180px' }} value={f.label} placeholder="Nome do campo" maxLength={40} onChange={e => role(key, { label: e.target.value })} />
                    <span style={{ ...small, minWidth: 140 }}>{ROLE_FORMAT[key]}</span>
                    {key === 'eventShift' ? <span style={{ width: 112 }} /> : requiredSlot(f.required, () => role(key, { required: !f.required }))}
                    <button type="button" aria-label="Excluir campo" style={icon} onClick={() => { if (confirmChange()) role(key, { on: false }); }}><Trash2 size={14} /></button>
                  </div>
                  <Checkbox checked disabled={!TYPE_BY_ROLE[key]} label={ROLE_MARK[key]} onChange={() => { if (confirmChange()) setForm(x => unmarkField(x, key)); }} />
                </div>
              );
            })}
            {form.packageField.on && (
              <div style={{ ...card, padding: 10, gap: 8 }}>
                <div style={row}>
                  <input style={{ ...input, flex: '2 1 180px' }} value={form.packageField.label} maxLength={40} onChange={e => patch({ packageField: { ...form.packageField, label: e.target.value } })} />
                  <span style={{ ...small, minWidth: 140 }}>O que foi vendido</span>
                  {requiredSlot(form.packageField.required, () => patch({ packageField: { ...form.packageField, required: !form.packageField.required } }))}
                  <button type="button" aria-label="Excluir campo" style={icon} onClick={() => { if (confirmChange()) patch({ packageField: { ...form.packageField, on: false } }); }}><Trash2 size={14} /></button>
                </div>
              </div>
            )}
            {form.fields.map((f, i) => {
              const markAs = ROLE_BY_TYPE[f.type];
              return (
              <div key={f.id} style={{ ...card, padding: 10, gap: 8 }}>
                <div style={row}>
                  <input style={{ ...input, flex: '2 1 180px' }} value={f.label} placeholder="Nome do campo" maxLength={60} onChange={e => field(i, { label: e.target.value })} />
                  <Select value={f.type} onChange={e => field(i, { type: e.target.value as FunnelFieldType })} style={{ ...input, minWidth: 140 }}>
                    {TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </Select>
                  {requiredSlot(Boolean(f.required), () => field(i, { required: !f.required }))}
                  <button type="button" aria-label="Subir" style={{ ...icon, opacity: i ? 1 : 0.3 }} onClick={() => moveField(i, -1)}><ArrowUp size={14} /></button>
                  <button type="button" aria-label="Descer" style={{ ...icon, opacity: i < form.fields.length - 1 ? 1 : 0.3 }} onClick={() => moveField(i, 1)}><ArrowDown size={14} /></button>
                  <button type="button" aria-label="Remover campo" style={icon} onClick={() => patch({ fields: form.fields.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
                </div>
                {markAs && !eventFieldOn(form, markAs) && <Checkbox checked={false} label={`Marcar como: ${ROLE_MARK[markAs]}`} onChange={() => { if (confirmChange()) setForm(x => markField(x, f.id)); }} />}
                {f.type === 'select' && <input style={input} value={(f.options || []).join(', ')} placeholder="Opções separadas por vírgula" onChange={e => field(i, { options: e.target.value.split(',').map(o => o.replace(/^\s+/, '')) })} />}
                <div style={row}>
                  <span style={small}>Vem da ficha</span>
                  <MultiSelect label="Campos da ficha" allLabel="Nenhum (preenche na mão)" value={f.sources || []} options={sheetOptions} onChange={v => field(i, { sources: v.length ? v : undefined })} />
                  {f.type === 'date' && check('Mostrar na agenda como prazo', Boolean(f.agenda?.show), () => field(i, { agenda: { ...f.agenda, show: !f.agenda?.show } }))}
                  {f.type === 'date' && f.agenda?.show && <input type="color" aria-label="Cor na agenda" value={f.agenda.color || '#EA580C'} onChange={e => field(i, { agenda: { ...f.agenda, show: true, color: e.target.value } })} style={{ width: 30, height: 26, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }} />}
                  {f.type === 'date' && f.agenda?.show && <CoverButton value={f.agenda.cover} title={f.label || 'Prazo'} type="Prazo" auto={/entreg/i.test(f.label) ? 'entrega' : 'padrao'} onSave={cover => field(i, { agenda: { ...f.agenda!, cover: cover || undefined } })} />}
                </div>
              </div>
              );
            })}
            <div style={row}>
              <button type="button" style={addBtn} onClick={() => patch({ fields: [...form.fields, { id: `ct_${Date.now().toString(36)}`, label: '', type: 'text' }] })}><Plus size={14} /> Adicionar campo</button>
              {(['eventTime', 'eventShift'] as const).filter(k => !eventFieldOn(form, k)).map(k => <button key={k} type="button" style={addBtn} onClick={() => role(k, { on: true })}><Plus size={14} /> {k === 'eventTime' ? 'Horário' : 'Turno'}</button>)}
              {!form.packageField.on && <button type="button" style={addBtn} onClick={() => patch({ packageField: { ...form.packageField, on: true } })}><Plus size={14} /> O que foi vendido</button>}
            </div>
          </div>}
        </div>
        <div style={{ flex: '1 1 300px', minWidth: 0, position: 'sticky', top: 0 }}>
          <ContractPreview form={form} typeIndex={at} />
        </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" onClick={cancel} style={{ ...input, cursor: 'pointer', fontWeight: 700 }}>Cancelar</button>
          <button type="button" disabled={saving} onClick={() => void save()} style={{ border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.82rem', padding: '8px 18px', cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Salvar'}</button>
        </div>
        </>)}
      </div>
  );
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>{window_}</div>,
    document.body,
  );
};
