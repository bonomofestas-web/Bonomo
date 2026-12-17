import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileText, History, Info, Sparkles, Target } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { agentService } from '../../services/agentService';

interface Summary { text: string; updated_at: string; read_through_at: string | null }

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Título de bloco: linha curta toda em maiúsculas. */
const isHeading = (line: string) => line.length <= 60 && /\p{L}/u.test(line) && line === line.toLocaleUpperCase('pt-BR');
const PENDING = /^(pendente|pend[êe]ncias?|pr[óo]ximo passo)\s*:?\s*/i;

interface Block { title: string; lines: string[] }

/** Separa o texto em blocos. Resumo antigo (sem títulos) vira um bloco só, com as pendências à parte. */
function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (isHeading(line)) blocks.push({ title: line, lines: [] });
    else {
      if (!blocks.length) blocks.push({ title: '', lines: [] });
      blocks[blocks.length - 1].lines.push(line.replace(/^[-•]\s*/, ''));
    }
  }
  if (blocks.length === 1 && !blocks[0].title) {
    const pending = blocks[0].lines.filter(l => PENDING.test(l));
    const rest = blocks[0].lines.filter(l => !PENDING.test(l));
    return [
      ...(pending.length ? [{ title: 'PENDENTE', lines: pending.map(l => l.replace(PENDING, '')) }] : []),
      ...(rest.length ? [{ title: 'O QUE SABEMOS', lines: rest }] : []),
    ];
  }
  return blocks.filter(b => b.lines.length);
}

/** Realça valores e datas, e o rótulo no começo da linha ("Orçamento: ..."). */
const rich = (line: string) => {
  const label = line.match(/^([\p{L}][\p{L} /()]{2,28}):\s+(.*)$/u);
  const body = label ? label[2] : line;
  const parts = body.split(/(R\$\s?[\d.]+(?:,\d{2})?|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b)/g);
  return (
    <>
      {label && <strong style={{ color: 'var(--adm-text-title)' }}>{label[1]}: </strong>}
      {parts.map((p, i) => (i % 2 ? <strong key={i} style={{ color: 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>{p}</strong> : p))}
    </>
  );
};

const LOOK = (title: string) => {
  if (/SITUA/.test(title)) return { Icon: Target, color: '#14A9D7', tint: 'rgba(20,169,215,0.10)' };
  if (/PEND|PR[ÓO]XIMO/.test(title)) return { Icon: AlertCircle, color: '#D97706', tint: 'rgba(217,119,6,0.10)' };
  if (/HIST/.test(title)) return { Icon: History, color: '#8B5CF6', tint: 'var(--adm-bg-card)' };
  return { Icon: Info, color: '#10B981', tint: 'var(--adm-bg-card)' };
};

const BlockCard: React.FC<{ block: Block }> = ({ block }) => {
  const title = block.title || 'RESUMO';
  const { Icon, color, tint } = LOOK(title);
  const timeline = /HIST/.test(title);
  return (
    <section style={{ border: '1px solid var(--adm-border)', borderLeft: `3px solid ${color}`, borderRadius: 12, background: tint, padding: '11px 12px' }}>
      <h4 style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 0 8px', fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.06em', color }}>
        <Icon size={13} /> {title}
      </h4>
      {block.lines.map((line, i) => {
        const dated = timeline ? line.match(/^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*[:–-]\s*(.*)$/) : null;
        const last = i === block.lines.length - 1;
        if (timeline) {
          return (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '9px 1fr', columnGap: 9 }}>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', top: 6, left: 1, width: 7, height: 7, borderRadius: 99, background: color }} />
                {!last && <span style={{ position: 'absolute', top: 15, bottom: -4, left: 4, width: 1, background: 'var(--adm-border)' }} />}
              </div>
              <div style={{ paddingBottom: last ? 0 : 10 }}>
                {dated && <div style={{ fontSize: '0.66rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>{dated[1]}</div>}
                <div>{rich(dated ? dated[2] : line)}</div>
              </div>
            </div>
          );
        }
        return (
          <div key={i} style={{ padding: i ? '7px 0 0' : 0, marginTop: i ? 7 : 0, borderTop: i ? '1px solid var(--adm-border)' : 'none' }}>{rich(line)}</div>
        );
      })}
    </section>
  );
};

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--adm-text-body)', overflowWrap: 'anywhere', userSelect: 'text' }}>
        {toBlocks(summary.text).map((b, i) => <BlockCard key={i} block={b} />)}
      </div>
    </div>
  );
};
