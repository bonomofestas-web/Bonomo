import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Play } from 'lucide-react';
import { toast } from 'sonner';
import { agentService, type AgentOperationData } from '../../../services/agentService';
import { reactivateAgent } from './agentStore';
import { confirmAgent } from './agentPause';
import { BOT_COLOR } from './AgentStatus';

/** Painel do agente: quem está sendo respondido, quem espera na fila e quem está com a equipe. */

const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)' };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--adm-border)', fontSize: '0.76rem', color: 'var(--adm-text-title)' };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, height: 28, padding: '0 10px', borderRadius: 7, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.7rem', cursor: 'pointer' };

const REASON: Record<string, string> = {
  mensagem: 'alguém respondeu', trabalho: 'alguém trabalhou no cliente', assumido: 'assumido pela equipe', historico_humano: 'já era atendido por uma pessoa',
  agente_pediu: 'o avatar pediu ajuda', sem_resposta: 'o avatar não respondeu a tempo', bot_com_erro: 'falha de comunicação', bot_fora: 'o avatar ficou desligado',
  aguardando_equipe: 'Standby: a equipe tem o prazo do funil', regra_do_funil: 'Standby pela regra do funil', standby_manual: 'Standby definido pela gestão', agente_ocioso: 'aguardando cliente: o lead é do avatar', sem_interacao: 'assumiu: equipe sem interação', sem_followup: 'assumiu: equipe não fez o follow-up', conversa_parada: 'aviso de conversa parada', devolvido_pelo_agente: 'Standby: devolvido pelo avatar', etapa_fora_do_agente: 'Standby: etapa fora do avatar', agente_assumiu: 'avatar assumiu', desativado: 'avatar desativado',
};
const minutes = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

export const AgentOperation: React.FC<{ agentId: string }> = ({ agentId }) => {
  const [data, setData] = useState<AgentOperationData | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setData(await agentService.operation(agentId)); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }, [agentId]);
  useEffect(() => { void load(); }, [load]);

  if (!data) return <p style={muted}>Carregando operação...</p>;
  const active = data.queue.filter(q => q.status === 'active');
  const waiting = data.queue.filter(q => q.status === 'queued');
  const withBot = data.leads.filter(l => l.owner === 'bot').length;
  const withTeam = data.leads.filter(l => l.owner === 'human');

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <strong style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)', flex: 1 }}>Operação agora</strong>
        <button type="button" style={btn} disabled={busy} onClick={load}><RefreshCw size={12} /> Atualizar</button>
      </div>
      <div style={{ ...muted, marginBottom: 6 }}>{withBot} cliente(s) com o avatar · {waiting.length} na fila · {withTeam.length} com a equipe</div>
      {active.map(q => <div key={q.lead_id} style={row}><span style={{ color: BOT_COLOR, fontWeight: 800 }}>Avatar acionado</span><span>{q.lead_name}</span></div>)}
      {waiting.map((q, i) => <div key={q.lead_id + i} style={row}><span style={{ fontWeight: 800 }}>{i + 1}º na fila</span><span style={{ flex: 1 }}>{q.lead_name}</span><span style={muted}>há {minutes(q.first_message_at)} min</span></div>)}
      {active.length === 0 && waiting.length === 0 && <p style={muted}>Ninguém esperando.</p>}
      {withTeam.length > 0 && (
        <div style={{ marginTop: 8, maxHeight: 220, overflowY: 'auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: '0.74rem', color: 'var(--adm-text-title)', flex: 1 }}>Com a equipe</strong>
            {withTeam.some(l => l.reason === 'bot_fora') && (
              <button type="button" style={btn} disabled={busy} onClick={async () => {
                if (!(await confirmAgent('Ativar o avatar?', 'O avatar é avisado na hora e volta a atender os clientes parados pelo desligamento.', 'Ativar'))) return;
                let n = 0;
                for (const l of withTeam.filter(x => x.reason === 'bot_fora')) { try { await reactivateAgent(l.lead_id); n++; } catch { /* segue os demais */ } }
                toast.success(`Avatar reativado em ${n} cliente(s).`); await load();
              }}><Play size={11} /> Reativar os parados pelo desligamento</button>
            )}
          </div>
          {withTeam.slice(0, 50).map(l => (
            <div key={l.lead_id} style={row}>
              <span style={{ flex: 1 }}>{l.lead_name} <span style={muted}>· {REASON[l.reason || ''] || 'com a equipe'}</span></span>
              <button type="button" style={btn} onClick={async () => {
                if (!(await confirmAgent('Ativar o avatar?', `O avatar é avisado na hora e volta a atender ${l.lead_name}.`, 'Ativar'))) return;
                try { await reactivateAgent(l.lead_id); toast.success('Avatar reativado neste cliente.'); await load(); } catch (e: any) { toast.error(e.message); }
              }}><Play size={11} /> Reativar</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
