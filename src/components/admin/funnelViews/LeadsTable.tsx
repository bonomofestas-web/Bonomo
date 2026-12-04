// Modo lista do funil: uma tabela só, agrupada por etapa (abre/fecha), ordenável pelo cabeçalho.
import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Clock } from 'lucide-react';
import type { Lead } from '../../../types/admin';
import { Checkbox } from '../../ui';
import { SafeAvatar } from '../SafeAvatar';
import { formatPhone } from '../../../utils/phoneFormatter';

export interface TableStage { id: string; title: string; headerColor?: string }

interface Props {
  leads: Lead[];
  stages: TableStage[];
  isPostSale: boolean;
  selectable: boolean;
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  onOpen: (lead: Lead) => void;
  getWait: (lead: Lead) => { ms: number; label: string; color: string; bg: string };
  renderOrigin: (lead: Lead) => React.ReactNode;
  summary?: React.ReactNode;
}

type SortKey = 'name' | 'wait' | 'owner' | 'created' | 'event';
const PAGE = 50;
const STORAGE = 'f5.leadsList.closedStages';
const dateBR = (v?: string) => {
  if (!v) return '';
  const d = new Date(v.length === 10 ? `${v}T12:00:00` : v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
};
const ownerOf = (l: Lead) => (!l.assignedTo || l.assignedTo === 'Sem responsável' || l.assignedTo === 'Não atribuído' ? '' : l.assignedTo);
const readClosed = (): string[] => { try { return JSON.parse(localStorage.getItem(STORAGE) || '[]'); } catch { return []; } };

export const LeadsTable: React.FC<Props> = ({ leads, stages, isPostSale, selectable, selectedIds, onSelectionChange, onOpen, getWait, renderOrigin, summary }) => {
  const [closed, setClosed] = useState<string[]>(readClosed);
  const [showEmpty, setShowEmpty] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [limits, setLimits] = useState<Record<string, number>>({});

  const groups = useMemo(() => {
    const byStage: Record<string, Lead[]> = {};
    leads.forEach(l => {
      const stage = stages.find(s => s.id === l.stage) || stages[0];
      if (stage) (byStage[stage.id] ||= []).push(l);
    });
    const value = (l: Lead): string | number => {
      if (sort?.key === 'name') return (l.name || '').toLowerCase();
      if (sort?.key === 'wait') return getWait(l).ms;
      if (sort?.key === 'owner') return ownerOf(l).toLowerCase();
      if (sort?.key === 'event') return l.eventDate || l.partyDate || '';
      return l.createdAt || '';
    };
    // sem clique no cabeçalho vale a ordenação da barra
    if (sort) Object.values(byStage).forEach(list => list.sort((a, b) => { const x = value(a), y = value(b); return x === y ? 0 : x > y ? sort.dir : -sort.dir; }));
    return stages.map(stage => ({ stage, rows: byStage[stage.id] || [] }));
  }, [leads, stages, sort, getWait]);

  const filled = groups.filter(g => g.rows.length > 0);
  const empty = groups.filter(g => g.rows.length === 0);

  const saveClosed = (next: string[]) => { setClosed(next); localStorage.setItem(STORAGE, JSON.stringify(next)); };
  const selectedSet = new Set(selectedIds);
  const allIn = (list: Lead[]) => list.length > 0 && list.every(l => selectedSet.has(l.id));
  const toggleMany = (list: Lead[]) => {
    const ids = list.map(l => l.id);
    onSelectionChange(allIn(list) ? selectedIds.filter(id => !ids.includes(id)) : Array.from(new Set([...selectedIds, ...ids])));
  };
  const toggle = (id: string) => onSelectionChange(selectedSet.has(id) ? selectedIds.filter(x => x !== id) : [...selectedIds, id]);

  const columns = 6 + (selectable ? 1 : 0);
  const th: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 2, background: 'var(--adm-bg-card)', borderBottom: '1px solid var(--adm-border)', padding: '10px 14px', textAlign: 'left', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '9px 14px', borderBottom: '1px solid var(--adm-border)', verticalAlign: 'middle', whiteSpace: 'nowrap' };
  const groupCell: React.CSSProperties = { padding: '8px 14px', borderBottom: '1px solid var(--adm-border)', background: 'var(--adm-bg-app)' };
  const muted: React.CSSProperties = { color: 'var(--adm-text-muted)' };
  const link: React.CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' };

  const head = (label: string, key?: SortKey) => (
    <th style={th} aria-sort={sort && sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      {key ? (
        <button
          type="button"
          onClick={() => setSort(s => (s?.key !== key ? { key, dir: key === 'wait' || key === 'created' ? -1 : 1 } : { key, dir: s.dir === 1 ? -1 : 1 }))}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textTransform: 'inherit', color: sort?.key === key ? 'var(--adm-accent)' : 'inherit' }}
        >
          {label}
          {sort?.key === key && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
        </button>
      ) : label}
    </th>
  );

  const dot = (color?: string) => <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: color || 'var(--adm-text-muted)', flexShrink: 0 }} />;

  const row = (lead: Lead) => {
    const wait = getWait(lead);
    const selected = selectedSet.has(lead.id);
    return (
      <tr
        key={lead.id}
        tabIndex={0}
        onClick={() => (selectable ? toggle(lead.id) : onOpen(lead))}
        onKeyDown={e => { if (e.key === 'Enter') onOpen(lead); }}
        style={{ cursor: 'pointer', background: selected ? 'var(--adm-accent-bg)' : 'transparent' }}
        onMouseEnter={e => { if (!selected) e.currentTarget.style.background = 'var(--adm-bg-elevated)'; }}
        onMouseLeave={e => { if (!selected) e.currentTarget.style.background = 'transparent'; }}
      >
        {selectable && (
          <td style={td} onClick={e => e.stopPropagation()}>
            <Checkbox size={14} checked={selected} onChange={() => toggle(lead.id)} />
          </td>
        )}
        <td style={{ ...td, maxWidth: '300px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <SafeAvatar name={lead.name} src={(lead as { avatarUrl?: string }).avatarUrl} size={30} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{lead.name}</div>
              <div style={{ ...muted, fontSize: '0.68rem' }}>{formatPhone(lead.phone)}{lead.code ? ` · ${lead.code}` : ''}</div>
            </div>
          </div>
        </td>
        <td style={td}>
          {wait.ms > 0 ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 7px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 800, background: wait.bg, color: wait.color }}>
              <Clock size={10} /> {wait.label}
            </span>
          ) : <span style={muted}>-</span>}
        </td>
        <td style={td}>{ownerOf(lead) || <span style={{ color: '#D97706', fontWeight: 700 }}>Sem responsável</span>}</td>
        <td style={td}>{dateBR(lead.eventDate || lead.partyDate) || <span style={muted}>-</span>}</td>
        <td style={td}>
          {isPostSale
            ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(lead.dealValue || lead.estimatedBudget || 0)
            : renderOrigin(lead)}
        </td>
        <td style={{ ...td, ...muted }}>{dateBR(lead.createdAt) || '-'}</td>
      </tr>
    );
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '8px 16px', flexShrink: 0 }}>
        <button type="button" style={link} onClick={() => saveClosed([])}>Abrir todas</button>
        <button type="button" style={link} onClick={() => saveClosed(stages.map(s => s.id))}>Recolher todas</button>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '14px' }}>{summary}</div>
      </div>
      <div style={{ flex: 1, overflow: 'auto', margin: '0 16px 16px', borderRadius: '12px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem', color: 'var(--adm-text-body)' }}>
          <thead>
            <tr>
              {selectable && (
                <th style={{ ...th, width: '36px' }}>
                  <Checkbox size={14} checked={allIn(leads)} onChange={() => toggleMany(leads)} />
                </th>
              )}
              {head(isPostSale ? 'Cliente' : 'Lead', 'name')}
              {head('Aguardando', 'wait')}
              {head('Responsável', 'owner')}
              {head('Evento', 'event')}
              {head(isPostSale ? 'Valor' : 'Origem')}
              {head('Entrada', 'created')}
            </tr>
          </thead>
          {filled.map(({ stage, rows }) => {
            const open = !closed.includes(stage.id);
            const limit = limits[stage.id] || PAGE;
            return (
              <tbody key={stage.id}>
                <tr>
                  {selectable && (
                    <td style={groupCell}><Checkbox size={14} checked={allIn(rows)} onChange={() => toggleMany(rows)} /></td>
                  )}
                  <td colSpan={columns - (selectable ? 1 : 0)} style={groupCell}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => saveClosed(open ? [...closed, stage.id] : closed.filter(id => id !== stage.id))}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' }}
                    >
                      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {dot(stage.headerColor)}
                      {stage.title}
                      <span style={muted}>{rows.length}</span>
                    </button>
                  </td>
                </tr>
                {open && rows.slice(0, limit).map(row)}
                {open && rows.length > limit && (
                  <tr>
                    <td colSpan={columns} style={{ ...td, textAlign: 'center' }}>
                      <button type="button" style={{ ...link, color: 'var(--adm-accent)' }} onClick={() => setLimits(l => ({ ...l, [stage.id]: limit + PAGE }))}>
                        Mostrar mais ({rows.length - limit})
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
          {empty.length > 0 && (
            <tbody>
              <tr>
                <td colSpan={columns} style={groupCell}>
                  <button type="button" aria-expanded={showEmpty} onClick={() => setShowEmpty(v => !v)} style={{ ...link, display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    {showEmpty ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    Etapas sem {isPostSale ? 'clientes' : 'leads'} ({empty.length})
                  </button>
                </td>
              </tr>
              {showEmpty && empty.map(({ stage }) => (
                <tr key={stage.id}>
                  <td colSpan={columns} style={{ ...td, ...muted, paddingLeft: '36px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>{dot(stage.headerColor)}{stage.title}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
        {leads.length === 0 && <div style={{ ...muted, padding: '32px', textAlign: 'center', fontSize: '0.78rem' }}>Nada encontrado com os filtros atuais.</div>}
      </div>
    </div>
  );
};
