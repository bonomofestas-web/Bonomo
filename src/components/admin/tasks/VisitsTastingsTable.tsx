// Visualização em tabela das visitas e degustações: todo o histórico, separado por data, com edição leve (situação, data, hora, convidados e observação).
import React, { useState } from 'react';
import { DateField, Select } from '../../ui';
import type { VisitOrTastingItem, VisitStatus } from './AdminVisitsTastingsView';

export interface TableGroup { date: string; formattedDate: string; isToday: boolean; isTomorrow: boolean; items: VisitOrTastingItem[] }

interface Props {
  groups: TableGroup[];
  statusStyle: Record<VisitStatus, { label: string; color: string; bg: string; border: string }>;
  /** Só o que vem da tabela de agendamentos pode ser editado aqui */
  canEdit: (id: string) => boolean;
  /** Situação editável também para o que vem do lead */
  canEditStatus?: (id: string) => boolean;
  onStatus?: (id: string, status: VisitStatus) => void;
  onUpdate: (id: string, patch: { status?: VisitStatus; date?: string; time?: string; pax?: number; notes?: string }) => void;
  onOpenLead?: (leadId: string) => void;
  /** Seletor do anfitrião no lugar do nome, para quem pode trocar */
  renderHost?: (item: VisitOrTastingItem) => React.ReactNode;
  /** Tela cheia: ocupa toda a altura disponível */
  fullscreen?: boolean;
}

const th: React.CSSProperties = { padding: '9px 12px', textAlign: 'left', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: 'var(--adm-bg-surface-subtle)', zIndex: 2 };
const td: React.CSSProperties = { padding: '6px 12px', fontSize: '0.78rem', color: 'var(--adm-text-body)', verticalAlign: 'middle' };
const cellInput: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '0.76rem', padding: '5px 8px', borderRadius: 6, border: '1px solid transparent', background: 'transparent', color: 'var(--adm-text-title)', fontFamily: 'inherit' };

/** Campo de texto que só grava ao sair do campo (Enter confirma), para não gravar a cada tecla. */
const TextCell: React.FC<{ value: string; type?: string; width?: number; disabled?: boolean; onCommit: (v: string) => void }> = ({ value, type = 'text', width, disabled, onCommit }) => {
  const [v, setV] = useState(value);
  React.useEffect(() => setV(value), [value]);
  return (
    <input
      type={type} value={v} disabled={disabled} style={{ ...cellInput, ...(width ? { width } : {}), ...(disabled ? { opacity: 0.8 } : {}) }}
      onChange={e => setV(e.target.value)}
      onFocus={e => { if (!disabled) e.currentTarget.style.border = '1px solid var(--adm-accent)'; }}
      onBlur={e => { e.currentTarget.style.border = '1px solid transparent'; if (v !== value) onCommit(v); }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(value); (e.target as HTMLInputElement).blur(); } }}
    />
  );
};

