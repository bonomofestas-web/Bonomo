import React, { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useAdminState } from '../../../context/AdminStateContext';
import { CallTimelineCard } from './CallUI';

type Row = { id: string; direction: 'in' | 'out'; status: string; duration_seconds: number; via_pool: boolean; source_id: string; collaborator_id: string | null; started_at: string; recording_path: string | null };
type Filter = 'all' | 'out' | 'in';

/** Rótulo do divisor, como no WhatsApp: Hoje, Ontem, o dia da semana ou a data. */
const dayLabel = (iso: string): string => {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  return days < 7 ? d.toLocaleDateString('pt-BR', { weekday: 'long' }) : d.toLocaleDateString('pt-BR');
};

/** Aba "Ligações" do lead: central com todas as ligações dele, com filtro de realizadas e recebidas. */
export const LeadCallsPanel: React.FC<{ leadId: string; isDark: boolean }> = ({ leadId, isDark }) => {
  const { callSources: sources, collaborators } = useAdminState();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    let alive = true;
    setRows(null);
    supabase.from('lead_calls')
      .select('id, direction, status, duration_seconds, via_pool, source_id, collaborator_id, started_at, recording_path')
      .eq('lead_id', leadId).neq('status', 'ringing').neq('status', 'active')
      .order('started_at', { ascending: false }).limit(200)
      .then(({ data }) => { if (alive) setRows((data as Row[]) || []); });
    return () => { alive = false; };
  }, [leadId]);

  const list = (rows || []).filter(r => filter === 'all' || r.direction === filter);
  const pill = (on: boolean): React.CSSProperties => ({ padding: '5px 12px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', border: '1px solid ' + (on ? 'var(--adm-accent)' : 'var(--adm-border)'), background: on ? 'var(--adm-accent-bg)' : 'transparent', color: on ? 'var(--adm-accent)' : 'var(--adm-text-muted)' });

  return (
    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12, height: '100%', overflowY: 'auto' }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={pill(filter === 'all')} onClick={() => setFilter('all')}>Todas</button>
        <button type="button" style={pill(filter === 'out')} onClick={() => setFilter('out')}>Realizadas</button>
        <button type="button" style={pill(filter === 'in')} onClick={() => setFilter('in')}>Recebidas</button>
      </div>
      {rows === null ? (
        <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--adm-text-muted)', fontSize: '0.82rem' }}>Carregando ligações...</div>
      ) : list.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '50px 20px', color: 'var(--adm-text-muted)' }}>
          <Phone size={34} style={{ opacity: 0.3, marginBottom: 8 }} />
          <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>Nenhuma ligação {filter === 'out' ? 'realizada' : filter === 'in' ? 'recebida' : 'registrada'}</div>
        </div>
      ) : list.map((r, i) => {
        const day = dayLabel(r.started_at);
        const newDay = i === 0 || new Date(list[i - 1].started_at).toDateString() !== new Date(r.started_at).toDateString();
        const who = (collaborators || []).find((c: any) => c.id === r.collaborator_id);
        const src = (sources || []).find(s => s.id === r.source_id);
        const time = new Date(r.started_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        return (
          <div key={r.id} style={{ display: 'flex', flexDirection: 'column' }}>
            {newDay && (
              <span style={{ alignSelf: 'center', margin: '4px 0', padding: '4px 12px', borderRadius: 8, fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', background: isDark ? '#182229' : '#ffffff', color: 'var(--adm-text-muted)', boxShadow: '0 1px 3px rgba(0,0,0,0.14)' }}>{day}</span>
            )}
            <CallTimelineCard call={{ id: r.id, direction: r.direction, status: r.status, durationSeconds: r.duration_seconds || 0, viaPool: r.via_pool, sourceName: src?.name, hasRecording: !!r.recording_path }}
              authorName={(who as any)?.name} authorAvatarUrl={(who as any)?.avatarUrl} time={time} isDark={isDark} />
          </div>
        );
      })}
    </div>
  );
};
