// Campanhas de follow-up de um funil: lista, chat de montagem com o agente externo, resumo e painel de andamento.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Pause, Play, Plus, Send, Square, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../../lib/supabase';
import { Select } from '../../ui';
import { controlStyle } from '../funnelViews/FunnelToolbar';
import { agentService, type AiAgent } from '../../../services/agentService';
import {
  followupCampaignService as service,
  type CampaignDetails, type CampaignRow, type CampaignStatus, type ChatMessage, type TargetRow,
} from '../../../services/followupCampaignService';
import { CampaignSummary } from './CampaignSummary';

const STATUS: Record<CampaignStatus, [string, string]> = {
  draft: ['Rascunho', '#64748B'], running: ['Rodando', '#10B981'], paused: ['Pausada', '#F59E0B'],
  finished: ['Concluída', '#3B82F6'], canceled: ['Encerrada', '#EF4444'],
};
const TARGET: Record<TargetRow['status'], string> = {
  waiting: 'Aguardando', queued: 'Com o agente', replied: 'Respondeu', finished: 'Sem resposta', exited: 'Saiu', failed: 'Falhou',
};
const REASON: Record<string, string> = {
  opt_out: 'pediu para não ser contatado', cliente_chamou: 'chamou antes da 1ª mensagem', equipe_assumiu: 'equipe assumiu', encerrada: 'campanha encerrada',
  arquivado: 'arquivado', mudou_de_funil: 'mudou de funil', ganho: 'ganho', sem_conversa: 'sem conversa', agente_sem_acesso: 'agente sem acesso',
  agente_nao_enviou: 'o agente preferiu não enviar', sem_resposta_do_agente: 'o agente não respondeu',
};
const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
const message = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir.');

const Chip: React.FC<{ status: CampaignStatus }> = ({ status }) => (
  <span style={{ fontSize: '0.62rem', fontWeight: 800, padding: '2px 8px', borderRadius: 10, color: STATUS[status][1], background: `${STATUS[status][1]}1F` }}>{STATUS[status][0]}</span>
);

