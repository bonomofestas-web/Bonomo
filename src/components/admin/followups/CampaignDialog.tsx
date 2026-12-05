// Uma campanha aberta a partir do chat do agente: rascunho (resumo e botão de iniciar) ou andamento.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pause, Play, Square, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../../lib/supabase';
import { controlStyle } from '../funnelViews/FunnelToolbar';
import {
  followupCampaignService as service,
  type CampaignDetails, type CampaignRow, type CampaignStatus, type TargetRow,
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
  arquivado: 'arquivado', mudou_de_funil: 'mudou de funil', ganho: 'ganho', sem_conversa: 'sem telefone válido', agente_sem_acesso: 'agente sem acesso',
  agente_nao_enviou: 'o agente preferiu não enviar', sem_resposta_do_agente: 'o agente não respondeu',
};
const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
const message = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir.');

export const CampaignChip: React.FC<{ status: CampaignStatus }> = ({ status }) => (
  <span style={{ fontSize: '0.62rem', fontWeight: 800, padding: '2px 8px', borderRadius: 10, color: STATUS[status][1], background: `${STATUS[status][1]}1F` }}>{STATUS[status][0]}</span>
);

export const CampaignDialog: React.FC<{
  masterId: string;
  campaign: CampaignRow;
  funnelName: string;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
}> = ({ masterId, campaign, funnelName, onChanged, onClose }) => {
  const [details, setDetails] = useState<CampaignDetails | null>(null);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [busy, setBusy] = useState(false);
  const canManage = true; // só a gestão abre o chat dos agentes

  const load = useCallback(async () => {
    try {
      const [rows, info] = await Promise.all([service.targets(masterId, campaign.id), service.get(campaign.id)]);
      setTargets(rows);
      setDetails(info);
    } catch (e) { toast.error(message(e)); }
  }, [masterId, campaign.id]);
  useEffect(() => { void load(); }, [load, campaign.status, campaign.config]);

  const reload = useRef(load);
  reload.current = load;
  useEffect(() => {
    let timer: number | undefined;
    const channel = supabase.channel(`campaign-${campaign.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'followup_targets', filter: `campaign_id=eq.${campaign.id}` }, () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void reload.current(); }, 800);
      })
      .subscribe();
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [campaign.id]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await onChanged();
      await load();
    } catch (e) { toast.error(message(e)); } finally { setBusy(false); }
  };

  const counts = useMemo(() => {
    const c = { waiting: 0, queued: 0, replied: 0, finished: 0, exited: 0, failed: 0, sent: 0 };
    for (const t of targets) { c[t.status]++; c.sent += t.steps_sent; }
    return c;
  }, [targets]);
  const numberName = (id: string | null) => details?.context.numbers.find(n => n.id === id)?.name || (id ? 'Número' : '-');

  const panel = (
    <div style={{ height: '100%', overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.95rem', color: 'var(--adm-text-title)' }}>{campaign.name}</strong>
        <CampaignChip status={campaign.status} />
        {campaign.config.simulate && <span style={muted}>Simulação</span>}
        <span style={{ flex: 1 }} />
        {canManage && campaign.status === 'running' && campaign.config.simulate && (
          <button type="button" disabled={busy} onClick={() => run(() => service.processNow(campaign.id), 'Próximos passos liberados.')} style={controlStyle()}><Zap size={14} /> Processar agora</button>
        )}
        {canManage && campaign.status === 'running' && <button type="button" disabled={busy} onClick={() => run(() => service.pause(campaign.id))} style={controlStyle()}><Pause size={14} /> Pausar</button>}
        {canManage && campaign.status === 'paused' && <button type="button" disabled={busy} onClick={() => run(() => service.resume(campaign.id))} style={controlStyle()}><Play size={14} /> Retomar</button>}
        {canManage && (campaign.status === 'running' || campaign.status === 'paused') && (
          <button type="button" disabled={busy} onClick={() => { if (window.confirm('Encerrar a campanha? Quem ainda não recebeu sai da sequência.')) void run(() => service.cancel(campaign.id)); }} style={{ ...controlStyle(), color: '#EF4444' }}><Square size={13} /> Encerrar</button>
        )}
      </div>
      {campaign.pause_reason && <p style={{ ...muted, color: '#F59E0B' }}>{campaign.pause_reason}</p>}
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

  const draft = campaign.status === 'draft';
  return createPortal(
    <div className="admin-portal" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-label="Campanha" style={{ width: draft ? 'min(720px, 100%)' : 'min(1100px, 100%)', height: 'min(860px, 100%)', background: 'var(--adm-bg-surface, var(--adm-bg-card))', border: '1px solid var(--adm-border)', borderRadius: 14, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--adm-border)' }}>
          <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.92rem' }}>Campanha · {funnelName}</strong>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onClose} title="Fechar" aria-label="Fechar" style={{ ...controlStyle(), width: 32, padding: 0, background: 'transparent', border: 'none' }}><X size={16} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {!draft ? panel : details ? (
            <CampaignSummary
              details={details}
              busy={busy}
              onSave={(config, name) => run(() => service.save(campaign.id, config, name), 'Ajustes salvos.')}
              onStart={() => {
                const total = details.audience?.total || 0;
                if (window.confirm(details.campaign.config.simulate ? `Iniciar a simulação com ${total} leads?` : `Iniciar o envio real para ${total} leads?`)) void run(() => service.start(campaign.id), 'Campanha iniciada.');
              }}
              onDelete={() => { if (window.confirm('Excluir este rascunho?')) void (async () => { try { await service.remove(campaign.id); onClose(); await onChanged(); } catch (e) { toast.error(message(e)); } })(); }}
            />
          ) : <p style={{ ...muted, padding: 20 }}>Carregando o resumo...</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
};
