import React, { useCallback, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PopoverPanel } from './Popover';
import { Checkbox } from './Checkbox';

export interface MultiSelectOption {
  id: string;
  label: string;
  color?: string;
  count?: number;
}

interface MultiSelectProps {
  options: MultiSelectOption[];
  /** Ids marcados. Lista vazia = todos. */
  value: string[];
  onChange: (value: string[]) => void;
  /** Nome do campo no gatilho (ex.: "Etapas"). */
  label: string;
  allLabel?: string;
}

/** Lista de multipla escolha: marca varias opcoes sem fechar o painel. */
export const MultiSelect: React.FC<MultiSelectProps> = ({ options, value, onChange, label, allLabel = 'Todas' }) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const anchorRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const selected = options.filter(o => value.includes(o.id));
  const summary = value.length === 0 ? allLabel : selected.length === 1 ? selected[0].label : `${value.length} selecionadas`;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id]);

  const row = (key: string, checked: boolean, onToggle: () => void, text: string, color?: string, count?: number) => (
    <Checkbox
      key={key}
      checked={checked}
      onChange={onToggle}
      style={{ display: 'flex', width: '100%', padding: '7px 10px', borderRadius: 8 }}
      label={
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', fontWeight: 600, color: 'var(--adm-text-title)' }}>
          {color && <span style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, background: color }} />}
          {text}
          {typeof count === 'number' && <span style={{ color: 'var(--adm-text-muted)', fontWeight: 500 }}>{count}</span>}
        </span>
      }
    />
  );

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 34, padding: '0 10px', borderRadius: 10, cursor: 'pointer',
          background: 'var(--adm-bg-input)', border: `1px solid ${value.length ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
          color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700,
        }}
      >
        <span style={{ color: 'var(--adm-text-muted)', fontWeight: 600 }}>{label}:</span>
        <span style={{ flex: 1, minWidth: 0, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary}</span>
        <ChevronDown size={14} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />
      </button>
      <PopoverPanel anchorRef={anchorRef} open={open} onClose={close} minWidth={220} maxHeight={360} sheetTitle={label}>
        <div style={{ display: 'flex', flexDirection: 'column', padding: 6, overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {row('__all__', value.length === 0, () => onChange([]), allLabel)}
          {options.length > 8 && (
            <input className="adm-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar" aria-label={`Buscar em ${label}`}
              style={{ height: 32, flexShrink: 0, margin: '4px 4px 6px', fontSize: '0.78rem' }} />
          )}
          {options.filter(o => o.label.toLowerCase().includes(search.trim().toLowerCase())).map(o => row(o.id, value.includes(o.id), () => toggle(o.id), o.label, o.color, o.count))}
        </div>
      </PopoverPanel>
    </>
  );
};
