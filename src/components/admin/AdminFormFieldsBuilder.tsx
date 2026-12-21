import React, { useMemo, useState } from 'react';
import { ChevronUp, ChevronDown, GripVertical, Plus, X, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Checkbox, Select } from '../ui';
import type { FormField, FormFieldType } from '../../types/sources';
import type { FunnelCustomField, FunnelFieldType } from '../../types/admin';
import { FORM_REQUIRED_IDS, type FormCatalogItem, type FormFieldGroup } from '../../utils/formSource';

/**
 * Construtor dos campos do formulário de origem: escolhe qualquer campo da ficha do lead (ou do funil),
 * define a ordem (arrastar ou setas), o texto, se é obrigatório e, nos campos de texto, uma lista de opções.
 * Também cria um campo novo na ficha do funil e já o coloca no formulário.
 */

interface Props {
  fields: FormField[];
  onChange: (fields: FormField[]) => void;
  catalog: FormCatalogItem[];
  canCreateFunnelField: boolean;
  onCreateFunnelField: (field: FunnelCustomField) => Promise<void> | void;
  /** Modo conversa em etapas: cada campo escolhe a etapa (1 = chat que cria o lead, 2 = perguntas uma a uma). */
  conversation?: boolean;
}

const GROUPS: FormFieldGroup[] = ['Contato', 'Festa', 'Comercial', 'Campos do funil'];
const TYPE_LABEL: Record<FormFieldType, string> = {
  text: 'Texto', phone: 'Telefone', email: 'E-mail', date: 'Data', number: 'Número', select: 'Lista de opções', multi_select: 'Várias opções', textarea: 'Texto longo',
};
const NEW_FIELD_TYPES: { value: FunnelFieldType; label: string }[] = [
  { value: 'select', label: 'Lista de opções (escolhe uma)' },
  { value: 'multi_select', label: 'Várias opções (escolhe mais de uma)' },
  { value: 'text', label: 'Texto livre' },
  { value: 'number', label: 'Número' },
  { value: 'date', label: 'Data' },
];
const parseOptions = (txt: string) => Array.from(new Set(txt.split('\n').map(s => s.trim()).filter(Boolean))).slice(0, 40);

const iconBtn: React.CSSProperties = {
  width: 28, height: 28, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0, flexShrink: 0,
};

