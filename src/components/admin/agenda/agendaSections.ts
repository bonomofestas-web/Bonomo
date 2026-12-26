// Seções da agenda por negócio (venues.agenda_sections) e datas vindas dos contratos (agenda_milestones).
import { useCallback, useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import { isServices } from '../../../utils/segment';

export type SectionKey = 'events' | 'deadlines' | 'closings';
export type AgendaSections = Record<SectionKey, { on: boolean; label: string }>;
export interface AgendaMilestone { id: string; venueId: string | null; contractId: string; clientId: string | null; kind: 'closing' | 'deadline'; title: string; date: string; color: string | null; doneAt: string | null }

/** Sem configuração: como era antes (eventos só em casa de festas; contratos fechados não aparecem). */
export const sectionsOf = (raw?: Partial<AgendaSections> | null): AgendaSections => ({
  events: { on: !isServices(), label: 'Festas', ...raw?.events },
  deadlines: { on: true, label: 'Prazos', ...raw?.deadlines },
  closings: { on: false, label: 'Contratos fechados', ...raw?.closings },
});

const CHANGED = 'f5:agenda-changed';
export const announceAgendaChange = () => window.dispatchEvent(new CustomEvent(CHANGED));

export const useAgendaExtras = (masterId?: string) => {
  const [raw, setRaw] = useState<Record<string, Partial<AgendaSections> | null>>({});
  const [milestones, setMilestones] = useState<AgendaMilestone[]>([]);
  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !masterId) return;
    const [v, m] = await Promise.all([
      supabase.from('venues').select('id, agenda_sections').eq('master_id', masterId),
      supabase.from('agenda_milestones').select('id, venue_id, contract_id, client_id, kind, title, date, color, done_at').eq('master_id', masterId).order('date').limit(3000),
    ]);
    if (v.data) setRaw(Object.fromEntries(v.data.map((r: any) => [r.id, r.agenda_sections])));
    if (m.data) setMilestones(m.data.map((r: any) => ({ id: r.id, venueId: r.venue_id, contractId: r.contract_id, clientId: r.client_id, kind: r.kind, title: r.title, date: r.date, color: r.color, doneAt: r.done_at })));
  }, [masterId]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(CHANGED, again);
    window.addEventListener('f5:contracts-changed', again);
    return () => { window.removeEventListener(CHANGED, again); window.removeEventListener('f5:contracts-changed', again); };
  }, [load]);
  const sections = useCallback((venueId?: string | null) => sectionsOf(venueId ? raw[venueId] : null), [raw]);
  return { sections, milestones };
};

export const setMilestoneDone = async (id: string, done: boolean) => {
  const { error } = await supabase.rpc('agenda_milestone_done', { p_id: id, p_done: done });
  if (error) throw new Error(error.message);
  announceAgendaChange();
};
