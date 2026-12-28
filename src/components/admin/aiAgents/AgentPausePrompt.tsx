import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, Hourglass, Play, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { canPauseAgent } from '../../../utils/accessPermissions';
import { standbyAgent, standbyWaitAgent, stopAgent, reactivateAgent, useAgentSnapshot } from './agentStore';
import { AGENT_PAUSE_EVENT, AGENT_CONFIRM_EVENT, type AgentPauseRequest, type AgentConfirm, type ActivationMode } from './agentPause';

const ACTIVATION: Record<ActivationMode, { title: string; hint: string; Icon: typeof Play; color: string }> = {
  now: { title: 'Ativar agora', hint: 'É avisado na hora e passa a atender; pode enviar mensagens.', Icon: Play, color: '#8B5CF6' },
  standby: { title: 'Standby agora', hint: 'Fica acompanhando sem enviar nada. Os prazos do funil contam já e, se a equipe não cumprir, ele assume.', Icon: Eye, color: '#8B5CF6' },
  standby_wait: { title: 'Standby na próxima ação', hint: 'Fica parado, sem contar prazo. Só depois que alguém da equipe agir no lead ele passa a acompanhar.', Icon: Hourglass, color: '#D97706' },
};

/**
 * Pausa do avatar em um lead: Standby (o humano trabalha e o avatar volta se as regras do funil não forem cumpridas)
 * ou somente humano. Aberta pelo botão "Pausar" e ao passar o lead para outra pessoa.
 */
