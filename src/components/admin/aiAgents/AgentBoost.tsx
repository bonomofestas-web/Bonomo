import React, { useState } from 'react';
import { Rocket } from 'lucide-react';
import { toast } from 'sonner';
import { Checkbox, Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { agentStageAllowed } from './AgentStatus';
import { reactivateAgent } from './agentStore';

const MAX_PER_RUN = 200;

interface Cand { id: string; name: string }

/**
 * Impulso: põe o agente para trabalhar nos leads que entraram nos últimos dias de um funil dele.
 * Só considera leads abertos da conta (Master logado), em etapas onde o agente atua, que não foram assumidos ou desativados à mão
 * e que ainda não estão com o agente. Mostra quantos são antes de confirmar.
 */
export const AgentBoost: React.FC<{ agentId: string; funnelIds: string[] }> = ({ agentId, funnelIds }) => {
  const { funnels, scopedMasterId } = useAdminState() as any;
  const options = (funnels || []).filter((f: any) => funnelIds.includes(f.id));
  const [funnelId, setFunnelId] = useState(funnelIds[0] || '');
  const [days, setDays] = useState('7');
  const [onlyPending, setOnlyPending] = useState(true);
  const [found, setFound] = useState<Cand[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');

  const search = async () => {
    if (!funnelId || !scopedMasterId) return;
    setBusy(true); setFound(null);
    try {
      const funnel = (funnels || []).find((f: any) => f.id === funnelId);
      const since = new Date(Date.now() - Number(days) * 86400_000).toISOString();
      const { data, error } = await supabase.from('leads')
        .select('id, name, stage, last_message_direction, is_archived')
        .eq('master_id', scopedMasterId).eq('funnel_id', funnelId).gte('created_at', since)
        .order('created_at', { ascending: false }).limit(1000);
      if (error) throw new Error(error.message);
      const stageFlag = (id: string) => (funnel?.stages || []).find((s: any) => s.id === id);
      let rows = (data || []).filter((l: any) => !l.is_archived && l.stage !== 'lost' && l.stage !== 'deal_closed' && !stageFlag(l.stage)?.isWon && !stageFlag(l.stage)?.isLoss && agentStageAllowed(funnel, l.stage));
      if (onlyPending) rows = rows.filter((l: any) => !l.last_message_direction || l.last_message_direction === 'incoming');
      const ids = rows.map((l: any) => l.id);
      const skip = new Set<string>();
      for (let i = 0; i < ids.length; i += 150) {
        const { data: st } = await supabase.from('agent_lead_state').select('lead_id, owner, reason').eq('master_id', scopedMasterId).in('lead_id', ids.slice(i, i + 150));
        (st || []).forEach((s: any) => { if (s.owner === 'bot' || s.reason === 'assumido_manual' || s.reason === 'desativado') skip.add(s.lead_id); });
      }
      setFound(rows.filter((l: any) => !skip.has(l.id)).map((l: any) => ({ id: l.id, name: l.name || 'Lead' })));
    } catch (e: any) { toast.error(e.message || 'Não foi possível buscar os leads.'); } finally { setBusy(false); }
  };

  const run = async () => {
    if (!found?.length) return;
    const batch = found.slice(0, MAX_PER_RUN);
    setBusy(true);
    let ok = 0; let fail = 0;
    for (let i = 0; i < batch.length; i += 4) {
      await Promise.all(batch.slice(i, i + 4).map(l => reactivateAgent(l.id, agentId).then(() => { ok += 1; }).catch(() => { fail += 1; })));
      setProgress(`${ok + fail} de ${batch.length}`);
    }
    setBusy(false); setProgress(''); setFound(null);
    if (fail) toast.warning(`${ok} lead(s) com o avatar; ${fail} não puderam ser passados.`); else toast.success(`${ok} lead(s) passados ao avatar.`);
  };

  const sec: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 };
  const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)' };
  return (
    <div style={sec}>
      <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6 }}><Rocket size={14} /> Impulsionar o avatar</div>
      <span style={muted}>Passa para o avatar os leads que entraram nos últimos dias e ainda não foram trabalhados. Ele começa a atender na ordem de prioridade das etapas. Quem foi assumido ou desativado à mão não entra.</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {options.length > 1 && (
          <div style={{ minWidth: 200 }}><Select aria-label="Funil" value={funnelId} onChange={e => { setFunnelId(e.target.value); setFound(null); }}>{options.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></div>
        )}
        <div style={{ minWidth: 190 }}>
          <Select aria-label="Período" value={days} onChange={e => { setDays(e.target.value); setFound(null); }}>
            {['1', '3', '7', '15', '30'].map(d => <option key={d} value={d}>{d === '1' ? 'Entraram nas últimas 24 h' : `Entraram nos últimos ${d} dias`}</option>)}
          </Select>
        </div>
        <Checkbox size={14} checked={onlyPending} onChange={e => { setOnlyPending(e.target.checked); setFound(null); }}
          label={<span style={{ fontSize: '0.76rem' }}>Só quem espera resposta nossa ou ainda não foi contatado</span>} />
        <button type="button" disabled={busy || !funnelId} onClick={() => void search()}
          style={{ height: 32, padding: '0 12px', borderRadius: 8, fontWeight: 700, fontSize: '0.76rem', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
          Ver quantos são
        </button>
      </div>
      {found && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
            {found.length === 0 ? 'Nenhum lead para impulsionar neste período.' : `${found.length} lead(s) para o avatar${found.length > MAX_PER_RUN ? ` (passa ${MAX_PER_RUN} por vez)` : ''}`}
          </span>
          {found.length > 0 && (
            <button type="button" className="adm-btn-primary" disabled={busy} onClick={() => void run()}
              style={{ height: 32, padding: '0 14px', borderRadius: 8, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Rocket size={13} /> {busy ? `Passando ${progress}` : 'Passar ao avatar'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
