import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, GripVertical, Link2, List, Lock, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select, MultiSelect } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { funnelFieldService } from '../../services/funnelFieldService';
import {
  DEFAULT_EVENT_TYPES, DEFAULT_OPTION_LABELS, LEAD_FIELD_BY_KEY, NATIVE_KIND_LABEL, canChangeKind, deriveNativeValue, fieldTypeOf, isLockedField, isHideOnlyField, nativeKind, resolveSheetLayout,
  type SheetFieldType, type SheetLayout, type SheetLayoutField, type SheetLayoutSection,
} from '../../utils/leadFieldCatalog';
import type { CommercialFunnel, FunnelCustomField, FunnelFieldType } from '../../types/admin';
import { CLIENT_CONTRACT_FIELDS, clientContractFields, contractFieldByKey } from '../../utils/clientFieldCatalog';

const PARTNER_FUNNEL = 'Colaboradores e Fornecedores';

const CUSTOM_TYPES: Array<{ id: FunnelFieldType; label: string }> = [
  { id: 'text', label: 'Texto' },
  { id: 'long_text', label: 'Texto longo' },
  { id: 'number', label: 'Número' },
  { id: 'money', label: 'Dinheiro (R$)' },
  { id: 'link', label: 'Link' },
  { id: 'date', label: 'Data' },
  { id: 'todo', label: 'Sim ou não' },
  { id: 'select', label: 'Lista de seleção' },
  { id: 'multi_select', label: 'Múltipla escolha' },
  { id: 'person', label: 'Responsável (equipe)' },
];