export const VisitsTastingsTable: React.FC<Props> = ({ groups, statusStyle, canEdit, canEditStatus, onStatus, onUpdate, onOpenLead, renderHost, fullscreen }) => (
  <div style={{ overflow: 'auto', maxHeight: fullscreen ? '100%' : 'calc(100vh - 180px)', height: fullscreen ? '100%' : undefined, minHeight: 240 }} className="custom-scrollbar">
    <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 980 }}>
      <thead>
        <tr>
          <th style={th}>Data</th><th style={th}>Hora</th><th style={th}>Tipo</th><th style={th}>Cliente</th><th style={th}>Negócio</th>
          <th style={th}>Responsável</th><th style={{ ...th, width: 70 }}>Convid.</th><th style={{ ...th, width: 150 }}>Situação</th><th style={th}>Observação</th>
        </tr>
      </thead>
      <tbody>
        {groups.length === 0 && <tr><td colSpan={9} style={{ ...td, textAlign: 'center', padding: 40, color: 'var(--adm-text-muted)' }}>Nenhum agendamento para os filtros escolhidos.</td></tr>}
        {groups.map(g => (
          <React.Fragment key={g.date}>
            <tr>
              <td colSpan={9} style={{ padding: '8px 12px', background: 'var(--adm-bg-surface-subtle)', borderTop: '1px solid var(--adm-border)', borderBottom: '1px solid var(--adm-border)', fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                {g.formattedDate}
                <span style={{ marginLeft: 10, fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{g.items.length} {g.items.length === 1 ? 'agendamento' : 'agendamentos'}</span>
                {g.isToday && <span style={{ marginLeft: 10, fontSize: '0.64rem', fontWeight: 900, padding: '2px 7px', borderRadius: 4, background: '#F59E0B', color: '#000' }}>HOJE</span>}
                {g.isTomorrow && <span style={{ marginLeft: 10, fontSize: '0.64rem', fontWeight: 900, padding: '2px 7px', borderRadius: 4, background: 'var(--brand, #0284C7)', color: 'var(--brand-on, #fff)' }}>AMANHÃ</span>}
              </td>
            </tr>
            {g.items.map(it => {
              const edit = canEdit(it.id);
              const editStatus = canEditStatus ? canEditStatus(it.id) : edit;
              const sc = statusStyle[it.status];
              return (
                <tr key={it.id} style={{ borderBottom: '1px solid var(--adm-border)', boxShadow: `inset 3px 0 0 ${sc.color}` }}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    {edit
                      ? <DateField value={it.date} onChange={e => e.target.value && e.target.value !== it.date && onUpdate(it.id, { date: e.target.value })} aria-label="Data do agendamento" />
                      : it.date.split('-').reverse().join('/')}
                  </td>
                  <td style={{ ...td, width: 100 }}>
                    <TextCell type="time" value={String(it.time || '').slice(0, 5)} width={86} disabled={!edit} onCommit={v => onUpdate(it.id, { time: v })} />
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 700, color: it.type === 'visit' ? 'var(--brand, #0284C7)' : '#9333EA' }}>{it.type === 'visit' ? 'Visita' : 'Degustação'}</td>
                  <td style={{ ...td, fontWeight: 700 }}>
                    {it.leadId && onOpenLead
                      ? <button type="button" onClick={() => onOpenLead(it.leadId!)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.78rem', textAlign: 'left', textDecoration: 'underline', textDecorationColor: 'var(--adm-border)' }}>{it.clientName}</button>
                      : it.clientName}
                    {it.phone && <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 500 }}>{it.phone}</div>}
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{it.venueName}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      {it.closerPhoto
                        ? <img loading="lazy" decoding="async" src={it.closerPhoto} alt="" style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover' }} onError={e => { e.currentTarget.style.display = 'none'; }} />
                        : <span style={{ width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: '0.56rem', fontWeight: 900, background: 'rgba(245,158,11,0.15)', color: '#D97706' }}>{it.closerAvatar}</span>}
                      {renderHost?.(it) || it.closerName}
                    </span>
                  </td>
                  <td style={td}><TextCell type="number" value={String(it.pax)} width={62} disabled={!edit} onCommit={v => { const n = Math.max(1, parseInt(v, 10) || 1); onUpdate(it.id, { pax: n }); }} /></td>
                  <td style={td}>
                    {editStatus ? (
                      <Select value={it.status} onChange={e => (onStatus ? onStatus(it.id, e.target.value as VisitStatus) : onUpdate(it.id, { status: e.target.value as VisitStatus }))}
                        style={{ fontSize: '0.74rem', padding: '5px 8px', borderRadius: 8, border: `1px solid ${sc.border}`, background: sc.bg, color: sc.color, fontWeight: 800 }}>
                        {(Object.keys(statusStyle) as VisitStatus[]).map(k => <option key={k} value={k}>{statusStyle[k].label}</option>)}
                      </Select>
                    ) : (
                      <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 800, background: sc.bg, color: sc.color, border: `1px solid ${sc.border}` }}>{sc.label}</span>
                    )}
                  </td>
                  <td style={td}><TextCell value={it.notes || ''} disabled={!edit} onCommit={v => onUpdate(it.id, { notes: v })} /></td>
                </tr>
              );
            })}
          </React.Fragment>
        ))}
      </tbody>
    </table>
  </div>
);
