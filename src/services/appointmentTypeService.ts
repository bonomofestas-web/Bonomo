import { supabase, isSupabaseConfigured as isBackendConfigured } from '../lib/supabase';
import { isDemoAccount } from '../demo/demoMode';

const isSupabaseConfigured = isBackendConfigured || isDemoAccount;
import type { AgendaRecurringRule, AppointmentTypeDef } from '../types/admin';

const COLS = 'id, master_id, venue_id, key, label, color, area, participant_mode, rule, sort, is_active, cover, settings';

const fromRow = (r: any): AppointmentTypeDef => ({
  id: r.id, masterId: r.master_id, venueId: r.venue_id, key: r.key, label: r.label, color: r.color || undefined,
  area: r.area === 'pos_venda' ? 'pos_venda' : 'comercial',
  participantMode: r.participant_mode === 'team' ? 'team' : 'closer',
  rule: r.rule || null, sort: Number(r.sort) || 0, isActive: r.is_active !== false, cover: r.cover || null, settings: r.settings || null,
});

/** Visita e degustação de fábrica: usadas quando a unidade ainda não tem a tabela de tipos (ou ela veio vazia). */
export const FACTORY_TYPES: Array<Pick<AppointmentTypeDef, 'key' | 'label' | 'color'>> = [
  { key: 'visit', label: 'Visita comercial', color: '#3B82F6' },
  { key: 'tasting', label: 'Degustação', color: '#10B981' },
];

export const slugifyTypeKey = (label: string): string =>
  label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'tipo';

export const appointmentTypeService = {
  async list(): Promise<AppointmentTypeDef[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase.from('appointment_types').select(COLS).order('sort', { ascending: true });
    if (error) { console.warn('appointment_types indisponível (usando visita/degustação de fábrica):', error.message); return []; }
    return (data || []).map(fromRow);
  },

  async create(venueId: string, label: string, opts?: { color?: string; area?: 'comercial' | 'pos_venda'; participantMode?: 'closer' | 'team'; rule?: AgendaRecurringRule }): Promise<AppointmentTypeDef | null> {
    const clean = label.trim().slice(0, 60);
    if (!clean) return null;
    const base = slugifyTypeKey(clean).replace(/^padrao(_|$)/, 'tipo$1');
    const { data: existing } = await supabase.from('appointment_types').select('key, sort').eq('venue_id', venueId);
    const keys = new Set((existing || []).map((r: any) => r.key));
    let key = base; let n = 2;
    while (keys.has(key) || key === 'visit' || key === 'tasting' || key === 'padrao' || key.startsWith('padrao_')) key = `${base}_${n++}`;
    const sort = Math.max(1, ...(existing || []).map((r: any) => Number(r.sort) || 0)) + 1;
    const { data, error } = await supabase.from('appointment_types').insert({
      venue_id: venueId, key, label: clean, color: opts?.color || '#8B5CF6', area: opts?.area || 'comercial',
      participant_mode: opts?.participantMode || 'closer', rule: opts?.rule || null, sort,
    }).select(COLS).single();
    if (error) { console.error('Falha ao criar tipo de agendamento:', error.message); return null; }
    return fromRow(data);
  },

  async update(id: string, patch: Partial<Pick<AppointmentTypeDef, 'label' | 'color' | 'area' | 'participantMode' | 'rule' | 'isActive' | 'sort' | 'cover' | 'settings'>>): Promise<boolean> {
    const row: Record<string, unknown> = {};
    if (patch.label !== undefined) row.label = patch.label.trim().slice(0, 60);
    if (patch.color !== undefined) row.color = patch.color;
    if (patch.area !== undefined) row.area = patch.area;
    if (patch.participantMode !== undefined) row.participant_mode = patch.participantMode;
    if (patch.rule !== undefined) row.rule = patch.rule;
    if (patch.isActive !== undefined) row.is_active = patch.isActive;
    if (patch.sort !== undefined) row.sort = patch.sort;
    if (patch.cover !== undefined) row.cover = patch.cover;
    if (patch.settings !== undefined) row.settings = patch.settings;
    const { error } = await supabase.from('appointment_types').update(row).eq('id', id);
    if (error) console.error('Falha ao salvar tipo de agendamento:', error.message);
    return !error;
  },
};
