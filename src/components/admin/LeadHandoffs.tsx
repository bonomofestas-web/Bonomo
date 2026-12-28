import React, { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

interface Row { id: string; role: 'sdr' | 'closer' | 'avatar' | 'apoio'; to_id: string | null; origin: string; at: string }

const ROLE = { sdr: 'SDR', closer: 'Closer', avatar: 'Avatar de IA', apoio: 'SDR de apoio' } as const;
const HOW: Record<string, string> = { entrada: 'recebeu o lead', troca: 'passou a responder', avatar_assumiu: 'assumiu', avatar_passou: 'recebeu do avatar', historico: 'registro anterior ao histórico' };
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Quem recebeu o lead primeiro (1º atendimento) e todas as passagens, do histórico gravado pelo banco. */
export const LeadHandoffs: React.FC<{ leadId: string }> = ({ leadId }) => {
  const [data, setData] = useState<{ leadId: string; rows: Row[]; names: Map<string, string> } | null>(null);
  useEffect(() => {
    let alive = true;
    if (!isSupabaseConfigured) return;
    void (async () => {
      const { data: rows, error } = await supabase.from('lead_handoffs').select('id, role, to_id, origin, at').eq('lead_id', leadId).order('at').limit(100);
      if (error || !alive) return;
      const ids = [...new Set((rows || []).map(r => r.to_id).filter(Boolean))] as string[];
      const { data: people } = ids.length ? await supabase.from('collaborators').select('id, name').in('id', ids) : { data: [] };
      if (alive) setData({ leadId, rows: (rows || []) as Row[], names: new Map((people || []).map(p => [p.id as string, p.name as string])) });
    })();
    return () => { alive = false; };
  }, [leadId]);

  if (!data || data.leadId !== leadId) return null;
  const first = data.rows.find(r => r.origin === 'entrada' && (r.role === 'sdr' || r.role === 'avatar'));
  const name = (id: string | null) => (id ? data.names.get(id) || 'Sem nome' : 'Sem responsável');
  const label: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)' };
  const line: React.CSSProperties = { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, fontSize: '0.76rem' };
  return (
    <div style={{ padding: '7px 0', borderTop: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={line}>
        <span style={label}>1º atendimento (quem recebeu)</span>
        <strong style={{ color: 'var(--adm-text-title)', textAlign: 'right' }}>{first ? `${name(first.to_id)}${first.role === 'avatar' ? ' (Avatar de IA)' : ''}` : 'Não registrado'}</strong>
      </div>
      {data.rows.length > 0 && <span style={label}>Passagens</span>}
      {data.rows.map(r => (
        <div key={r.id} style={line}>
          <span style={{ minWidth: 0, color: 'var(--adm-text-title)' }}><strong>{name(r.to_id)}</strong> <span style={label}>{ROLE[r.role]} · {HOW[r.origin] || r.origin}</span></span>
          <span style={{ ...label, whiteSpace: 'nowrap' }}>{when(r.at)}</span>
        </div>
      ))}
    </div>
  );
};
