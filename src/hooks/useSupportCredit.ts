import { useEffect, useMemo, useState } from 'react';
import { useAdminState } from '../context/AdminStateContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { createCreditResolver, keepCredit, supportMap, type CreditResolver } from '../utils/supportCredit';

type Facts = { agentFirst: Map<string, number>; handoffs: Map<string, number[]> };
// várias telas usam a regra ao mesmo tempo: uma leitura só por conta e conjunto de leads
let shared: { key: string; at: number; value: Promise<Facts> } | null = null;

async function readFacts(masterId: string, ids: string[]): Promise<Facts> {
  const agentFirst = new Map<string, number>();
  const handoffs = new Map<string, number[]>();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  // blocos em paralelo (4 por vez): um atrás do outro somava vários segundos
  for (let i = 0; i < chunks.length; i += 4) {
    const results = await Promise.all(chunks.slice(i, i + 4).map(p => supabase.rpc('f5_agent_first_message', { p_leads: p })));
    results.forEach(({ data }) => (data || []).forEach((r: { lead_id: string; agent_id: string; first_at: string }) => agentFirst.set(`${r.agent_id}|${r.lead_id}`, new Date(r.first_at).getTime())));
  }
  for (let from = 0; from < 20_000; from += 1000) {
    const { data } = await supabase.from('lead_activities').select('lead_id, timestamp')
      .eq('master_id', masterId).eq('type', 'note').eq('title', 'Agente passou para a equipe')
      .order('timestamp', { ascending: true }).order('id', { ascending: true }).range(from, from + 999);
    (data || []).forEach(r => handoffs.set(r.lead_id as string, [...(handoffs.get(r.lead_id as string) || []), new Date(r.timestamp as string).getTime()]));
    if ((data?.length || 0) < 1000) break;
  }
  return { agentFirst, handoffs };
}

/** Carrega o que a regra de crédito do SDR de apoio precisa, só dos leads deles. */
export function useSupportCredit(): { resolve: CreditResolver; loading: boolean } {
  // todos os negócios permitidos: o filtro da tela pode pedir um negócio diferente do escolhido no topo
  const { currentUser, acrossVenues } = useAdminState();
  const { funnels, dashboardLeads: leads, appointments } = acrossVenues;
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const support = useMemo(() => supportMap(funnels), [funnels]);
  const leadKey = useMemo(() => {
    if (!support.size) return '';
    const persons = new Set([...support.keys()].map(k => k.split('|')[1]));
    const ids = new Set<string>();
    leads.forEach(l => { if (l.sdrId && persons.has(l.sdrId)) ids.add(l.id); });
    appointments.forEach(a => { const x = a as { leadId?: string; sdrId?: string }; if (x.leadId && x.sdrId && persons.has(x.sdrId)) ids.add(x.leadId); });
    return [...ids].sort().join(',');
  }, [support, leads, appointments]);

  const [facts, setFacts] = useState<{ key: string; agentFirst: Map<string, number>; handoffs: Map<string, number[]> }>({ key: '', agentFirst: new Map(), handoffs: new Map() });
  const key = `${masterId}#${leadKey}`;
  useEffect(() => {
    let cancelled = false;
    const ids = leadKey ? leadKey.split(',') : [];
    const empty = { key, agentFirst: new Map<string, number>(), handoffs: new Map<string, number[]>() };
    if (!masterId || !isSupabaseConfigured || !ids.length) { setFacts(empty); return; }
    if (!shared || shared.key !== key || Date.now() - shared.at > 60_000) shared = { key, at: Date.now(), value: readFacts(masterId, ids) };
    shared.value
      .then(v => { if (!cancelled) setFacts({ key, ...v }); })
      .catch(() => { shared = null; if (!cancelled) setFacts(empty); });
    return () => { cancelled = true; };
  }, [masterId, leadKey, key]);

  const resolve = useMemo(() => (support.size ? createCreditResolver({ support, leads, agentFirst: facts.agentFirst, handoffs: facts.handoffs }) : keepCredit), [support, leads, facts]);
  return { resolve, loading: support.size > 0 && facts.key !== key };
}
