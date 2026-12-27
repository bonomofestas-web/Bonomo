import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { MultiSelect, Select, Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { announceAgendaChange } from '../agenda/agendaSections';
import { LEAD_FIELD_CATALOG } from '../../../utils/leadFieldCatalog';
import { getContractForm, setContractForm, type ContractExtraFieldDef, type ContractForm, type EventBlockKey } from '../../../utils/contractForm';
import type { FunnelFieldType } from '../../../types/admin';

/** Configuração do formulário de contrato do workspace (só o responsável principal). */
const TYPES: Array<{ id: FunnelFieldType; label: string }> = [
  { id: 'text', label: 'Texto' }, { id: 'long_text', label: 'Texto longo' }, { id: 'number', label: 'Número' }, { id: 'money', label: 'Dinheiro (R$)' }, { id: 'date', label: 'Data' },
  { id: 'select', label: 'Lista' }, { id: 'link', label: 'Link' }, { id: 'todo', label: 'Sim / Não' },
];
const EVENT_KEYS: EventBlockKey[] = ['eventType', 'eventDate', 'eventShift', 'eventTime', 'guestCount', 'honoree'];
const EVENT_KEY_HINT: Record<EventBlockKey, string> = { eventType: 'Tipo', eventDate: 'Data', eventShift: 'Turno (na proposta)', eventTime: 'Horário', guestCount: 'Quantidade', honoree: 'Pessoa homenageada' };
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'item';

const input: React.CSSProperties = { background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: 'var(--adm-text-title)', padding: '7px 10px', fontSize: '0.82rem', minWidth: 0, outline: 'none' };
const card: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 };
const title: React.CSSProperties = { fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const hint: React.CSSProperties = { fontSize: '0.76rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const icon: React.CSSProperties = { display: 'inline-grid', placeItems: 'center', width: 30, height: 30, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', cursor: 'pointer', flexShrink: 0 };
const addBtn: React.CSSProperties = { alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px dashed var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-accent)', fontSize: '0.78rem', fontWeight: 800, padding: '7px 12px', cursor: 'pointer' };
const small: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 };

