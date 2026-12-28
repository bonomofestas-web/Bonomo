import React, { useEffect, useRef, useState } from 'react';
import { FileText, Sparkles } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { agentService } from '../../services/agentService';

interface Summary { text: string; updated_at: string; read_through_at: string | null }

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Aba Resumo da ficha: o resumo único do lead, mantido pelo agente resumidor (a RLS limita à própria conta). */
export const LeadSummaryTab: React.FC<{ leadId: string; lastMessageAt?: string | null; canRequest?: boolean }> = ({ leadId, lastMessageAt, canRequest = true }) => {
  const [request, setRequest] = useState<{ status: 'idle' | 'sending' | 'sent'; error?: string }>({ status: 'idle' });
  const ask = async () => {
    setRequest({ status: 'sending' });
    try { await agentService.requestLeadSummary(leadId); setRequest({ status: 'sent' }); }
    catch (e) { setRequest({ status: 'idle', error: e instanceof Error ? e.message : 'Não foi possível pedir o resumo.' }); }
  };
  const seen = useRef('');
  const [state, setState] = useState<{ leadId: string; summary: Summary | null; failed: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabase) return setState({ leadId, summary: null, failed: false });
      const { data, error } = await supabase.from('lead_summaries').select('text, updated_at, read_through_at').eq('lead_id', leadId).maybeSingle();
      if (!alive) return;
      const next = (data as Summary | null) || null;
      if (next && seen.current && next.updated_at !== seen.current) setRequest({ status: 'idle' });
      if (next) seen.current = next.updated_at;
      setState({ leadId, summary: next, failed: Boolean(error) });
    };
    void load();
    // pedido feito: confere mais de perto até o resumo chegar
    const timer = window.setInterval(() => void load(), request.status === 'sent' ? 8_000 : 30_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [leadId, lastMessageAt, request.status]);

  const box: React.CSSProperties = { padding: '10px 12px 72px' };
  const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)' };
  if (!state || state.leadId !== leadId) return <div style={box}><span style={muted}>Carregando...</span></div>;
  const { summary, failed } = state;

  if (!summary) {
    return (
      <div style={{ ...box, textAlign: 'center', paddingTop: 32 }}>
        <FileText size={22} color="var(--adm-text-muted)" />
        <div style={{ marginTop: 8, fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{failed ? 'Não foi possível carregar o resumo' : 'Ainda sem resumo'}</div>
        {!failed && <div style={{ ...muted, marginTop: 4 }}>
          {request.status === 'sent' ? 'Pedido enviado. O resumo aparece aqui quando o agente terminar.' : 'O agente resumidor escreve aqui quando a conversa encerra, ou quando você pede.'}
        </div>}
        {!failed && canRequest && request.status !== 'sent' && (
          <button type="button" className="adm-btn-primary" disabled={request.status === 'sending'} onClick={() => void ask()}
            style={{ marginTop: 14, display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 14px', borderRadius: 9, fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}>
            <Sparkles size={13} /> {request.status === 'sending' ? 'Enviando...' : 'Pedir resumo'}
          </button>
        )}
        {request.error && <div role="alert" style={{ marginTop: 10, fontSize: '0.72rem', color: '#EF4444' }}>{request.error}</div>}
      </div>
    );
  }

  const outdated = Boolean(lastMessageAt && summary.read_through_at && Date.parse(lastMessageAt) > Date.parse(summary.read_through_at) + 60_000);
  return (
    <div style={{ ...box, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ ...muted, flex: 1, minWidth: 0 }}>
          Atualizado em {when(summary.updated_at)}
          {outdated && <span style={{ display: 'block', color: '#D97706', fontWeight: 700 }}>Há mensagens depois deste resumo</span>}
        </span>
        {outdated && canRequest && (
          <button type="button" disabled={request.status !== 'idle'} onClick={() => void ask()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 32, padding: '0 11px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}>
            <Sparkles size={12} /> {request.status === 'sent' ? 'Pedido enviado' : request.status === 'sending' ? 'Enviando...' : 'Atualizar'}
          </button>
        )}
      </div>
      {request.error && <div role="alert" style={{ fontSize: '0.72rem', color: '#EF4444' }}>{request.error}</div>}
      <div style={{ fontSize: '0.82rem', lineHeight: 1.65, color: 'var(--adm-text-body)', whiteSpace: 'pre-line', overflowWrap: 'anywhere', userSelect: 'text' }}>
        {summary.text}
      </div>
    </div>
  );
};
