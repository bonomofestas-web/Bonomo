import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, CalendarCheck, Clock, Hourglass, KanbanSquare, LifeBuoy, MessageCircle, MessagesSquare, Play, RefreshCw, Users, Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { agentService, type AgentLeadInfo, type AgentOperationData } from '../../../services/agentService';
import { reactivateAgent } from './agentStore';
import { confirmAgent } from './agentPause';
import { BOT_COLOR, BOT_TINT } from './AgentStatus';

/**
 * Esteira do agente: quem ele está respondendo agora, a fila, quem está aguardando o cliente responder,
 * quem foi para a equipe, as últimas ações e os números das últimas 24 h. Clique abre a conversa ou o card.
 */

export const ACTIONS: Record<string, string> = {
  whoami: 'Consultou as próprias regras', list_leads: 'Olhou a lista de clientes', count_leads: 'Contou os leads que entraram', get_lead: 'Abriu a ficha', get_conversation: 'Leu a conversa',
  update_lead: 'Preencheu a ficha', move_lead_stage: 'Moveu de etapa', add_note: 'Registrou uma anotação', list_team: 'Consultou a equipe',
  create_task: 'Criou uma tarefa', list_tasks: 'Revisou as tarefas', reassign_task: 'Trocou o responsável da tarefa', get_contract: 'Consultou o contrato', send_whatsapp_text: 'Respondeu no WhatsApp', finish_turn: 'Encerrou a vez', close_conversation: 'Encerrou a conversa', get_profile_photo: 'Buscou a foto de perfil', list_numbers: 'Consultou os números',
  handoff_to_human: 'Pediu ajuda da equipe', take_over: 'Assumiu o atendimento da equipe', send_whatsapp_media: 'Enviou mídia no WhatsApp', send_whatsapp_interactive: 'Enviou mensagem com formato especial', cancel_task: 'Cancelou uma tarefa', add_lead_contact: 'Adicionou pessoa na ficha',
  get_available_slots: 'Consultou horários livres', book_appointment: 'Agendou visita/degustação',
  'webhook.message.received': 'Recebeu aviso de mensagem', 'webhook.lead.reactivated': 'Recebeu aviso de ativação', 'webhook.lead.auto_assumed': 'Assumiu por conversa parada', 'webhook.lead.follow_up': 'Follow-up do lead da equipe', 'webhook.message.observed': 'Acompanhou mensagem em Standby', 'webhook.ping': 'Teste de aviso',
};
export const actionPhrase = (tool: string) => ACTIONS[tool] || tool;

const REASON: Record<string, string> = {
  mensagem: 'alguém respondeu', trabalho: 'alguém trabalhou no cliente', assumido: 'assumido pela equipe', historico_humano: 'já era atendido por uma pessoa',
  agente_pediu: 'o avatar pediu ajuda', sem_resposta: 'o avatar não respondeu a tempo', bot_com_erro: 'falha de comunicação', bot_fora: 'o avatar ficou desligado',
};

