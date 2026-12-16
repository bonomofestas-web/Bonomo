import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface Summary { text: string; updated_at: string; read_through_at: string | null }

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Título de bloco: linha curta toda em maiúsculas. */
const isHeading = (line: string) => line.length <= 60 && /\p{L}/u.test(line) && line === line.toLocaleUpperCase('pt-BR');

/** Aba Resumo da ficha: o resumo único do lead, mantido pelo agente resumidor (a RLS limita à própria conta). */
export const LeadSummaryTab: React.FC<{ leadId: string; lastMessageAt?: string | null }> = ({ leadId, lastMessageAt }) => {
  const [state, setState] = useState<{ leadId: string; summary: Summary | null; failed: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabase) return setState({ leadId, summary: null, failed: false });
      const { data, error } = await supabase.from('lead_summaries').select('text, updated_at, read_through_at').eq('lead_id', leadId).maybeSingle();
      if (alive) setState({ leadId, summary: (data as Summary | null) || null, failed: Boolean(error) });
    };
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [leadId, lastMessageAt]);

  const box: React.CSSProperties = { padding: '10px 12px 72px' };
  const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)' };
  if (!state || state.leadId !== leadId) return <div style={box}><span style={muted}>Carregando...</span></div>;
  const { summary, failed } = state;

  if (!summary) {
    return (
      <div style={{ ...box, textAlign: 'center', paddingTop: 32 }}>
        <FileText size={22} color="var(--adm-text-muted)" />
        <div style={{ marginTop: 8, fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{failed ? 'Não foi possível carregar o resumo' : 'Ainda sem resumo'}</div>
        {!failed && <div style={{ ...muted, marginTop: 4 }}>O agente resumidor escreve aqui quando a conversa encerra, ou quando você pede.</div>}
      </div>
    );
  }

  const outdated = Boolean(lastMessageAt && summary.read_through_at && Date.parse(lastMessageAt) > Date.parse(summary.read_through_at) + 60_000);
  return (
    <div style={box}>
      <div style={{ ...muted, marginBottom: 8 }}>
        Atualizado em {when(summary.updated_at)}
        {outdated && <span style={{ color: '#D97706', fontWeight: 700 }}> · há mensagens depois deste resumo</span>}
      </div>
      <div style={{ fontSize: '0.8rem', lineHeight: 1.55, color: 'var(--adm-text-body)', overflowWrap: 'anywhere', userSelect: 'text' }}>
        {summary.text.split('\n').map((line, i) => {
          if (!line.trim()) return <div key={i} style={{ height: 8 }} />;
          if (isHeading(line)) return <div key={i} style={{ margin: '6px 0 2px', fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.04em', color: 'var(--adm-accent)' }}>{line}</div>;
          if (line.startsWith('- ')) return <div key={i} style={{ display: 'flex', gap: 6, paddingLeft: 2 }}><span aria-hidden>•</span><span>{line.slice(2)}</span></div>;
          return <div key={i}>{line}</div>;
        })}
      </div>
    </div>
  );
};