export const FollowUpCampaigns: React.FC<{
  masterId: string;
  funnel: { id: string; name: string };
  canManage: boolean;
  /** Leads vindos da seleção múltipla do funil: a nova campanha fica restrita a eles. */
  leadIds: string[];
  onClose: () => void;
}> = ({ masterId, funnel, canManage, leadIds, onClose }) => {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState<CampaignDetails | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [agents, setAgents] = useState<AiAgent[]>([]);
  const [agentId, setAgentId] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const chatEnd = useRef<HTMLDivElement>(null);
  const selected = campaigns.find(c => c.id === selectedId) || null;
  const selectedStatus = selected?.status;

  const loadList = useCallback(async () => {
    try { setCampaigns(await service.list(masterId, funnel.id)); } catch (e) { toast.error(message(e)); }
  }, [masterId, funnel.id]);

  const loadSelected = useCallback(async () => {
    if (!selectedId) { setDetails(null); setMessages([]); setTargets([]); return; }
    const [msgs, rows] = await Promise.all([service.messages(masterId, selectedId), service.targets(masterId, selectedId)]);
    setMessages(msgs);
    setTargets(rows);
    if (canManage) {
      try { setDetails(await service.get(selectedId)); } catch (e) { toast.error(message(e)); }
    }
  }, [masterId, selectedId, canManage]);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => { setDetails(null); void loadSelected(); }, [loadSelected, selectedStatus]);

  useEffect(() => {
    if (!canManage) return;
    agentService.list()
      .then(r => {
        const list = r.agents.filter(a => a.active && a.agent_config.mode !== 'internal' && (a.agent_funnel_ids || []).includes(funnel.id));
        setAgents(list);
        setAgentId(list[0]?.id || '');
      })
      .catch(e => toast.error(message(e)));
  }, [canManage, funnel.id]);

  // tempo real: o agente responde no chat e salva o rascunho por fora
  const reload = useRef({ loadList, loadSelected });
  reload.current = { loadList, loadSelected };
  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void reload.current.loadList(); void reload.current.loadSelected(); }, 600);
    };
    const channel = supabase.channel(`followups-${funnel.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'followup_campaigns', filter: `funnel_id=eq.${funnel.id}` }, refresh);
    if (selectedId) {
      channel
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'followup_chat_messages', filter: `campaign_id=eq.${selectedId}` }, refresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'followup_targets', filter: `campaign_id=eq.${selectedId}` }, refresh);
    }
    channel.subscribe();
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [funnel.id, selectedId]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);
  const waitingSince = selected?.chat_waiting_since ? new Date(selected.chat_waiting_since).getTime() : 0;
  useEffect(() => {
    if (!waitingSince) return;
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [waitingSince]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await loadList();
      await loadSelected();
    } catch (e) { toast.error(message(e)); } finally { setBusy(false); }
  };

  const create = () => run(async () => {
    const { id } = await service.create(funnel.id, agentId, leadIds);
    await loadList();
    setSelectedId(id);
  });

  const send = (value: string) => {
    const body = value.trim();
    if (!body || !selectedId || busy) return;
    setText('');
    void run(() => service.send(selectedId, body));
  };

  const counts = useMemo(() => {
    const c = { waiting: 0, queued: 0, replied: 0, finished: 0, exited: 0, failed: 0, sent: 0 };
    for (const t of targets) { c[t.status]++; c.sent += t.steps_sent; }
    return c;
  }, [targets]);
  const numberName = (id: string | null) => details?.context.numbers.find(n => n.id === id)?.name || (id ? 'Número' : '-');
  const lastAgentOptions = messages.length && messages[messages.length - 1].author === 'agent' ? messages[messages.length - 1].options || [] : [];

  const chat = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, borderRight: '1px solid var(--adm-border)' }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {messages.length === 0 && (
          <div style={{ margin: 'auto', textAlign: 'center', maxWidth: 320 }}>
            <Bot size={28} color="var(--adm-accent)" />
            <p style={{ ...muted, margin: '8px 0 12px' }}>Diga ao agente o que você quer. Ele pergunta o resto e monta o resumo ao lado.</p>
            {['Quero uma campanha de follow-up', 'Quero recuperar leads perdidos'].map(s => (
              <button key={s} type="button" onClick={() => send(s)} style={{ ...controlStyle(), margin: 3 }}>{s}</button>
            ))}
          </div>
        )}
        {messages.map(m => (
          <div key={m.id} style={{
            alignSelf: m.author === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '8px 11px', borderRadius: 12, fontSize: '0.8rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            background: m.author === 'user' ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)', color: m.author === 'system' ? '#EF4444' : 'var(--adm-text-title)',
          }}>
            {m.text}
            <div style={{ fontSize: '0.6rem', color: 'var(--adm-text-muted)', marginTop: 3 }}>{m.author === 'system' ? 'Sistema' : m.author_name} · {when(m.created_at)}</div>
          </div>
        ))}
        {waitingSince > 0 && (
          <p style={muted}>{now - waitingSince > 90_000 ? 'O agente ainda não respondeu. Confira a ferramenta dele ou envie de novo.' : 'O agente está pensando...'}</p>
        )}
        <div ref={chatEnd} />
      </div>
      {lastAgentOptions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 14px 8px' }}>
          {lastAgentOptions.map(o => <button key={o} type="button" disabled={busy} onClick={() => send(o)} style={controlStyle()}>{o}</button>)}
        </div>
      )}
      <form onSubmit={e => { e.preventDefault(); send(text); }} style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--adm-border)' }}>
        <input value={text} onChange={e => setText(e.target.value)} maxLength={4000} placeholder="Escreva para o agente" aria-label="Mensagem para o agente" style={{ ...controlStyle(), flex: 1, minWidth: 0, cursor: 'text', justifyContent: 'flex-start', fontWeight: 500, outline: 'none' }} />
        <button type="submit" disabled={busy || !text.trim()} title="Enviar" aria-label="Enviar" style={{ ...controlStyle(true), width: 32, padding: 0 }}><Send size={14} /></button>
      </form>
    </div>
  );

  const panel = selected && (
    <div style={{ height: '100%', overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.95rem', color: 'var(--adm-text-title)' }}>{selected.name}</strong>
        <Chip status={selected.status} />
        {selected.config.simulate && <span style={muted}>Simulação</span>}
        <span style={{ flex: 1 }} />
        {canManage && selected.status === 'running' && selected.config.simulate && (
          <button type="button" disabled={busy} onClick={() => run(() => service.processNow(selected.id), 'Próximos passos liberados.')} style={controlStyle()}><Zap size={14} /> Processar agora</button>
        )}
        {canManage && selected.status === 'running' && <button type="button" disabled={busy} onClick={() => run(() => service.pause(selected.id))} style={controlStyle()}><Pause size={14} /> Pausar</button>}
        {canManage && selected.status === 'paused' && <button type="button" disabled={busy} onClick={() => run(() => service.resume(selected.id))} style={controlStyle()}><Play size={14} /> Retomar</button>}
        {canManage && (selected.status === 'running' || selected.status === 'paused') && (
          <button type="button" disabled={busy} onClick={() => { if (window.confirm('Encerrar a campanha? Quem ainda não recebeu sai da sequência.')) void run(() => service.cancel(selected.id)); }} style={{ ...controlStyle(), color: '#EF4444' }}><Square size={13} /> Encerrar</button>
        )}
      </div>
      {selected.pause_reason && <p style={{ ...muted, color: '#F59E0B' }}>{selected.pause_reason}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
        {([['Leads', targets.length], ['Mensagens', counts.sent], ['Na fila', counts.waiting + counts.queued], ['Responderam', counts.replied], ['Sem resposta', counts.finished], ['Saíram', counts.exited], ['Falhas', counts.failed]] as const).map(([label, value]) => (
          <div key={label} style={{ border: '1px solid var(--adm-border)', borderRadius: 10, padding: '8px 10px', background: 'var(--adm-bg-card)' }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{value}</div>
            <div style={muted}>{label}</div>
          </div>
        ))}
      </div>
      <div style={{ border: '1px solid var(--adm-border)', borderRadius: 10, overflow: 'auto', background: 'var(--adm-bg-card)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>
          <thead>
            <tr>{['Lead', 'Situação', 'Enviadas', 'Próximo', 'Número', 'Última mensagem'].map(h => <th key={h} style={{ textAlign: 'left', padding: '8px 10px', color: 'var(--adm-text-muted)', fontWeight: 700, borderBottom: '1px solid var(--adm-border)' }}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {targets.map(t => (
              <tr key={t.id} style={{ borderBottom: '1px solid var(--adm-border)' }}>
                <td style={{ padding: '7px 10px', fontWeight: 700 }}>{t.leads?.name || t.leads?.code || 'Lead'}</td>
                <td style={{ padding: '7px 10px' }}>{TARGET[t.status]}{t.reason ? ` · ${REASON[t.reason] || t.reason}` : ''}</td>
                <td style={{ padding: '7px 10px' }}>{t.steps_sent}</td>
                <td style={{ padding: '7px 10px' }}>{t.status === 'waiting' ? when(t.next_at) : '-'}</td>
                <td style={{ padding: '7px 10px' }}>{numberName(t.source_id)}</td>
                <td style={{ padding: '7px 10px', maxWidth: 320, whiteSpace: 'pre-wrap' }}>{t.last_text || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return createPortal(
    <div className="admin-portal" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-label="Campanhas de follow-up" style={{ width: 'min(1320px, 100%)', height: 'min(860px, 100%)', background: 'var(--adm-bg-surface, var(--adm-bg-card))', border: '1px solid var(--adm-border)', borderRadius: 14, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--adm-border)' }}>
          <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.92rem' }}>Campanhas de follow-up · {funnel.name}</strong>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onClose} title="Fechar" aria-label="Fechar" style={{ ...controlStyle(), width: 32, padding: 0, background: 'transparent', border: 'none' }}><X size={16} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <aside style={{ width: 240, flexShrink: 0, borderRight: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {canManage && (
              <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6, borderBottom: '1px solid var(--adm-border)' }}>
                {agents.length === 0 ? (
                  <p style={muted}>Nenhum agente externo ativo neste funil. Configure em Equipe, na área de Agentes de IA.</p>
                ) : (
                  <>
                    <Select value={agentId} aria-label="Agente da campanha" onChange={e => setAgentId(e.target.value)} style={{ ...controlStyle(), width: '100%', justifyContent: 'space-between' }}>
                      {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </Select>
                    <button type="button" disabled={busy || !agentId} onClick={create} style={{ ...controlStyle(), background: '#10B981', border: '1px solid #10B981', color: '#FFFFFF' }}><Plus size={14} /> Nova campanha</button>
                    {leadIds.length > 0 && <p style={muted}>A nova campanha usará os {leadIds.length} leads selecionados.</p>}
                  </>
                )}
              </div>
            )}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {campaigns.map(c => (
                <button key={c.id} type="button" onClick={() => setSelectedId(c.id)} style={{ textAlign: 'left', cursor: 'pointer', borderRadius: 8, padding: '8px 10px', border: `1px solid ${c.id === selectedId ? 'var(--adm-accent)' : 'transparent'}`, background: c.id === selectedId ? 'var(--adm-accent-bg)' : 'transparent', display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{c.name}</span>
                  <Chip status={c.status} />
                </button>
              ))}
              {campaigns.length === 0 && <p style={{ ...muted, padding: 6 }}>Nenhuma campanha neste funil.</p>}
            </div>
          </aside>
          <section style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {!selected ? (
              <p style={{ ...muted, textAlign: 'center', marginTop: 80 }}>{canManage ? 'Crie uma campanha ou escolha uma na lista.' : 'Escolha uma campanha para acompanhar.'}</p>
            ) : selected.status !== 'draft' ? panel : !canManage ? (
              <p style={{ ...muted, textAlign: 'center', marginTop: 80 }}>Campanha em montagem pela gestão.</p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.1fr)', height: '100%', minHeight: 0 }}>
                {chat}
                {details && details.campaign.id === selected.id ? (
                  <CampaignSummary
                    key={selected.id}
                    details={details}
                    busy={busy}
                    onSave={(config, name) => run(async () => setDetails(await service.save(selected.id, config, name)), 'Ajustes salvos.')}
                    onStart={() => {
                      const total = details.audience?.total || 0;
                      if (window.confirm(details.campaign.config.simulate ? `Iniciar a simulação com ${total} leads?` : `Iniciar o envio real para ${total} leads?`)) void run(() => service.start(selected.id), 'Campanha iniciada.');
                    }}
                    onDelete={() => { if (window.confirm('Excluir este rascunho?')) void run(async () => { await service.remove(selected.id); setSelectedId(null); }); }}
                  />
                ) : <p style={{ ...muted, padding: 20 }}>Carregando o resumo...</p>}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
};