export const AgentPausePrompt: React.FC = () => {
  const { currentUser, leads, funnels, addLeadActivity } = useAdminState() as any;
  const { states, agents } = useAgentSnapshot();
  const [ask, setAsk] = useState<(AgentPauseRequest & { agentId: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmAsk, setConfirmAsk] = useState<AgentConfirm | null>(null);

  useEffect(() => {
    const open = (e: Event) => {
      const req = (e as CustomEvent<AgentConfirm>).detail;
      req.handled = true;
      setConfirmAsk(prev => { prev?.resolve(null); return req; });
    };
    window.addEventListener(AGENT_CONFIRM_EVENT, open);
    return () => window.removeEventListener(AGENT_CONFIRM_EVENT, open);
  }, []);

  useEffect(() => {
    const open = (e: Event) => {
      const req = (e as CustomEvent<AgentPauseRequest>).detail;
      const st = states.get(req.leadId);
      // ao passar o lead, só pergunta se o avatar está atendendo agora
      if (!st || (req.passedTo && st.owner !== 'bot')) return;
      const funnel = (funnels || []).find((f: any) => f.id === (leads || []).find((l: any) => l.id === req.leadId)?.funnelId);
      if (!canPauseAgent(currentUser, funnel?.agentRules)) {
        if (req.passedTo) toast.warning('O avatar continua atendendo este lead. Peça à Diretoria ou ao Gerente geral para pausar.');
        return;
      }
      setAsk({ ...req, agentId: st.agent_id });
    };
    window.addEventListener(AGENT_PAUSE_EVENT, open);
    return () => window.removeEventListener(AGENT_PAUSE_EVENT, open);
  }, [states, funnels, leads, currentUser]);

  if (confirmAsk) {
    const answer = (mode: ActivationMode | null) => { confirmAsk.resolve(mode); setConfirmAsk(null); };
    const btn: React.CSSProperties = { borderRadius: 9, padding: '8px 16px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', fontFamily: 'inherit' };
    return createPortal(
      <div onClick={e => { e.stopPropagation(); answer(null); }} style={{ position: 'fixed', inset: 0, zIndex: 100400, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
        <div role="alertdialog" aria-modal="true" aria-label={confirmAsk.title} onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{confirmAsk.title}</div>
          <div style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>{confirmAsk.message}</div>
          {confirmAsk.options?.map(mode => {
            const o = ACTIVATION[mode];
            return (
              <button key={mode} type="button" onClick={() => answer(mode)} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', textAlign: 'left', width: '100%', padding: 14, borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer', fontFamily: 'inherit' }}>
                <o.Icon size={20} color={o.color} style={{ flexShrink: 0 }} />
                <span><strong>{o.title}</strong><span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.45, marginTop: 2 }}>{o.hint}</span></span>
              </button>
            );
          })}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button type="button" onClick={() => answer(null)} style={{ ...btn, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)' }}>Cancelar</button>
            {!confirmAsk.options && <button type="button" className="adm-btn-primary" onClick={() => answer('now')} style={btn}>{confirmAsk.confirmLabel}</button>}
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  if (!ask) return null;
  const lead = (leads || []).find((l: any) => l.id === ask.leadId);
  const agentName = agents.find(a => a.id === ask.agentId)?.name || 'O avatar';
  const rules = (funnels || []).find((f: any) => f.id === lead?.funnelId)?.agentRules;
  const hasDeadline = Boolean(rules?.standby_minutes || rules?.followup_minutes);
  const who = currentUser?.name || 'A gestão';

  const note = (title: string, text: string) => addLeadActivity?.(ask.leadId, { type: 'note', title, text, authorId: currentUser?.id, authorName: currentUser?.name, authorAvatarUrl: currentUser?.avatarUrl });
  const run = async (fn: () => Promise<void>, ok: string, title: string, text: string) => {
    setBusy(true);
    try { await fn(); note(title, text); toast.success(ok); setAsk(null); }
    catch (e: any) { toast.error(e?.message || 'Não foi possível concluir.'); }
    finally { setBusy(false); }
  };

  const option: React.CSSProperties = { display: 'flex', gap: 12, alignItems: 'flex-start', textAlign: 'left', width: '100%', padding: 14, borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: busy ? 'wait' : 'pointer', fontFamily: 'inherit' };
  const hint: React.CSSProperties = { display: 'block', fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.45, marginTop: 2 };

  return createPortal(
    <div onClick={() => !busy && setAsk(null)} style={{ position: 'fixed', inset: 0, zIndex: 100400, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
      <div role="dialog" aria-modal="true" aria-label="Pausar avatar" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{ask.passedTo ? `Lead passado para ${ask.passedTo}` : `Pausar ${agentName}`}</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{lead?.name ? `${lead.name}. ` : ''}{ask.passedTo ? `${agentName} está atendendo. O que fazer?` : 'Como este lead fica?'}</div>
        <button type="button" disabled={busy} style={option}
          onClick={() => void run(() => standbyAgent(ask.leadId), `${agentName} em Standby: os prazos já estão contando.`, 'Avatar em Standby', `${who} colocou ${agentName} em Standby. A equipe atende e os prazos do funil contam a partir de agora.`)}>
          <Eye size={20} color="#8B5CF6" style={{ flexShrink: 0 }} />
          <span><strong>Standby agora</strong><span style={hint}>{hasDeadline ? `Os prazos do funil começam a contar já. Se a equipe não cumprir, ${agentName} assume de volta.` : `A equipe trabalha no lead. Este funil não tem prazo configurado, então ${agentName} não assume sozinho.`}</span></span>
        </button>
        <button type="button" disabled={busy} style={option}
          onClick={() => void run(() => standbyWaitAgent(ask.leadId), `${agentName} espera a próxima ação da equipe.`, 'Avatar em Standby na próxima ação', `${who} colocou ${agentName} em Standby até a próxima ação da equipe no lead. Os prazos do funil só contam depois dela.`)}>
          <Hourglass size={20} color="#D97706" style={{ flexShrink: 0 }} />
          <span><strong>Standby na próxima ação</strong><span style={hint}>Fica parado, sem contar prazo. Quando alguém da equipe mandar mensagem, anotar, criar tarefa ou mudar a etapa, vira o Standby normal.</span></span>
        </button>
        <button type="button" disabled={busy} style={option}
          onClick={() => void run(() => stopAgent(ask.leadId), 'Lead somente com a equipe.', 'Avatar desativado', `${who} desativou ${agentName} neste lead. O atendimento é somente humano.`)}>
          <UserRound size={20} color="var(--adm-accent)" style={{ flexShrink: 0 }} />
          <span><strong>Somente humano</strong><span style={hint}>Desativa o avatar neste lead. Ele só volta se for reativado.</span></span>
        </button>
        <button type="button" disabled={busy} onClick={() => {
          // trocar o especialista já coloca o avatar em Standby no banco: "manter" devolve o lead a ele
          if (ask.passedTo && states.get(ask.leadId)?.owner !== 'bot') void reactivateAgent(ask.leadId).catch(() => {});
          setAsk(null);
        }} style={{ alignSelf: 'flex-end', border: 'none', background: 'transparent', color: 'var(--adm-text-muted)', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', padding: 6 }}>
          {ask.passedTo ? 'Manter o avatar atendendo' : 'Cancelar'}
        </button>
      </div>
    </div>,
    document.body,
  );
};
