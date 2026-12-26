import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { LEAD_FIELD_CATALOG } from '../../../utils/leadFieldCatalog';
import { eventFieldOn, setContractForm, useContractForm, type ContractExtraFieldDef, type EventBlockKey } from '../../../utils/contractForm';
import type { CommercialFunnel } from '../../../types/admin';
import { ContractFormSettings } from '../contracts/ContractFormSettings';

/**
 * Configuração do Ganho deste funil: de onde vem cada dado do contrato.
 * O vínculo fica no próprio campo do contrato (sources); aqui só se mexe no que é deste funil.
 */
export const WinContractModal: React.FC<{ funnel: CommercialFunnel; onClose: () => void }> = ({ funnel, onClose }) => {
  const { currentUser } = useAdminState();
  const form = useContractForm();
  const isOwner = Boolean(currentUser) && (!currentUser?.masterId || currentUser.masterId === currentUser.id);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);

  const own = (funnel.customFields || []).filter(c => c.section !== 'origin');
  const prefix = `${funnel.id}:`;
  const picked = (def: ContractExtraFieldDef) => picks[def.id] ?? def.sources?.find(s => s.startsWith(prefix)) ?? def.sources?.find(s => s.startsWith('native:')) ?? '';

  const save = async () => {
    const fields = form.fields.map(def => {
      const choice = picks[def.id];
      if (choice === undefined) return def;
      // o campo nativo da ficha vale para todos os funis; o personalizado, só para este
      const others = (def.sources || []).filter(s => !s.startsWith(prefix) && !s.startsWith('native:'));
      const natives = (def.sources || []).filter(s => s.startsWith('native:'));
      const sources = choice.startsWith('native:') ? [...others, choice] : choice ? [choice, ...others, ...natives] : others;
      return { ...def, sources: sources.length ? sources : undefined };
    });
    const next = { ...form, fields };
    setSaving(true);
    const { error } = await supabase.rpc('space_set_contract_form', { p_form: next });
    setSaving(false);
    if (error) { toast.error(error.message || 'Não foi possível salvar.'); return; }
    setContractForm(next);
    toast.success('Ganho configurado neste funil.');
    onClose();
  };

  const automatic = [
    'Contratante (nome, telefone, documento, e-mail e endereço)',
    'Valor, pagamento e data do fechamento',
    ...(['eventType', 'eventDate', 'eventTime', 'guestCount', 'honoree'] as EventBlockKey[]).filter(k => eventFieldOn(form, k)).map(k => form.eventBlock.fields[k].label),
    ...(form.packageField.on ? [form.packageField.label] : []),
  ];
  const head: React.CSSProperties = { fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' };
  const muted: React.CSSProperties = { fontSize: '0.76rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 };
  const button: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.82rem', padding: '8px 14px', cursor: 'pointer', fontFamily: 'inherit' };

  if (editing) return <ContractFormSettings onClose={() => setEditing(false)} />;

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Contrato no ganho" style={{ width: '100%', maxWidth: 620, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1 }}>
            <strong style={{ color: 'var(--adm-text-title)' }}>Contrato no ganho · {funnel.name}</strong>
            <p style={muted}>Ao marcar Ganho, o que estiver ligado à ficha já aparece preenchido para conferir.</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ ...button, padding: 6 }}><X size={16} /></button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={head}>Preenchidos automaticamente</span>
          <p style={muted}>{automatic.join(' · ')}</p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 24px 1.3fr', gap: 8, marginTop: 8 }}>
            <span style={head}>No contrato</span><span /><span style={head}>Vem da ficha</span>
          </div>
          {!form.fields.length && <p style={muted}>O contrato ainda não tem campos próprios (ex.: prazo de entrega, modelo, plano). Crie o primeiro para ligar à ficha.</p>}
          {form.fields.map(def => (
            <div key={def.id} style={{ display: 'grid', gridTemplateColumns: '1fr 24px 1.3fr', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{def.label}{def.required ? ' *' : ''}</span>
              <ArrowLeft size={14} color="var(--adm-text-muted)" />
              <Select value={picked(def)} disabled={!isOwner} aria-label={`Campo da ficha para ${def.label}`} onChange={e => setPicks(p => ({ ...p, [def.id]: e.target.value }))}
                style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: 'var(--adm-text-title)', padding: '7px 10px', fontSize: '0.82rem', minWidth: 0 }}>
                <option value="">Preenche na mão</option>
                {own.map(c => <option key={c.id} value={`${prefix}${c.id}`}>{c.label}</option>)}
                {LEAD_FIELD_CATALOG.map(f => <option key={f.key} value={`native:${f.key}`}>{f.label} (todos os funis)</option>)}
              </Select>
            </div>
          ))}
          {isOwner
            ? <button type="button" onClick={() => setEditing(true)} style={{ ...button, alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Plus size={14} /> Criar ou editar campos do contrato</button>
            : <p style={muted}>Só o responsável principal altera esta configuração.</p>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" onClick={onClose} style={button}>Cancelar</button>
          {isOwner && <button type="button" disabled={saving || !Object.keys(picks).length} onClick={() => void save()} className="adm-btn-primary"
            style={{ ...button, border: 'none', background: 'var(--adm-accent)', color: '#fff', opacity: Object.keys(picks).length ? 1 : 0.55 }}>{saving ? 'Salvando...' : 'Salvar'}</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};
