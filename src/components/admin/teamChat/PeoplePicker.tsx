import React, { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { Select } from '../../ui';
import type { Collaborator, Venue } from '../../../types/admin';
import { TeamAvatar } from './teamChatUi';

interface Props {
  people: Collaborator[];
  venues: Venue[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  multi: boolean;
  onlineIds?: Set<string>;
  roleTitleOf?: (c: Collaborator) => string | undefined;
}

/** Lista de pessoas com busca e filtro por unidade (usada em nova conversa e no grupo) */
export const PeoplePicker: React.FC<Props> = ({ people, venues, selected, onToggle, multi, onlineIds, roleTitleOf }) => {
  const [query, setQuery] = useState('');
  const [venueId, setVenueId] = useState('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter(p => {
      if (venueId !== 'all' && !(p.venueIds || []).includes(venueId) && p.venueId !== venueId) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.email || '').toLowerCase().includes(q);
    });
  }, [people, query, venueId]);

  const venueOptions = useMemo(() => {
    const used = new Set<string>();
    people.forEach(p => { (p.venueIds || []).forEach(v => used.add(v)); if (p.venueId && p.venueId !== 'all') used.add(p.venueId); });
    return venues.filter(v => used.has(v.id));
  }, [people, venues]);

  return (
    <div className="f5-people-picker" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, flex: 1 }}>
      <div className="f5-people-filters" style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <Search size={14} color="var(--adm-text-muted)" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar pessoa"
            style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.82rem', padding: '8px 0' }}
          />
        </div>
        {venueOptions.length > 1 && (
          <Select className="adm-input" value={venueId} onChange={e => setVenueId(e.target.value)} style={{ width: 170 }}>
            <option value="all">Todas as unidades</option>
            {venueOptions.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
        )}
      </div>
      <div style={{ overflowY: 'auto', flex: 1, minHeight: 120, maxHeight: 360, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {filtered.length === 0 && (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.8rem' }}>Ninguém encontrado.</div>
        )}
        {filtered.map(p => {
          const isSel = selected.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className="f5-newconv-row"
              onClick={() => onToggle(p.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '7px 8px', borderRadius: 10, cursor: 'pointer', textAlign: 'left',
                border: `1px solid ${isSel ? 'var(--adm-accent)' : 'transparent'}`,
                background: isSel ? 'var(--adm-accent-bg)' : 'transparent', color: 'var(--adm-text-title)',
              }}
            >
              <TeamAvatar collaborator={p} size={32} online={onlineIds?.has(p.id)} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 700, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {roleTitleOf?.(p) || p.email}
                </span>
              </span>
              {multi && (
                <span style={{
                  width: 18, height: 18, borderRadius: 6, border: `1.5px solid ${isSel ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                  background: isSel ? 'var(--adm-accent)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  {isSel && <Check size={12} color="#FFF" />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