export const AdminFormFieldsBuilder: React.FC<Props> = ({ fields, onChange, catalog, canCreateFunnelField, onCreateFunnelField, conversation }) => {
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [openSettings, setOpenSettings] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<FunnelFieldType>('select');
  const [newOptions, setNewOptions] = useState('');
  const [createErr, setCreateErr] = useState('');

  const byId = useMemo(() => new Map(catalog.map(c => [c.id, c])), [catalog]);
  const available = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter(c => !fields.some(f => f.id === c.id) && (!q || c.label.toLowerCase().includes(q)));
  }, [catalog, fields, search]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= fields.length || from === to) return;
    const next = [...fields];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };
  const patch = (id: string, p: Partial<FormField>) => onChange(fields.map(f => (f.id === id ? { ...f, ...p } : f)));
  const remove = (id: string) => onChange(fields.filter(f => f.id !== id));
  const add = (item: FormCatalogItem) => {
    const { group: _g, allowOptions: _a, numeric: _n, ...f } = item;
    onChange([...fields, { ...f, required: false }]);
  };

  const createField = async () => {
    setCreateErr('');
    const label = newLabel.trim();
    if (!label) { setCreateErr('Dê um nome ao campo.'); return; }
    const options = parseOptions(newOptions);
    if ((newType === 'select' || newType === 'multi_select') && options.length < 2) { setCreateErr('Coloque pelo menos 2 opções, uma por linha.'); return; }
    const created: FunnelCustomField = { id: `field_${Date.now()}`, label, type: newType, section: 'commercial', ...(options.length && (newType === 'select' || newType === 'multi_select') ? { options } : {}) };
    try {
      await onCreateFunnelField(created);
    } catch {
      setCreateErr('Não foi possível criar o campo no funil.');
      return;
    }
    onChange([...fields, {
      id: `cf_${created.id}`, label, required: false, options: created.options,
      type: newType === 'multi_select' ? 'multi_select' : newType === 'select' ? 'select' : newType === 'date' ? 'date' : newType === 'number' ? 'number' : 'text',
    }]);
    setNewLabel(''); setNewOptions(''); setCreating(false); setAdding(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--adm-border)', borderRadius: 12, overflow: 'hidden' }}>
        {fields.map((field, idx) => {
          const meta = byId.get(field.id);
          const locked = FORM_REQUIRED_IDS.includes(field.id);
          const missing = !meta;
          const settingsOpen = openSettings === field.id;
          const canOptions = Boolean(meta?.allowOptions);
          const answerMode = field.type === 'select' ? 'select' : field.type === 'multi_select' ? 'multi_select' : 'free';
          return (
            <div
              key={field.id}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => { if (dragIdx !== null) move(dragIdx, idx); setDragIdx(null); }}
              onDragEnd={() => setDragIdx(null)}
              style={{
                borderTop: idx === 0 ? 'none' : '1px solid var(--adm-border)',
                background: dragIdx === idx ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)',
                opacity: missing ? 0.6 : 1,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', flexWrap: 'wrap' }}>
                <span title="Arraste para mudar a ordem" style={{ color: 'var(--adm-text-muted)', cursor: 'grab', display: 'inline-flex' }}><GripVertical size={16} /></span>
                <span style={{ width: 20, textAlign: 'center', fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>{idx + 1}</span>
                <input
                  type="text"
                  value={field.label}
                  onChange={(e) => patch(field.id, { label: e.target.value })}
                  className="adm-input"
                  title="Pergunta que aparece para o visitante"
                  style={{ flex: 1, minWidth: 180, height: 36, borderRadius: 8, fontSize: '0.82rem', padding: '0 10px', boxSizing: 'border-box' }}
                />
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', padding: '3px 8px', borderRadius: 6, background: 'var(--adm-bg-input)', whiteSpace: 'nowrap' }}>
                  {missing ? 'Não existe neste funil' : `${meta!.group} · ${TYPE_LABEL[field.type] || 'Texto'}`}
                </span>
                <Checkbox
                  size={14}
                  checked={locked || field.required}
                  disabled={locked}
                  onChange={(e) => patch(field.id, { required: e.target.checked })}
                  label={<span style={{ fontSize: '0.74rem', color: 'var(--adm-text-body)' }}>Obrigatório</span>}
                />
                {conversation && (
                  <div style={{ width: 132 }} title="Etapa 1: conversa que já cria o lead. Etapa 2: perguntas uma por vez; o lead é liberado ao terminar.">
                    <Select value={String(field.step === 2 ? 2 : 1)} onChange={(e) => patch(field.id, { step: e.target.value === '2' ? 2 : 1 })} aria-label="Etapa">
                      <option value="1">Etapa 1 (chat)</option>
                      <option value="2">Etapa 2 (perguntas)</option>
                    </Select>
                  </div>
                )}
                {canOptions && (
                  <button type="button" style={{ ...iconBtn, color: settingsOpen ? 'var(--adm-accent)' : iconBtn.color }} title="Respostas: texto livre ou lista de opções" onClick={() => setOpenSettings(settingsOpen ? null : field.id)}>
                    <SlidersHorizontal size={14} />
                  </button>
                )}
                <button type="button" style={iconBtn} title="Subir" disabled={idx === 0} onClick={() => move(idx, idx - 1)}><ChevronUp size={14} /></button>
                <button type="button" style={iconBtn} title="Descer" disabled={idx === fields.length - 1} onClick={() => move(idx, idx + 1)}><ChevronDown size={14} /></button>
                <button
                  type="button"
                  style={{ ...iconBtn, opacity: locked ? 0.35 : 1, cursor: locked ? 'not-allowed' : 'pointer' }}
                  title={locked ? 'Nome e WhatsApp são obrigatórios para criar o lead' : 'Tirar do formulário'}
                  disabled={locked}
                  onClick={() => remove(field.id)}
                >
                  <X size={14} />
                </button>
              </div>

              {settingsOpen && canOptions && (
                <div style={{ padding: '0 12px 12px 56px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', alignSelf: 'center' }}>No formulário:</span>
                    {([['free', meta!.numeric ? 'Digitar o valor' : 'Texto livre'], ['select', 'Lista de opções'], ['multi_select', 'Várias opções']] as const)
                      .filter(([mode]) => !(meta!.numeric && mode === 'multi_select')).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => patch(field.id, mode === 'free'
                          ? { type: meta!.type === 'select' || meta!.type === 'multi_select' ? 'text' : meta!.type, options: undefined }
                          : { type: mode, options: field.options?.length ? field.options : meta!.options })}
                        style={{
                          padding: '6px 12px', borderRadius: 8, fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                          border: `1px solid ${answerMode === mode ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                          background: answerMode === mode ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
                          color: answerMode === mode ? 'var(--adm-accent)' : 'var(--adm-text-body)',
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {answerMode !== 'free' && (
                    <>
                      <textarea
                        value={(field.options || []).join('\n')}
                        onChange={(e) => patch(field.id, { options: e.target.value.split('\n').slice(0, 40) })}
                        onBlur={(e) => patch(field.id, { options: parseOptions(e.target.value) })}
                        rows={4}
                        placeholder={'Uma opção por linha. Ex.:\nAté R$ 10.000\nDe R$ 10.000 a R$ 25.000\nAcima de R$ 25.000'}
                        className="adm-input"
                        style={{ width: '100%', boxSizing: 'border-box', borderRadius: 8, fontSize: '0.8rem', padding: '8px 10px', resize: 'vertical' }}
                      />
                      <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
                        Uma opção por linha. Só o formulário muda: na ficha o campo continua livre para a equipe digitar.
                        {meta!.numeric ? ' Na ficha fica o primeiro valor da opção (ex.: "De R$ 10.000 a R$ 25.000" grava 10.000); a opção inteira vai para as observações do lead.' : ''}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!adding ? (
        <button
          type="button"
          onClick={() => setAdding(true)}
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: '1px dashed var(--adm-accent)', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
        >
          <Plus size={15} /> Adicionar campo
        </button>
      ) : (
        <div style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, background: 'var(--adm-bg-elevated)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '0 10px', height: 36 }}>
              <Search size={14} color="var(--adm-text-muted)" />
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar campo da ficha"
                style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--adm-text-title)', fontSize: '0.8rem' }}
              />
            </div>
            <button type="button" style={iconBtn} title="Fechar" onClick={() => { setAdding(false); setCreating(false); setSearch(''); }}><X size={14} /></button>
          </div>

          {GROUPS.map(group => {
            const items = available.filter(c => c.group === group);
            if (!items.length) return null;
            return (
              <div key={group}>
                <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>{group}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {items.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => add(item)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}
                    >
                      <Plus size={12} color="var(--adm-accent)" /> {item.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {available.length === 0 && (
            <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{search ? 'Nenhum campo com esse nome.' : 'Todos os campos da ficha já estão no formulário.'}</div>
          )}

          <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12 }}>
            {!creating ? (
              <button
                type="button"
                disabled={!canCreateFunnelField}
                onClick={() => setCreating(true)}
                title={canCreateFunnelField ? '' : 'Escolha o funil de destino primeiro'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: canCreateFunnelField ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', fontSize: '0.76rem', fontWeight: 700, cursor: canCreateFunnelField ? 'pointer' : 'not-allowed' }}
              >
                <Sparkles size={13} color="var(--adm-accent)" /> Criar campo novo na ficha do funil
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Campo novo (aparece também na ficha dos leads deste funil)</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                  <input
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Ex.: Valor previsto de investimento"
                    className="adm-input"
                    style={{ height: 36, borderRadius: 8, fontSize: '0.8rem', padding: '0 10px', boxSizing: 'border-box' }}
                  />
                  <Select value={newType} onChange={(e) => setNewType(e.target.value as FunnelFieldType)}>
                    {NEW_FIELD_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                </div>
                {(newType === 'select' || newType === 'multi_select') && (
                  <textarea
                    value={newOptions}
                    onChange={(e) => setNewOptions(e.target.value)}
                    rows={4}
                    placeholder={'Uma opção por linha. Ex.:\nAté R$ 10.000\nDe R$ 10.000 a R$ 25.000\nDe R$ 25.000 a R$ 45.000\nAcima de R$ 45.000'}
                    className="adm-input"
                    style={{ width: '100%', boxSizing: 'border-box', borderRadius: 8, fontSize: '0.8rem', padding: '8px 10px', resize: 'vertical' }}
                  />
                )}
                {createErr && <span style={{ fontSize: '0.74rem', color: '#EF4444' }}>{createErr}</span>}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="adm-btn-primary" onClick={createField} style={{ padding: '7px 14px', borderRadius: 8, fontSize: '0.76rem', fontWeight: 800 }}>Criar e adicionar</button>
                  <button type="button" className="adm-btn-secondary" onClick={() => { setCreating(false); setCreateErr(''); }} style={{ padding: '7px 14px', borderRadius: 8, fontSize: '0.76rem', fontWeight: 700 }}>Cancelar</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
