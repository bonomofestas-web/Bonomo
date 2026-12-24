import React, { useState } from 'react';
import { Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { DateField, FieldHelp, LinkField, MoneyField, Select } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { CLIENT_CONTRACT_FIELD_BY_KEY, clientSheetBlocks } from '../../utils/clientFieldCatalog';
import type { Client, Contract, FunnelCustomField } from '../../types/admin';

interface Props {
  client: Client;
  contract: Contract | null;
  /** Funil aberto (o principal ou um subfunil). Define quais blocos aparecem. */
  funnelId?: string | null;
  readOnly?: boolean;
  /** 'open': só os campos do funil aberto; 'base': só o bloco do funil principal (quando o aberto é um subfunil). Sem valor: todos. */
  only?: 'open' | 'base';
  /** Sem cartão e sem título (a seção de fora já tem). */
  bare?: boolean;
}

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 };
const labelStyle: React.CSSProperties = { fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-text-muted)', display: 'flex', alignItems: 'center', gap: 4 };
const inputStyle: React.CSSProperties = { background: 'transparent', border: 'none', borderBottom: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 700, outline: 'none', padding: '2px 0', minWidth: 0, width: '100%' };

const FieldRow: React.FC<{ field: FunnelCustomField; value: any; linkedText?: string; readOnly?: boolean; onCommit: (v: any) => void }> = ({ field, value, linkedText, readOnly, onCommit }) => {
  const [draft, setDraft] = useState<string>(value === undefined || value === null ? '' : String(value));
  const linked = field.source === 'contract';
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <span style={labelStyle}>
        {field.label}
        {linked && <span title="Vem do contrato" style={{ display: 'inline-flex', color: 'var(--adm-accent)' }}><Link2 size={11} /></span>}
        <FieldHelp text={field.description} size={13} />
      </span>
      {linked ? (
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: linkedText ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>{linkedText || 'Sem dado no contrato'}</span>
      ) : field.type === 'date' ? (
        <DateField value={draft} disabled={readOnly} onChange={(e: any) => { const v = e?.target?.value || ''; setDraft(v); onCommit(v); }} />
      ) : field.type === 'todo' ? (
        <input type="checkbox" disabled={readOnly} checked={Boolean(value)} onChange={e => onCommit(e.target.checked)} style={{ alignSelf: 'flex-start' }} />
      ) : field.type === 'link' ? (
        <LinkField value={value} disabled={readOnly} aria-label={field.label} style={inputStyle} onCommit={v => onCommit(v)} />
      ) : field.type === 'money' ? (
        <MoneyField value={value} disabled={readOnly} aria-label={field.label} style={inputStyle} onCommit={v => onCommit(v ?? '')} />
      ) : field.type === 'select' ? (
        <Select disabled={readOnly} value={draft} aria-label={field.label} onChange={(e: any) => { setDraft(e.target.value); onCommit(e.target.value); }}>
          <option value="">Selecione</option>
          {(field.options || []).map(o => <option key={o} value={o}>{o}</option>)}
        </Select>
      ) : (
        <input style={inputStyle} disabled={readOnly} inputMode={field.type === 'number' ? 'decimal' : undefined} value={draft} placeholder={field.placeholder || ''}
          onChange={e => setDraft(e.target.value)}
          onBlur={() => { const next = field.type === 'number' && draft !== '' ? Number(draft.replace(',', '.')) : draft; if (String(next) !== String(value ?? '')) onCommit(next); }} />
      )}
    </label>
  );
};

/**
 * Campos do cliente definidos nos funis de pós-venda: bloco "Dados do contrato" (do funil principal, igual em todos os subfunis)
 * mais os campos adicionais do subfunil aberto. O cadastro é um só por contrato: editar aqui vale em todos os subfunis.
 */
export const ClientSheet: React.FC<Props> = ({ client, contract, funnelId, readOnly, only, bare }) => {
  const { funnels, updateClient } = useAdminState() as any;
  const openId = funnelId || client.funnelId;
  const blocks = clientSheetBlocks(funnels || [], openId).filter(b => !only || (only === 'open' ? b.funnelId === openId : b.funnelId !== openId));
  if (!blocks.length) return null;

  const save = (blockFunnelId: string, field: FunnelCustomField, v: any) => {
    const all = client.funnelFieldValues || {};
    const next = { ...all, [blockFunnelId]: { ...(all[blockFunnelId] || {}), [field.id]: v } };
    try { void updateClient(client.id, { funnelFieldValues: next }); } catch { toast.error('Não foi possível salvar o campo.'); }
  };

  return (
    <>
      {blocks.map(b => (
        <div key={b.funnelId} style={bare ? { display: 'flex', flexDirection: 'column', gap: 8 } : card}>
          {!bare && <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{b.title}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {b.fields.map(f => (
              <FieldRow key={`${b.funnelId}:${f.id}:${client.funnelFieldValues?.[b.funnelId]?.[f.id] ?? ''}`} field={f}
                value={client.funnelFieldValues?.[b.funnelId]?.[f.id]}
                linkedText={f.source === 'contract' ? (CLIENT_CONTRACT_FIELD_BY_KEY[f.contractKey || '']?.read(client, contract) || '') : undefined}
                readOnly={readOnly} onCommit={v => save(b.funnelId, f, v)} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
};