export const ContractFormSettings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { funnels } = useAdminState();
  const [form, setForm] = useState<ContractForm>(() => JSON.parse(JSON.stringify(getContractForm())));
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<ContractForm>) => setForm(f => ({ ...f, ...p }));
  const block = (p: Partial<ContractForm['eventBlock']>) => patch({ eventBlock: { ...form.eventBlock, ...p } });
  const toggle = (key: EventBlockKey, p: Partial<ContractForm['eventBlock']['fields'][EventBlockKey]>) => block({ fields: { ...form.eventBlock.fields, [key]: { ...form.eventBlock.fields[key], ...p } } });
  const field = (i: number, p: Partial<ContractExtraFieldDef>) => patch({ fields: form.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const moveField = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= form.fields.length) return; const next = [...form.fields]; [next[i], next[j]] = [next[j], next[i]]; patch({ fields: next }); };

  // Campos da ficha que podem preencher um campo do contrato: os nativos e os personalizados de cada funil
  const sheetOptions = [
    ...LEAD_FIELD_CATALOG.map(f => ({ id: `native:${f.key}`, label: f.label })),
    ...funnels.flatMap(fn => (fn.customFields || []).filter(c => c.section !== 'origin').map(c => ({ id: `${fn.id}:${c.id}`, label: `${c.label} · ${fn.name}` }))),
  ];

  const save = async () => {
    if (form.fields.some(f => !f.label.trim())) { toast.error('Dê um nome a todos os campos adicionais.'); return; }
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
    onClose();
  };

  const check = (label: string, checked: boolean, onChange: () => void) => (
    <span style={small}><Switch size="sm" checked={checked} onChange={onChange} /> {label}</span>
  );

  // todo item tem o mesmo controle de obrigatório, sempre na mesma coluna
  const requiredSlot = (checked: boolean, onChange: () => void) => <span style={{ ...small, width: 112 }}><Switch size="sm" checked={checked} onChange={onChange} /> Obrigatório</span>;
  const line = (name: string, on: boolean, onToggle: () => void, value: string, onName: (v: string) => void, required: { checked: boolean; onChange: () => void } | null) => (
    <div style={row}>
      <Switch size="sm" checked={on} onChange={onToggle} />
      <span style={{ ...small, width: 130 }}>{name}</span>
      <input style={{ ...input, flex: '1 1 160px' }} value={value} disabled={!on} maxLength={40} onChange={e => onName(e.target.value)} />
      {required && on ? requiredSlot(required.checked, required.onChange) : <span style={{ ...small, width: 112 }}>{on ? 'Só na proposta' : ''}</span>}
    </div>
  );
  // as opções de tipo ficam logo abaixo do próprio campo "Tipo"
  const typeList = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginLeft: 20, paddingLeft: 14, borderLeft: '2px solid var(--adm-border)' }}>
      <p style={hint}>Opções do tipo e como chamar a pessoa homenageada ou responsável em cada uma.</p>
      {form.eventTypes.map((t, i) => {
        const set = (p: Partial<typeof t>) => patch({ eventTypes: form.eventTypes.map((x, j) => (j === i ? { ...x, ...p } : x)) });
        return (
          <div key={t.value} style={row}>
            <input style={{ ...input, flex: '1 1 120px' }} value={t.label} placeholder="Nome do tipo" maxLength={40} onChange={e => set({ label: e.target.value })} />
            <input style={{ ...input, flex: '2 1 180px' }} value={t.person} placeholder="Ex.: Nome do(a) responsável" maxLength={60} onChange={e => set({ person: e.target.value })} />
            <button type="button" aria-label={`Remover ${t.label}`} style={{ ...icon, opacity: form.eventTypes.length > 1 ? 1 : 0.3 }} disabled={form.eventTypes.length < 2} onClick={() => patch({ eventTypes: form.eventTypes.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
          </div>
        );
      })}
      <button type="button" style={addBtn} onClick={() => patch({ eventTypes: [...form.eventTypes, { value: `${slug('tipo')}_${Date.now().toString(36)}`, label: '', person: 'Nome do(a) responsável', personPlaceholder: '', people: { heading: 'Responsável', slots: [{ role: 'aniversariante', label: 'Responsável', placeholder: 'Nome' }] } }] })}><Plus size={14} /> Adicionar tipo</button>
    </div>
  );

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Configurar contrato" style={{ width: '100%', maxWidth: 760, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1 }}>
            <div style={{ ...title, fontSize: '1rem' }}>Contrato</div>
            <p style={hint}>Nome, telefone, documento, e-mail, endereço, valor, pagamento, data do fechamento, equipe e anexos estão sempre no contrato. Aqui você define o resto. Contratos já aprovados não mudam.</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} style={icon}><X size={16} /></button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={card}>
            <div style={row}>
              <span style={{ ...title, flex: 1 }}>Bloco do evento ou da execução</span>
              <Switch size="sm" checked={form.eventBlock.on} onChange={() => block({ on: !form.eventBlock.on })} />
            </div>
            {form.eventBlock.on && (
              <>
                <div style={row}><span style={small}>Nome do bloco</span><input style={input} value={form.eventBlock.label} maxLength={40} onChange={e => block({ label: e.target.value })} /></div>
                {EVENT_KEYS.map(key => {
                  const f = form.eventBlock.fields[key];
                  return (
                    <React.Fragment key={key}>
                      {line(EVENT_KEY_HINT[key], f.on, () => toggle(key, { on: !f.on }), f.label, v => toggle(key, { label: v }),
                        key === 'eventShift' ? null : { checked: f.required, onChange: () => toggle(key, { required: !f.required }) })}
                      {key === 'eventType' && f.on && typeList}
                    </React.Fragment>
                  );
                })}
              </>
            )}
            {line('O que foi vendido', form.packageField.on, () => patch({ packageField: { ...form.packageField, on: !form.packageField.on } }), form.packageField.label, v => patch({ packageField: { ...form.packageField, label: v } }),
              { checked: form.packageField.required, onChange: () => patch({ packageField: { ...form.packageField, required: !form.packageField.required } }) })}
          </div>

          <div style={card}>
            <span style={title}>Anexos</span>
            {([['signedContract', 'Contrato assinado'], ['signalReceipt', 'Comprovante do sinal']] as const).map(([k, name]) => (
              <div key={k} style={row}>
                <span style={{ ...small, flex: 1 }}>{name}</span>
                {requiredSlot(form.required[k], () => patch({ required: { ...form.required, [k]: !form.required[k] } }))}
              </div>
            ))}
          </div>

          <div style={card}>
            <span style={title}>Campos adicionais</span>
            <p style={hint}>Ex.: modelo do carro, prazo de entrega. Se ligar a um campo da ficha, o contrato já vem preenchido e pode ser ajustado.</p>
            {form.fields.map((f, i) => (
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
                {f.type === 'select' && <input style={input} value={(f.options || []).join(', ')} placeholder="Opções separadas por vírgula" onChange={e => field(i, { options: e.target.value.split(',').map(o => o.replace(/^\s+/, '')) })} />}
                <div style={row}>
                  <span style={small}>Vem da ficha</span>
                  <MultiSelect label="Campos da ficha" allLabel="Nenhum (preenche na mão)" value={f.sources || []} options={sheetOptions} onChange={v => field(i, { sources: v.length ? v : undefined })} />
                  {f.type === 'date' && check('Mostrar na agenda', Boolean(f.agenda?.show), () => field(i, { agenda: { show: !f.agenda?.show, color: f.agenda?.color } }))}
                  {f.type === 'date' && f.agenda?.show && <input type="color" aria-label="Cor na agenda" value={f.agenda.color || '#EA580C'} onChange={e => field(i, { agenda: { show: true, color: e.target.value } })} style={{ width: 30, height: 26, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }} />}
                </div>
              </div>
            ))}
            <button type="button" style={addBtn} onClick={() => patch({ fields: [...form.fields, { id: `ct_${Date.now().toString(36)}`, label: '', type: 'text' }] })}><Plus size={14} /> Adicionar campo</button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" onClick={onClose} style={{ ...input, cursor: 'pointer', fontWeight: 700 }}>Cancelar</button>
          <button type="button" disabled={saving} onClick={() => void save()} style={{ border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.82rem', padding: '8px 18px', cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