const ago = (iso?: string | null) => {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} d`;
};

const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)' };
const iconBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4, height: 26, padding: '0 8px', borderRadius: 7, border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.68rem', cursor: 'pointer', whiteSpace: 'nowrap',
};

type Column = { id: string; title: string; hint: string; color: string; icon: React.ReactNode; items: Array<AgentLeadInfo & { badge?: string; sub?: string; teamReason?: string; reason?: string | null }> };

export const AgentPipeline: React.FC<{
  agentId: string;
  agentName: string;
  onOpenChat?: (leadId: string) => void;
  onOpenCard?: (leadId: string) => void;
}> = ({ agentId, agentName, onOpenChat, onOpenCard }) => {
  const [data, setData] = useState<AgentOperationData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setBusy(true);
    try { setData(await agentService.operation(agentId)); setError(null); } catch (e: any) { setError(e.message || 'Falha ao carregar.'); } finally { if (!silent) setBusy(false); }
  }, [agentId]);
  // atualiza sozinha a cada 15 s enquanto a esteira está aberta
  useEffect(() => {
    void load();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 15_000);
    return () => clearInterval(iv);
  }, [load]);

  if (!data) return <p style={muted}>{error ? `Não foi possível carregar a esteira: ${error}` : 'Carregando a esteira...'}</p>;

  const inQueue = new Set(data.queue.map(q => q.lead_id));
  const columns: Column[] = [
    {
      id: 'active', title: 'Respondendo agora', hint: 'Um cliente por vez', color: BOT_COLOR, icon: <Zap size={13} />,
      items: data.queue.filter(q => q.status === 'active').map(q => ({ ...q, sub: q.started_at ? `começou ${ago(q.started_at)}` : '' })),
    },
    {
      id: 'queue', title: 'Na fila', hint: 'Ordem de chegada', color: '#0EA5E9', icon: <Hourglass size={13} />,
      items: data.queue.filter(q => q.status === 'queued').map((q, i) => ({ ...q, badge: `${i + 1}º`, sub: `esperando ${ago(q.first_message_at).replace('há ', '')}` })),
    },
    {
      id: 'waiting', title: 'Aguardando cliente', hint: 'O lead é do avatar; ele responde quando o cliente escrever', color: '#10B981', icon: <Clock size={13} />,
      items: data.leads.filter(l => l.owner === 'bot' && !inQueue.has(l.lead_id)).slice(0, 60).map(l => ({ ...l, sub: l.last_message_at ? `última mensagem ${ago(l.last_message_at)}` : '' })),
    },
    {
      id: 'team', title: 'Com a equipe', hint: 'O avatar parou nestes', color: '#F59E0B', icon: <LifeBuoy size={13} />,
      items: data.leads.filter(l => l.owner === 'human').slice(0, 60).map(l => ({ ...l, teamReason: REASON[l.reason || ''] || 'com a equipe', sub: l.since ? ago(l.since) : '' })),
    },
  ];

  const stats = [
    { label: `Com ${agentName}`, value: data.stats.with_bot, icon: <Users size={15} /> },
    { label: 'Mensagens (24 h)', value: data.stats.sent_24h, icon: <MessagesSquare size={15} /> },
    { label: 'Agendamentos (24 h)', value: data.stats.booked_24h, icon: <CalendarCheck size={15} /> },
    { label: 'Pediu ajuda (24 h)', value: data.stats.handoffs_24h, icon: <LifeBuoy size={15} /> },
  ];

  const reactivate = async (leadId: string) => {
    if (!(await confirmAgent(`Ativar ${agentName}?`, `${agentName} é avisado na hora e volta a atender este cliente.`, 'Ativar'))) return;
    try { await reactivateAgent(leadId); toast.success(`${agentName} voltou a atender este cliente.`); await load(true); } catch (e: any) { toast.error(e.message); }
  };
  const stoppedByOff = columns[3].items.filter(l => l.reason === 'bot_fora');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* números */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        {stats.map(s => (
          <div key={s.label} style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: '10px 12px', background: 'var(--adm-bg-card)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', background: BOT_TINT, color: BOT_COLOR }}>{s.icon}</span>
            <div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)', lineHeight: 1.1 }}>{s.value}</div>
              <div style={muted}>{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* esteira */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)', flex: 1 }}>Esteira de atendimento</strong>
        {stoppedByOff.length > 0 && (
          <button type="button" style={iconBtn} disabled={busy} onClick={async () => {
            if (!(await confirmAgent(`Ativar ${agentName}?`, `${agentName} é avisado na hora e volta a atender ${stoppedByOff.length} cliente(s).`, 'Ativar'))) return;
            let n = 0;
            for (const l of stoppedByOff) { try { await reactivateAgent(l.lead_id); n++; } catch { /* segue os demais */ } }
            toast.success(`${agentName} voltou a atender ${n} cliente(s).`); await load(true);
          }}><Play size={11} /> Reativar os {stoppedByOff.length} parados pelo desligamento</button>
        )}
        <button type="button" style={iconBtn} disabled={busy} onClick={() => load()}><RefreshCw size={11} /> Atualizar</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(230px, 1fr))', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
        {columns.map(col => (
          <div key={col.id} style={{ background: 'var(--adm-bg-surface-subtle, rgba(127,127,127,0.06))', border: '1px solid var(--adm-border)', borderRadius: 12, display: 'flex', flexDirection: 'column', minHeight: 160, maxHeight: 460 }}>
            <div style={{ padding: '10px 12px', borderBottom: `2px solid ${col.color}`, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: col.color, display: 'inline-flex' }}>{col.icon}</span>
              <strong style={{ fontSize: '0.76rem', color: 'var(--adm-text-title)', flex: 1 }}>{col.title}</strong>
              <span style={{ fontSize: '0.7rem', fontWeight: 800, color: col.color, background: `${col.color}1A`, borderRadius: 999, padding: '1px 8px' }}>{col.items.length}</span>
            </div>
            <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' }}>
              {col.items.length === 0 && <span style={{ ...muted, padding: '10px 4px' }}>{col.hint}: ninguém agora.</span>}
              {col.items.map(item => (
                <div key={`${col.id}:${item.lead_id}`} style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderLeft: `3px solid ${col.color}`, borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {item.badge && <span style={{ fontSize: '0.66rem', fontWeight: 800, color: col.color }}>{item.badge}</span>}
                    <button type="button" onClick={() => onOpenChat?.(item.lead_id)} title="Abrir a conversa"
                      style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 800, fontSize: '0.78rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.lead_name}
                    </button>
                    {item.unread_count > 0 && <span style={{ fontSize: '0.64rem', fontWeight: 800, color: '#fff', background: '#EF4444', borderRadius: 999, padding: '0 6px' }}>{item.unread_count}</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {item.stage_name && <span style={{ fontSize: '0.64rem', fontWeight: 700, padding: '1px 6px', borderRadius: 6, border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)' }}>{item.stage_name}</span>}
                    {item.lead_code && <span style={muted}>{item.lead_code}</span>}
                  </div>
                  {item.last_message_text && (
                    <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start', fontSize: '0.7rem', color: 'var(--adm-text-body)' }}>
                      {item.last_message_direction === 'outgoing' ? <ArrowUpRight size={11} style={{ flexShrink: 0, marginTop: 2, color: BOT_COLOR }} /> : <ArrowDownLeft size={11} style={{ flexShrink: 0, marginTop: 2 }} />}
                      <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{item.last_message_text}</span>
                    </div>
                  )}
                  {(item.teamReason || item.sub) && <span style={muted}>{[item.teamReason, item.sub].filter(Boolean).join(' · ')}</span>}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {onOpenChat && <button type="button" style={iconBtn} onClick={() => onOpenChat(item.lead_id)}><MessageCircle size={11} /> Conversa</button>}
                    {onOpenCard && <button type="button" style={iconBtn} onClick={() => onOpenCard(item.lead_id)}><KanbanSquare size={11} /> Card</button>}
                    {col.id === 'team' && <button type="button" style={{ ...iconBtn, color: BOT_COLOR }} onClick={() => reactivate(item.lead_id)}><Play size={11} /> Reativar</button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* últimas ações */}
      <div>
        <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>Últimas ações</strong>
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column' }}>
          {data.recent.length === 0 && <span style={muted}>Nenhuma ação ainda.</span>}
          {data.recent.slice(0, 25).map((r, i) => {
            const ok = r.result_status === 'ok';
            return (
              <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 4 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: ok ? BOT_COLOR : '#EF4444' }} />
                  {i < Math.min(data.recent.length, 25) - 1 && <span style={{ width: 1, flex: 1, minHeight: 18, background: 'var(--adm-border)' }} />}
                </div>
                <div style={{ flex: 1, paddingBottom: 8, fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>
                  <strong>{actionPhrase(r.tool)}</strong>
                  {r.lead_id && r.lead_name && (
                    <> · <button type="button" onClick={() => onOpenChat?.(r.lead_id!)} style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: BOT_COLOR, fontWeight: 700, fontSize: '0.74rem' }}>{r.lead_name}</button></>
                  )}
                  <span style={{ ...muted, marginLeft: 6 }}>{ago(r.created_at)}</span>
                  {!ok && <div style={{ ...muted, color: '#EF4444' }}>Não conseguiu: {r.error || r.result_status}</div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
