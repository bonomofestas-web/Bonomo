// Indicadores do topo do negócio: cada negócio escolhe o que acompanhar.
import React, { useEffect, useState } from 'react';
import { Check, FileText, Filter, Gift, Radio, SlidersHorizontal, UserCheck, UserPlus, Users } from 'lucide-react';
import { supabase } from '../../../lib/supabase';

export type IndicatorKey = 'clients' | 'contracts' | 'leads' | 'sources' | 'funnels' | 'team' | 'birthdays';
const DEFAULT: IndicatorKey[] = ['clients', 'contracts', 'leads', 'sources'];
const MAX = 4;
const META: Record<IndicatorKey, { label: string; color: string; icon: React.ReactNode }> = {
  clients: { label: 'Clientes', color: '#10B981', icon: <UserCheck size={17} /> },
  contracts: { label: 'Contratos', color: '#8B5CF6', icon: <FileText size={17} /> },
  leads: { label: 'Total de leads', color: '#3B82F6', icon: <UserPlus size={17} /> },
  sources: { label: 'Origens ativas', color: '#F59E0B', icon: <Radio size={17} /> },
  funnels: { label: 'Funis', color: '#06B6D4', icon: <Filter size={17} /> },
  team: { label: 'Pessoas na equipe', color: '#EC4899', icon: <Users size={17} /> },
  birthdays: { label: 'Aniversariantes', color: '#F43F5E', icon: <Gift size={17} /> },
};
const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: '16px 18px' };

interface Props {
  masterId: string;
  venueId: string;
  selected?: string[] | null;
  /** O que a tela já tem em mãos; clientes, contratos e leads são contados no banco. */
  local: { sources: number; funnels: number; team: number; birthdays?: number };
  onSave: (keys: IndicatorKey[]) => void;
}

export const VenueIndicators: React.FC<Props> = ({ masterId, venueId, selected, local, onSave }) => {
  const [editing, setEditing] = useState(false);
  const [counts, setCounts] = useState<Partial<Record<IndicatorKey, number>>>({});
  const available = (Object.keys(META) as IndicatorKey[]).filter(k => k !== 'birthdays' || local.birthdays !== undefined);
  const chosen = (selected?.length ? selected : DEFAULT).filter((k): k is IndicatorKey => available.includes(k as IndicatorKey));

  useEffect(() => {
    if (!masterId) return;
    let alive = true;
    const count = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true }).eq('master_id', masterId).eq('venue_id', venueId);
    void Promise.all([count('clients'), count('contracts').neq('approval_status', 'rejected'), count('leads')])
      .then(([clients, contracts, leads]) => { if (alive) setCounts({ clients: clients.count || 0, contracts: contracts.count || 0, leads: leads.count || 0 }); });
    return () => { alive = false; };
  }, [masterId, venueId]);

  const value = (k: IndicatorKey) => (k === 'sources' || k === 'funnels' || k === 'team' || k === 'birthdays' ? local[k] : counts[k])?.toLocaleString('pt-BR') ?? '–';
  const toggle = (k: IndicatorKey) => {
    const next = chosen.includes(k) ? chosen.filter(x => x !== k) : [...chosen, k].slice(-MAX);
    if (next.length) onSave(next);
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <button type="button" aria-expanded={editing} onClick={() => setEditing(e => !e)} style={{ alignSelf: 'flex-end', display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-accent)' }}>
        {editing ? <><Check size={13} /> Pronto</> : <><SlidersHorizontal size={13} /> Escolher indicadores</>}
      </button>
      {editing && (
        <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {available.map(k => {
            const on = chosen.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => toggle(k)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 13px', borderRadius: 999, border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'transparent', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
                <span style={{ color: META[k].color, display: 'inline-flex' }}>{META[k].icon}</span>{META[k].label}{on && <Check size={13} />}
              </button>
            );
          })}
          <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Até {MAX}.</span>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        {chosen.map(k => (
          <div key={k} style={{ ...card, display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 38, height: 38, borderRadius: 11, flexShrink: 0, display: 'grid', placeItems: 'center', color: META[k].color, background: `color-mix(in srgb, ${META[k].color} 16%, transparent)` }}>{META[k].icon}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--adm-text-title)', lineHeight: 1.1 }}>{value(k)}</div>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>{META[k].label}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