/** Edição das opções que abrem em um campo de lista. */
const OptionsEditor: React.FC<{ options: string[]; onChange: (options: string[]) => void; inputStyle: React.CSSProperties; iconStyle: React.CSSProperties }> = ({ options, onChange, inputStyle, iconStyle }) => {
  const [text, setText] = useState('');
  const add = () => {
    const value = text.trim();
    if (value && !options.includes(value)) onChange([...options, value]);
    setText('');
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '2px 0 8px 22px', padding: 10, borderRadius: 10, background: 'var(--adm-bg-input)' }}>
      {options.length === 0 && <div style={{ fontSize: '0.74rem', color: '#D97706' }}>Sem opções a lista abre vazia. Adicione pelo menos uma.</div>}
      {options.map((opt, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input aria-label="Opção" value={opt} maxLength={60} style={{ ...inputStyle, flex: 1 }} onChange={e => onChange(options.map((o, k) => (k === i ? e.target.value : o)))} />
          <button type="button" title="Excluir opção" style={iconStyle} onClick={() => onChange(options.filter((_, k) => k !== i))}><Trash2 size={14} /></button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <input placeholder="Nova opção e Enter" value={text} maxLength={60} style={{ ...inputStyle, flex: 1 }}
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" title="Adicionar opção" style={iconStyle} onClick={add}><Plus size={16} /></button>
      </div>
    </div>
  );
};

/**
 * Editor da ficha comercial de um funil: seções (temas), ordem, campos visíveis e campos extras.
 * Usado dentro do card do lead e nas configurações do funil. Só Master e Gerência chegam aqui.
 */
export const SheetLayoutEditor: React.FC<{ funnelId: string; onClose: () => void }> = ({ funnelId, onClose }) => {
  const { funnels, updateFunnel } = useAdminState();
  const funnel = funnels.find(f => f.id === funnelId);
  // Funil de pós-venda: a ficha é a do CLIENTE (só campos extras; manuais ou vinculados ao contrato). Os campos nativos do lead não existem aqui.
  const clientMode = Boolean(funnel?.isPostSale);
  const [layout, setLayout] = useState<SheetLayout>(() => {
    const resolved = resolveSheetLayout(funnel as any);
    if (!funnel?.isPostSale) return resolved;
    const cfs = resolved.sections.flatMap(sec => sec.fields).filter(f => f.key.startsWith('cf_'));
    const origin = new Set((funnel.customFields || []).filter(c => c.section === 'origin').map(c => `cf_${c.id}`));
    return { sections: [{ id: 'campos', title: funnel.parentFunnelId ? 'Acompanhamento deste subfunil' : 'Dados do contrato', fields: cfs.filter(f => !origin.has(f.key)) }] };
  });
  const [newSource, setNewSource] = useState<'manual' | 'contract'>('manual');
  const [newContractKey, setNewContractKey] = useState(CLIENT_CONTRACT_FIELDS[0].key);
  const [customFields, setCustomFields] = useState<FunnelCustomField[]>(() => funnel?.customFields || []);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [newField, setNewField] = useState<{ label: string; type: FunnelFieldType }>({ label: '', type: 'text' });
  const [newOrigin, setNewOrigin] = useState('');
  const [copyTo, setCopyTo] = useState<string[]>([]);
  const [openOptions, setOpenOptions] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // campos que já existiam ao abrir: o que sumir da lista até o Salvar é apagado de vez (definição e valores nos leads do funil)
  const initialIds = useRef(new Set((funnel?.customFields || []).map(c => c.id)));
  const initialRemoved = useRef(new Set(resolveSheetLayout(funnel as any).sections.flatMap(sec => sec.fields).filter(f => f.removed).map(f => f.key)));
  const [confirmRemove, setConfirmRemove] = useState<{ id: string; label: string; count: number | null; native?: boolean } | null>(null);

  const others = useMemo(
    () => funnels.filter(f => f.id !== funnelId && !f.isPostSale && f.name !== PARTNER_FUNNEL && f.masterId === funnel?.masterId),
    [funnels, funnelId, funnel?.masterId],
  );

  if (!funnel) return null;

  const patchSections = (fn: (s: SheetLayoutSection[]) => SheetLayoutSection[]) => setLayout(l => ({ sections: fn(l.sections) }));

  /** Move um campo para a seção `toId`, antes de `beforeKey` (ou no fim). */
  const moveField = (key: string, toId: string, beforeKey?: string) => patchSections(sections => {
    let moved = sections.flatMap(s => s.fields).find(f => f.key === key);
    if (!moved || key === beforeKey) return sections;
    return sections.map(s => ({ ...s, fields: s.fields.filter(f => f.key !== key) })).map(s => {
      if (s.id !== toId) return s;
      const fields = [...s.fields];
      const at = beforeKey ? fields.findIndex(f => f.key === beforeKey) : -1;
      fields.splice(at < 0 ? fields.length : at, 0, moved!);
      return { ...s, fields };
    });
  });

  /** Sobe/desce; na ponta da seção, passa para a seção vizinha. */
  const shift = (secId: string, key: string, delta: number) => patchSections(sections => {
    const si = sections.findIndex(s => s.id === secId);
    const i = sections[si]?.fields.findIndex(f => f.key === key) ?? -1;
    if (i < 0) return sections;
    const next = sections.map(s => ({ ...s, fields: [...s.fields] }));
    const j = i + delta;
    if (j >= 0 && j < next[si].fields.length) {
      [next[si].fields[i], next[si].fields[j]] = [next[si].fields[j], next[si].fields[i]];
    } else {
      const other = next[si + delta];
      if (!other) return sections;
      const [moved] = next[si].fields.splice(i, 1);
      if (delta < 0) other.fields.push(moved); else other.fields.unshift(moved);
    }
    return next;
  });

  const shiftSection = (i: number, delta: number) => patchSections(sections => {
    const j = i + delta;
    if (j < 0 || j >= sections.length) return sections;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const removeSection = (id: string) => patchSections(sections => {
    if (sections.length < 2) return sections;
    const i = sections.findIndex(s => s.id === id);
    const target = i === 0 ? 1 : i - 1;
    const orphan = sections[i].fields;
    return sections.map((s, k) => (k === target ? { ...s, fields: [...s.fields, ...orphan] } : s)).filter(s => s.id !== id);
  });


  const patchField = (key: string, patch: Partial<SheetLayoutField>) => patchSections(sections => sections.map(s => ({ ...s, fields: s.fields.map(f => (f.key === key ? { ...f, ...patch } : f)) })));
  const patchCustom = (id: string, patch: Partial<FunnelCustomField>) => setCustomFields(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));
  const askRemove = async (id: string) => {
    const label = customFields.find(c => c.id === id)?.label || 'campo';
    setConfirmRemove({ id, label, count: null });
    if (!initialIds.current.has(id)) { setConfirmRemove({ id, label, count: 0 }); return; }
    try { const count = await funnelFieldService.countValues(funnelId, id); setConfirmRemove(cur => (cur?.id === id ? { id, label, count } : cur)); }
    catch { setConfirmRemove(cur => (cur?.id === id ? { id, label, count: -1 } : cur)); }
  };

  // campo padrão: tira da ficha deste funil e (ao salvar) limpa o valor nos leads do funil. Especialista só sai da ficha.
  const askRemoveNative = async (key: string, label: string) => {
    setConfirmRemove({ id: key, label, count: null, native: true });
    if (key === 'closerId') { setConfirmRemove({ id: key, label, count: 0, native: true }); return; }
    try { const count = await funnelFieldService.countNativeValues(funnelId, key); setConfirmRemove(cur => (cur?.id === key ? { id: key, label, count, native: true } : cur)); }
    catch { setConfirmRemove(cur => (cur?.id === key ? { id: key, label, count: -1, native: true } : cur)); }
  };
  const removeNative = (key: string) => patchSections(sections => sections.map(sec => ({ ...sec, fields: sec.fields.map(f => (f.key === key ? { ...f, hidden: true, removed: true } : f)) })));
  const restoreNative = (key: string) => patchSections(sections => sections.map(sec => ({ ...sec, fields: sec.fields.map(f => (f.key === key ? { ...f, hidden: false, removed: false } : f)) })));

  const removeCustom = (id: string) => {
    setCustomFields(prev => prev.filter(c => c.id !== id));
    patchSections(sections => sections.map(s => ({ ...s, fields: s.fields.filter(f => f.key !== `cf_${id}`) })));
  };

  const addCustom = () => {
    const label = newField.label.trim();
    if (!label) return;
    const id = `f${Date.now().toString(36)}`;
    const linked = clientMode && newSource === 'contract';
    setCustomFields(prev => [...prev, { id, label, type: linked ? 'text' : newField.type, section: 'commercial', ...(clientMode ? { source: linked ? 'contract' as const : 'manual' as const, ...(linked ? { contractKey: newContractKey } : {}) } : {}) }]);
    patchSections(sections => sections.map((s, i) => (i === sections.length - 1 ? { ...s, fields: [...s.fields, { key: `cf_${id}` }] } : s)));
    if (newField.type === 'select' || newField.type === 'multi_select') setOpenOptions(`cf_${id}`);
    setNewField({ label: '', type: newField.type });
  };

  const originFields = customFields.filter(c => c.section === 'origin');
  const addOrigin = () => {
    const label = newOrigin.trim();
    if (!label) return;
    setCustomFields(prev => [...prev, { id: `f${Date.now().toString(36)}`, label, type: 'text', section: 'origin' }]);
    setNewOrigin('');
  };

  const patchFor = (target: CommercialFunnel) => {
    // cada funil tem os seus campos: na cópia os campos extras ganham id novo (sem valores), então apagar de um funil nunca mexe no outro
    const used = new Set(layout.sections.flatMap(s => s.fields).map(f => f.key));
    const extra = customFields.filter(c => c.section === 'origin' || used.has(`cf_${c.id}`));
    const stamp = Date.now().toString(36);
    const newId = new Map(extra.map((c, i) => [c.id, `f${stamp}${i.toString(36)}${Math.random().toString(36).slice(2, 5)}`]));
    const copiedFields = extra.map(c => ({ ...c, id: newId.get(c.id) as string }));
    const copiedLayout: SheetLayout = { sections: layout.sections.map(sec => ({ ...sec, fields: sec.fields.map(f => {
      const old = f.key.startsWith('cf_') ? f.key.slice(3) : '';
      return old && newId.has(old) ? { ...f, key: `cf_${newId.get(old)}` } : f;
    }) })) };
    return {
      duplicateRuleConfig: { ...(target.duplicateRuleConfig as any), _sheetLayout: copiedLayout },
      sheetLayout: copiedLayout,
      ...(copiedFields.length ? { customFields: [...(target.customFields || []), ...copiedFields] } : {}),
    } as Partial<CommercialFunnel>;
  };

  const save = async () => {
    setBusy(true);
    const clean = (list?: string[]) => (list ? [...new Set(list.map(o => o.trim()).filter(Boolean))] : undefined);
    layout.sections.forEach(s => s.fields.forEach(f => {
      if (f.options) f.options = clean(f.options);
      if (f.label !== undefined) f.label = f.label.trim() && f.label.trim() !== LEAD_FIELD_BY_KEY[f.key]?.label ? f.label.trim() : undefined;
    }));
    customFields.forEach(c => { if (c.options) c.options = clean(c.options); });
    try {
      // apagar de verdade: primeiro os valores guardados nos leads deste funil, depois a definição
      const removed = [...initialIds.current].filter(id => !customFields.some(c => c.id === id));
      if (removed.length) await funnelFieldService.purgeValues(funnel.id, removed);
      const nativeRemoved = layout.sections.flatMap(sec => sec.fields).filter(f => f.removed && !initialRemoved.current.has(f.key) && f.key !== 'closerId').map(f => f.key);
      if (nativeRemoved.length) await funnelFieldService.purgeNativeValues(funnel.id, nativeRemoved);
      await updateFunnel(funnel.id, {
        duplicateRuleConfig: { ...(funnel.duplicateRuleConfig as any), _sheetLayout: layout },
        sheetLayout: layout,
        customFields,
      } as Partial<CommercialFunnel>);
      for (const id of copyTo) {
        const target = others.find(f => f.id === id);
        if (target) await updateFunnel(id, patchFor(target));
      }
      toast.success(copyTo.length ? `Ficha salva e copiada para ${copyTo.length} funil(is).` : 'Ficha salva.');
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível salvar a ficha.');
    } finally {
      setBusy(false);
    }
  };

  const iconBtn: React.CSSProperties = { background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)', padding: 3, display: 'inline-flex' };
  const input: React.CSSProperties = { background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: 'var(--adm-text-title)', padding: '6px 10px', fontSize: '0.82rem', minWidth: 0 };
  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-body)', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' };

  return createPortal(
    <div onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} style={{ position: 'fixed', inset: 0, zIndex: 100400, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" style={{ width: '100%', maxWidth: 700, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 16, boxShadow: '0 24px 60px rgba(0,0,0,0.3)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-text-title)' }}>{clientMode ? 'Editar ficha do cliente' : 'Editar ficha do lead'}</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{clientMode
              ? `Funil ${funnel.name}. ${funnel.parentFunnelId ? 'Estes campos se somam aos do funil principal e aparecem só neste subfunil.' : 'Estes campos aparecem em todos os subfunis do contrato.'} Campo vinculado puxa o dado do contrato; manual é preenchido pela equipe.`
              : `Funil ${funnel.name}. Vale para todos os leads deste funil. Os dados já preenchidos não se perdem.`}</div>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} style={iconBtn}><X size={18} /></button>
        </div>

        <div style={{ overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {layout.sections.map((sec, si) => (
            <div key={sec.id} style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: 10 }}
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); if (dragKey) moveField(dragKey, sec.id); setDragKey(null); }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <input aria-label="Nome da seção" value={sec.title} maxLength={40} style={{ ...input, flex: 1, fontWeight: 800 }}
                  onChange={e => patchSections(sections => sections.map(s => (s.id === sec.id ? { ...s, title: e.target.value } : s)))} />
                <button type="button" title="Subir seção" style={iconBtn} disabled={si === 0} onClick={() => shiftSection(si, -1)}><ArrowUp size={15} /></button>
                <button type="button" title="Descer seção" style={iconBtn} disabled={si === layout.sections.length - 1} onClick={() => shiftSection(si, 1)}><ArrowDown size={15} /></button>
                <button type="button" title="Excluir seção (os campos vão para a seção vizinha)" style={iconBtn} disabled={layout.sections.length < 2} onClick={() => removeSection(sec.id)}><Trash2 size={15} /></button>
              </div>
              {sec.fields.filter(f => !f.removed).length === 0 && <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', padding: '6px 4px' }}>Arraste um campo para cá.</div>}
              {sec.fields.map((f, fi) => {
                if (f.removed) return null;
                if (clientMode && !f.key.startsWith('cf_')) return null;
                const custom = f.key.startsWith('cf_') ? customFields.find(c => `cf_${c.id}` === f.key) : undefined;
                const kind = custom ? null : nativeKind(f.key);
                const type = custom ? 'default' : fieldTypeOf(f);
                const fixedOptions = custom ? undefined : DEFAULT_OPTION_LABELS[f.key];
                const isList = custom ? custom.type === 'select' || custom.type === 'multi_select' : Boolean(fixedOptions) || (canChangeKind(f.key) && type === 'select');
                const options = custom ? custom.options || [] : f.options || (f.key === 'eventType' ? DEFAULT_EVENT_TYPES : []);
                const setOptions = (next: string[]) => (custom ? patchCustom(custom.id, { options: next }) : patchField(f.key, { options: next }));
                const locked = isLockedField(f.key);
                const atTop = fi === 0 && si === 0;
                const atBottom = fi === sec.fields.length - 1 && si === layout.sections.length - 1;
                return (
                  <div key={f.key} style={{ borderTop: fi ? '1px solid var(--adm-border)' : 'none' }}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => { e.preventDefault(); e.stopPropagation(); if (dragKey) moveField(dragKey, sec.id, f.key); setDragKey(null); }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 2px', opacity: f.hidden ? 0.5 : 1 }}>
                      <span draggable onDragStart={() => setDragKey(f.key)} title="Arraste para mover" style={{ display: 'inline-flex', cursor: 'grab', flexShrink: 0 }}>
                        <GripVertical size={14} style={{ color: 'var(--adm-text-muted)' }} />
                      </span>
                      <input aria-label="Nome do campo" maxLength={40} style={{ ...input, flex: 1, padding: '4px 8px' }}
                        value={custom ? custom.label : f.label ?? LEAD_FIELD_BY_KEY[f.key]?.label ?? f.key}
                        onChange={e => (custom ? patchCustom(custom.id, { label: e.target.value }) : patchField(f.key, { label: e.target.value }))} />
                      {isList && (
                        <button type="button" title="Editar as opções da lista" onClick={() => setOpenOptions(o => (o === f.key ? null : f.key))}
                          style={{ ...iconBtn, gap: 4, alignItems: 'center', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700 }}>
                          <List size={13} /> {fixedOptions ? fixedOptions.length : options.length}
                        </button>
                      )}
                      <div style={{ width: 150, flexShrink: 0 }}>
                        {custom?.source === 'contract' ? (
                          <Select value={custom.contractKey || ''} aria-label="Dado do contrato" onChange={e => patchCustom(custom.id, { contractKey: e.target.value })}>
                            {clientContractFields().map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
                          </Select>
                        ) : custom ? (
                          <Select value={custom.type} aria-label="Tipo do campo" onChange={e => {
                            const next = e.target.value as FunnelFieldType;
                            patchCustom(custom.id, { type: next });
                            setOpenOptions(next === 'select' || next === 'multi_select' ? f.key : null);
                          }}>
                            {CUSTOM_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                          </Select>
                        ) : canChangeKind(f.key) ? (
                          <Select value={type} aria-label="Tipo do campo" onChange={e => {
                            const next = e.target.value as SheetFieldType;
                            patchField(f.key, { type: next });
                            setOpenOptions(next === 'select' ? f.key : null);
                          }}>
                            {kind !== 'text' && kind !== 'list' && <option value="default">{NATIVE_KIND_LABEL[kind!]}</option>}
                            <option value="text">Texto</option>
                            <option value="select">Lista de seleção</option>
                          </Select>
                        ) : (
                          <span title="O sistema depende deste tipo" style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', paddingLeft: 4 }}>{NATIVE_KIND_LABEL[nativeKind(f.key)]}</span>
                        )}
                      </div>
                      <button type="button" title="Subir" style={iconBtn} disabled={atTop} onClick={() => shift(sec.id, f.key, -1)}><ArrowUp size={13} /></button>
                      <button type="button" title="Descer" style={iconBtn} disabled={atBottom} onClick={() => shift(sec.id, f.key, 1)}><ArrowDown size={13} /></button>
                      <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center' }}>
                        {custom && <button type="button" title="Excluir campo extra" style={iconBtn} onClick={() => void askRemove(custom.id)}><Trash2 size={14} /></button>}
                      </span>
                      <span style={{ width: 34, display: 'inline-flex', justifyContent: 'center' }}>
                        {locked
                          ? <span title={f.key === 'dealValue' ? 'O valor da venda não pode ser retirado' : f.key === 'temperature' ? 'A temperatura não pode ser retirada' : 'O primeiro responsável não pode ser retirado'} style={{ display: 'inline-flex', color: 'var(--adm-text-muted)' }}><Lock size={14} /></span>
                          : custom ? null
                          : isHideOnlyField(f.key)
                            ? <button type="button" title={f.hidden ? 'Mostrar na ficha' : 'Ocultar da ficha (este campo não pode ser apagado)'} aria-pressed={Boolean(f.hidden)} style={iconBtn} onClick={() => patchField(f.key, { hidden: !f.hidden })}>{f.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                          : <button type="button" title="Apagar este campo do funil" style={iconBtn} onClick={() => void askRemoveNative(f.key, f.label ?? LEAD_FIELD_BY_KEY[f.key]?.label ?? f.key)}><Trash2 size={14} /></button>}
                      </span>
                    </div>
                    <input aria-label="Para que serve este campo" maxLength={300} placeholder="Para que serve (a equipe e o avatar de IA leem isto)"
                      style={{ ...input, width: 'calc(100% - 22px)', margin: '0 0 6px 22px', padding: '4px 8px', fontSize: '0.74rem' }}
                      value={(custom ? custom.description : f.description) || ''}
                      onChange={e => (custom ? patchCustom(custom.id, { description: e.target.value }) : patchField(f.key, { description: e.target.value }))} />
                    {custom && custom.source !== 'contract' && ['text', 'number', 'money', 'link'].includes(custom.type) && (
                      <input aria-label="Texto de apoio do campo" maxLength={80} placeholder="Texto de apoio dentro do campo (ex.: Adicionar link aqui)"
                        style={{ ...input, width: 'calc(100% - 22px)', margin: '0 0 6px 22px', padding: '4px 8px', fontSize: '0.74rem' }}
                        value={custom.placeholder || ''} onChange={e => patchCustom(custom.id, { placeholder: e.target.value })} />
                    )}
                    {custom?.source === 'contract' && (
                      <div style={{ margin: '0 0 6px 22px', fontSize: '0.72rem', color: 'var(--adm-accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Link2 size={12} /> Vinculado ao contrato: {contractFieldByKey(custom.contractKey || '')?.label || 'dado do contrato'}. Somente leitura na ficha.
                      </div>
                    )}
                    {isList && openOptions === f.key && !fixedOptions && <OptionsEditor options={options} onChange={setOptions} inputStyle={input} iconStyle={iconBtn} />}
                    {!custom && type === 'select' && (kind === 'number' || kind === 'money') && options.some(o => deriveNativeValue(f.key, o) === undefined) && (
                      <div style={{ margin: '0 0 8px 22px', fontSize: '0.72rem', color: '#D97706' }}>Opção sem número não entra nas contas do sistema.</div>
                    )}
                    {fixedOptions && openOptions === f.key && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '2px 0 8px 22px', padding: 10, borderRadius: 10, background: 'var(--adm-bg-input)' }}>
                        {fixedOptions.map(o => (
                          <input key={o.id} aria-label={`Nome da opção ${o.label}`} maxLength={30} style={input} value={f.optionLabels?.[o.id] ?? o.label}
                            onChange={e => patchField(f.key, { optionLabels: { ...f.optionLabels, [o.id]: e.target.value } })} />
                        ))}
                        <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Só o nome muda, e só na ficha: o funil e os filtros continuam com o nome original.</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          <button type="button" style={{ ...btn, alignSelf: 'flex-start' }}
            onClick={() => patchSections(s => [...s, { id: `s${Date.now().toString(36)}`, title: 'Nova seção', fields: [] }])}>
            <Plus size={14} /> Nova seção
          </button>

          {layout.sections.flatMap(sec => sec.fields).some(f => f.removed) && (
            <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>Campos padrão apagados deste funil</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {layout.sections.flatMap(sec => sec.fields).filter(f => f.removed).map(f => (
                  <button key={f.key} type="button" style={btn} onClick={() => restoreNative(f.key)} title="Colocar de volta na ficha (sem os valores antigos)">
                    <Plus size={14} /> {f.label ?? LEAD_FIELD_BY_KEY[f.key]?.label ?? f.key}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>Criar campo extra</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input placeholder="Nome do campo" value={newField.label} maxLength={40} style={{ ...input, flex: 1 }} onChange={e => setNewField(n => ({ ...n, label: e.target.value }))} />
              {clientMode && (
                <div style={{ width: 150 }}>
                  <Select value={newSource} onChange={e => setNewSource(e.target.value as 'manual' | 'contract')} aria-label="Origem do dado">
                    <option value="manual">Manual</option>
                    <option value="contract">Do contrato</option>
                  </Select>
                </div>
              )}
              {clientMode && newSource === 'contract' ? (
                <div style={{ width: 190 }}>
                  <Select value={newContractKey} onChange={e => setNewContractKey(e.target.value)} aria-label="Dado do contrato">
                    {clientContractFields().map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
                  </Select>
                </div>
              ) : (
                <div style={{ width: 150 }}>
                  <Select value={newField.type} onChange={e => setNewField(n => ({ ...n, type: e.target.value as FunnelFieldType }))} aria-label="Tipo do campo">
                    {CUSTOM_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </Select>
                </div>
              )}
              <button type="button" style={btn} onClick={addCustom} disabled={!newField.label.trim()}><Plus size={14} /> Criar</button>
            </div>
          </div>

          {!clientMode && <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>Campos da aba Origem</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Tráfego pago e campanha (UTM, anúncios). Aparecem só na aba Origem do lead.</div>
            {originFields.map(c => (
              <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input aria-label="Nome do campo de origem" maxLength={40} style={{ ...input, flex: 1, padding: '4px 8px' }} value={c.label} onChange={e => patchCustom(c.id, { label: e.target.value })} />
                <div style={{ width: 150, flexShrink: 0 }}>
                  <Select value={c.type} aria-label="Tipo do campo" onChange={e => patchCustom(c.id, { type: e.target.value as FunnelFieldType })}>
                    {CUSTOM_TYPES.filter(t => ['text', 'number', 'date', 'todo'].includes(t.id)).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </Select>
                </div>
                <button type="button" title="Excluir campo de origem" style={iconBtn} onClick={() => void askRemove(c.id)}><Trash2 size={14} /></button>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Nome do campo de origem" value={newOrigin} maxLength={40} style={{ ...input, flex: 1 }} onChange={e => setNewOrigin(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOrigin(); } }} />
              <button type="button" style={btn} onClick={addOrigin} disabled={!newOrigin.trim()}><Plus size={14} /> Criar</button>
            </div>
          </div>}

          {!clientMode && others.length > 0 && (
            <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6 }}><Copy size={14} /> Copiar para outros funis</div>
              <MultiSelect label="Funis" allLabel="Nenhum" options={others.map(f => ({ id: f.id, label: f.name }))} value={copyTo} onChange={setCopyTo} />
              {copyTo.length > 0 && <div style={{ fontSize: '0.74rem', color: '#D97706' }}>Ao salvar, a ficha desses funis será substituída por esta.</div>}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" style={btn} onClick={onClose}>Cancelar</button>
          <button type="button" className="adm-btn-primary" disabled={busy} onClick={() => void save()}
            style={{ ...btn, border: 'none', background: 'var(--adm-accent, #6366F1)', color: '#fff', fontWeight: 800 }}>
            {busy ? 'Salvando...' : 'Salvar ficha'}
          </button>
        </div>
      </div>
      {confirmRemove && (
        <div onClick={() => setConfirmRemove(null)} style={{ position: 'fixed', inset: 0, zIndex: 100500, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div role="alertdialog" aria-modal="true" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, background: 'var(--adm-bg-card, #fff)', borderRadius: 16, padding: 22, boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Apagar o campo "{confirmRemove.label}"?</h3>
            <p style={{ margin: '10px 0 0', fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--adm-text-muted)' }}>
              {confirmRemove.count === null ? 'Conferindo quantos leads têm valor neste campo...'
                : confirmRemove.count === -1 ? 'Não consegui contar os leads. Ao salvar, o campo e todos os valores dele neste funil serão apagados de vez.'
                : confirmRemove.id === 'closerId' ? 'O campo sai da ficha deste funil. Quem já está como Especialista nos leads continua como está.'
                : confirmRemove.count === 0 ? 'Nenhum lead deste funil tem valor neste campo. Ao salvar, o campo some do funil.'
                : `${confirmRemove.count} lead(s) deste funil têm valor neste campo. Ao salvar, o campo e esses valores serão apagados de vez, sem como recuperar.`}
              {' '}Outros funis não são afetados.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" autoFocus style={btn} onClick={() => setConfirmRemove(null)}>Cancelar</button>
              <button type="button" disabled={confirmRemove.count === null}
                style={{ ...btn, border: 'none', background: '#EF4444', color: '#fff', fontWeight: 800, opacity: confirmRemove.count === null ? 0.6 : 1 }}
                onClick={() => { if (confirmRemove.native) removeNative(confirmRemove.id); else removeCustom(confirmRemove.id); setConfirmRemove(null); }}>Apagar</button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
};
