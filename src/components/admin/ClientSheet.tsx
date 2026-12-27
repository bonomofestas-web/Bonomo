import React, { useState } from 'react';
import { Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { DateField, FieldHelp, LinkField, LongTextField, MoneyField, Select } from '../ui';
import { SubGroup, cardLabelStyle, cardRowStyle, cardValueStyle, seamlessInputStyle } from './sheet/sheetStyles';
import { useAdminState } from '../../context/AdminStateContext';
import { contractFieldByKey, clientSheetBlocks } from '../../utils/clientFieldCatalog';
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


// na ficha do pós-venda o lugar de preencher precisa aparecer, e o nome do campo nunca é cortado
const boxStyle: React.CSSProperties = { ...seamlessInputStyle, border: '1px solid var(--adm-border)', borderRadius: 7, background: 'var(--adm-bg-input)', padding: '5px 8px' };
const rowStyle: React.CSSProperties = { ...cardRowStyle, padding: '7px 0', borderBottom: '1px solid var(--adm-border)' };
const labelStyle: React.CSSProperties = { ...cardLabelStyle, width: 128, lineHeight: 1.3, overflowWrap: 'anywhere' };
const HINT: Record<string, string> = { money: 'Preencher valor', link: 'Adicionar link aqui', number: 'Preencher número' };

const FieldRow: React.FC<{ field: FunnelCustomField; value: any; linkedText?: string; readOnly?: boolean; onCommit: (v: any) => void }> = ({ field, value, linkedText, readOnly, onCommit }) => {
  const [draft, setDraft] = useState<string>(value === undefined || value === null ? '' : String(value));
  const linked = field.source === 'contract';
  // texto longo ocupa a largura toda, com o nome em cima
  const long = field.type === 'long_text';
  return (
    // mesmo formato da ficha do comercial: rótulo à esquerda, valor à direita, uma linha por campo
    <label style={long ? { ...rowStyle, flexDirection: 'column', alignItems: 'stretch', gap: 6 } : rowStyle}>
      <span style={{ ...labelStyle, ...(long ? { width: 'auto' } : {}), display: 'flex', alignItems: 'center', gap: 4 }} title={field.label}>
        <span>{field.label}</span>
        {linked && <span title="Vem do contrato" style={{ display: 'inline-flex', color: 'var(--adm-accent)' }}><Link2 size={11} /></span>}
        <FieldHelp text={field.description} size={13} />
      </span>
      <div style={long ? { ...cardValueStyle, width: '100%', justifyContent: 'flex-start' } : cardValueStyle}>
      {long ? (
        <LongTextField label={field.label} disabled={readOnly || linked} value={linked ? linkedText : value} placeholder={field.placeholder} onCommit={v => onCommit(v)} />
      ) : linked ? (
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: linkedText ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>{linkedText || 'Sem dado no contrato'}</span>
      ) : field.type === 'date' ? (
        <DateField value={draft} disabled={readOnly} onChange={(e: any) => { const v = e?.target?.value || ''; setDraft(v); onCommit(v); }} />
      ) : field.type === 'todo' ? (
        <input type="checkbox" disabled={readOnly} checked={Boolean(value)} onChange={e => onCommit(e.target.checked)} />
      ) : field.type === 'link' || (field.type === 'text' && /^(https?:\/\/|www\.)\S+$/i.test(draft)) ? (
        <LinkField value={value} disabled={readOnly} aria-label={field.label} style={boxStyle} placeholder={field.placeholder || HINT.link} onCommit={v => onCommit(v)} />
      ) : field.type === 'money' ? (
        <MoneyField value={value} disabled={readOnly} aria-label={field.label} style={boxStyle} placeholder={field.placeholder || HINT.money} onCommit={v => onCommit(v ?? '')} />
      ) : field.type === 'select' ? (
        <Select style={{ ...boxStyle, width: '100%', height: 30 }} disabled={readOnly} value={draft} aria-label={field.label} onChange={(e: any) => { setDraft(e.target.value); onCommit(e.target.value); }}>
          <option value="">Selecione</option>
          {(field.options || []).map(o => <option key={o} value={o}>{o}</option>)}
        </Select>
      ) : (
        <input style={boxStyle} disabled={readOnly} inputMode={field.type === 'number' ? 'decimal' : undefined} value={draft} placeholder={field.placeholder || HINT[field.type] || 'Preencher'}
          onChange={e => setDraft(e.target.value)}
          onBlur={() => { const next = field.type === 'number' && draft !== '' ? Number(draft.replace(',', '.')) : draft; if (String(next) !== String(value ?? '')) onCommit(next); }} />
      )}
      </div>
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
        <div key={b.funnelId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {!bare && <SubGroup title={b.title} />}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {b.fields.map(f => (
              <FieldRow key={`${b.funnelId}:${f.id}:${client.funnelFieldValues?.[b.funnelId]?.[f.id] ?? ''}`} field={f}
                value={client.funnelFieldValues?.[b.funnelId]?.[f.id]}
                linkedText={f.source === 'contract' ? (contractFieldByKey(f.contractKey || '')?.read(client, contract) || '') : undefined}
                readOnly={readOnly} onCommit={v => save(b.funnelId, f, v)} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
};
