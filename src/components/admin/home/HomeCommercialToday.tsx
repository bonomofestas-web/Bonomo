// Comercial hoje: leads novos, sem resposta, visitas e degustações do dia, follow-ups atrasados, leads sem responsável.
import React, { useEffect, useMemo, useState } from 'react';
import { Target, MapPin, UtensilsCrossed } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import type { Lead } from '../../../types/admin';
import { HomeCard, HomeEmpty, HomeMetric, HomePill, isoDay } from './HomeCard';
import { bySegment } from '../../../utils/segment';

const isIncomingLast = (l: Lead) => {
  const acts = (l.activities || []).filter((a: any) => a.type === 'contact');
  if (!acts.length) return (l as any).lastMessageDirection === 'incoming';
  const last: any = acts.reduce((a: any, b: any) => (new Date(b.timestamp).getTime() > new Date(a.timestamp).getTime() ? b : a));
  return /recebid|compartilhado/i.test(last.title || '');
};

/** Números comerciais do dia (também usados no topo do Início). */
export const useCommercialToday = (venueIds: string[]) => {
  const { leads = [], funnels = [], tasks = [] } = useAdminState();
  return useMemo(() => {
    const today = isoDay(new Date());
    const allowed = new Set(venueIds);
    const postSaleFunnels = new Set(funnels.filter(f => f.isPostSale || f.category === 'Pós-Venda').map(f => f.id));
    const list = leads.filter(l => !l.isClient && !postSaleFunnels.has(l.funnelId as string) && (!allowed.size || !l.venueId || allowed.has(l.venueId))
      && !['lost', 'deal_closed'].includes(String(l.stage)) && (l as any).group !== 'Fornecedor' && (l as any).group !== 'Colaborador');
    const newToday = list.filter(l => String(l.createdAt || '').slice(0, 10) === today);
    const unanswered = list.filter(isIncomingLast);
    const visits = list.filter(l => (l as any).visitCommitment?.date === today && (l as any).visitCommitment?.status !== 'cancelled');
    const tastings = list.filter(l => (l as any).tastingCommitment?.date === today && (l as any).tastingCommitment?.status !== 'cancelled');
    const noOwner = list.filter(l => !l.sdrId && !l.closerId && !(l as any).assignedTo);
    const followupsLate = (tasks as any[]).filter(t => t.status !== 'completed' && t.dueDate && t.dueDate < today
      && (t.databaseId === 'db_followup' || t.type === 'followup' || t.type === 'call') && (!allowed.size || !t.venueId || allowed.has(t.venueId)));
    return { list, newToday, unanswered, visits, tastings, noOwner, followupsLate };
  }, [leads, funnels, tasks, venueIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
};

export const HomeCommercialToday: React.FC<{ venueIds: string[]; onOpenLead: (id: string) => void; onNavigateTab: (tab: any) => void }> = ({ venueIds, onOpenLead, onNavigateTab }) => {
  const d = useCommercialToday(venueIds);
  // Totais de toda a base: contados no banco (na tela só há os leads em uso)
  const { funnels = [], countLeads } = useAdminState();
  const [totals, setTotals] = useState<{ open: number | null; noOwner: number | null }>({ open: null, noOwner: null });
  const venueKey = venueIds.join(',');
  const postSaleKey = funnels.filter(f => f.isPostSale || f.category === 'Pós-Venda').map(f => f.id).filter(id => /^[0-9a-f-]{36}$/i.test(id)).join(',');
  useEffect(() => {
    let alive = true;
    const base = { openOnly: true, venueIds: venueKey ? venueKey.split(',') : undefined, excludeFunnelIds: postSaleKey ? postSaleKey.split(',') : undefined };
    void Promise.all([countLeads(base), countLeads({ ...base, noOwner: true })]).then(([open, noOwner]) => { if (alive) setTotals({ open, noOwner }); });
    return () => { alive = false; };
  }, [venueKey, postSaleKey, countLeads]);
  const agenda = [
    ...d.visits.map(l => ({ l, kind: 'Visita', time: (l as any).visitCommitment?.time, icon: <MapPin size={12} />, status: (l as any).visitCommitment?.status })),
    ...d.tastings.map(l => ({ l, kind: 'Degustação', time: (l as any).tastingCommitment?.time, icon: <UtensilsCrossed size={12} />, status: (l as any).tastingCommitment?.status })),
  ].sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')));

  return (
    <HomeCard title="Comercial hoje" icon={<Target size={15} />} subtitle={`${totals.open ?? d.list.length} leads ativos no escopo`} action={{ label: 'Funil', onClick: () => onNavigateTab('crm') }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <HomeMetric label="Novos hoje" value={d.newToday.length} tone={d.newToday.length ? '#14A9D7' : undefined} />
        <HomeMetric label="Sem resposta" value={d.unanswered.length} tone={d.unanswered.length > 10 ? '#F59E0B' : undefined} />
        <HomeMetric label="Sem responsável" value={totals.noOwner ?? d.noOwner.length} tone={(totals.noOwner ?? d.noOwner.length) ? '#F59E0B' : undefined} />
        <HomeMetric label="Follow-ups atrasados" value={d.followupsLate.length} tone={d.followupsLate.length ? '#EF4444' : undefined} onClick={() => onNavigateTab('followups')} />
      </div>
      <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>{bySegment('Visitas e degustações de hoje', 'Reuniões e visitas de hoje')} · {agenda.length}</div>
      {agenda.length === 0 && <HomeEmpty text="Nenhuma visita ou degustação marcada para hoje." />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
        {agenda.map(({ l, kind, time, icon, status }) => (
          <button key={`${kind}-${l.id}`} type="button" onClick={() => onOpenLead(l.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ width: 42, fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{time || '--:--'}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
            <HomePill color={kind === 'Visita' ? '#3B82F6' : '#8B5CF6'}>{icon}{kind}</HomePill>
            {status === 'completed' && <HomePill color="#10B981">Realizada</HomePill>}
          </button>
        ))}
      </div>
    </HomeCard>
  );
};
