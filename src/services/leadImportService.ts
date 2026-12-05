import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../utils/fetchAllRows';
import { generateUuid } from '../utils/uuid';
import { generateLeadCode } from '../utils/leadUtils';
import { contactService, generateBase36Code } from './contactService';
import { mapLeadToDatabase } from './leadService';
import type { Lead } from '../types/admin';
import type { PlannedLead } from './leadImportPlan';

export interface ImportOptions {
  masterId: string;
  venueId: string;
  funnelId: string;
  userId: string;
  userName: string;
  fileName: string;
  stageOf: (value: string) => string;
  ownerOf: (value: string) => { id: string; name: string } | null;
  closerOf: (value: string) => { id: string; name: string } | null;
  venue: { name?: string; address?: string };
  customValue: (fieldId: string, value: string) => unknown;
}
export interface ImportResult { batchId: string; created: number; contactsCreated: number; appointments: number; failed: { line: number; name: string; reason: string }[] }

/** Telefones (principal e agregados) de todos os leads do funil, sempre dentro da conta. */
export async function funnelPhones(masterId: string, funnelId: string): Promise<string[]> {
  const { data, error } = await fetchAllRows<{ phone: string | null }>((from, to) =>
    supabase.from('leads').select('phone').eq('master_id', masterId).eq('funnel_id', funnelId).order('id').range(from, to) as any);
  if (error) throw new Error('Não foi possível conferir os leads que já existem.');
  return data.map(l => l.phone || '').filter(Boolean);
}

/** Cria contato (se faltar), lead com código do F5 e o registro no histórico, um por vez. */
export async function importLeads(rows: PlannedLead[], o: ImportOptions, onProgress: (done: number) => void, shouldStop: () => boolean): Promise<ImportResult> {
  const result: ImportResult = { batchId: generateUuid(), created: 0, contactsCreated: 0, appointments: 0, failed: [] };
  for (let i = 0; i < rows.length && !shouldStop(); i++) {
    const row = rows[i];
    try {
      const id = generateUuid();
      const code = generateLeadCode();
      const name = row.name || code;
      const f = row.fields;
      const { contact, created } = await contactService.findOrCreateContact({
        masterId: o.masterId, venueId: o.venueId, name, primaryPhone: row.phone,
        secondaryPhone: row.extraPhones[0] || undefined, email: f.email as string | undefined, cpf: f.cpf as string | undefined,
      });
      if (created) result.contactsCreated++;
      const owner = o.ownerOf(row.ownerValue);
      const closer = o.closerOf(row.closerValue);
      const linked = [
        ...row.linked.map(c => ({ id: generateUuid(), ...c, name: c.name || 'Sem nome' })),
        ...row.extraPhones.map((phone, n) => ({ id: generateUuid(), name: `${name} (telefone ${n + 2})`, phone, role: 'outro' })),
      ];
      const commitments = row.commitments.map(c => ({
        id: generateUuid(), ...c, durationMinutes: c.type === 'visit' ? 45 : 60, venueId: o.venueId,
        responsibleCollaboratorId: closer?.id, responsibleName: closer?.name, createdAt: new Date().toISOString(),
        ...(c.status === 'completed' ? { completedAt: `${c.date}T${c.time}:00-03:00` } : {}),
      }));
      const { debBirth, eventDate, ...fichaFields } = f;
      const custom = Object.fromEntries(Object.entries(row.custom).map(([k, v]) => [k, o.customValue(k, v)]));
      const lead = {
        ...Object.fromEntries(Object.entries(fichaFields).filter(([, v]) => v !== undefined)),
        masterId: o.masterId, code, commercialCode: generateBase36Code('LEAD', 8), name, phone: row.phone,
        venueId: o.venueId, funnelId: o.funnelId, stage: o.stageOf(row.stageValue), contactId: contact.id,
        eventDate: eventDate as string | undefined, debutanteBirthDate: debBirth as string | undefined,
        packageSold: f.interestService as string | undefined,
        debutanteName: row.linked.find(c => c.role === 'aniversariante')?.name,
        tags: row.tags, notes: row.notes || undefined, sourceName: (f.sourceName as string) || 'Importação CSV',
        sdrId: owner?.id, sdrName: owner?.name, assignedTo: owner?.name, closerId: closer?.id, closerName: closer?.name,
        contacts: linked.length ? linked : undefined, customFieldValues: custom,
        visitCommitment: commitments.find(c => c.type === 'visit'), tastingCommitment: commitments.find(c => c.type === 'tasting'),
        createdAt: row.createdAt, createdBy: o.userId, createdByName: o.userName, age: 15, group: 'Geral',
        isValidated: false, pointsGranted: 0,
      } as unknown as Partial<Lead>;
      const { error } = await supabase.from('leads').insert({ ...mapLeadToDatabase(lead), id, import_batch_id: result.batchId });
      if (error) throw new Error(error.message);
      result.created++;
      if (typeof f.hasCreditCard === 'boolean') {
        await contactService.setHasCreditCard(o.masterId, row.phone, f.hasCreditCard, o.venueId).catch(() => false);
      }
      // visita e degustação entram na agenda mesmo que o horário não exista nela: já aconteceram ou já estavam combinadas
      for (const c of commitments) {
        const { data: appt, error: apptError } = await supabase.from('appointments').insert({
          lead_id: id, lead_name: name, venue_id: o.venueId, target_type: 'lead', commitment_type: c.type,
          title: `${c.type === 'visit' ? 'Visita Comercial' : 'Degustação Gastronômica'} • ${name}`,
          category: c.type === 'visit' ? 'Visita Técnica / Apresentação' : 'Buffet & Degustação',
          date: c.date, time: c.time, status: c.status, pax: c.pax, location: o.venue.name || 'Casa de Festas', address: o.venue.address || null,
          responsible_collaborator_id: closer?.id || null, responsible_name: closer?.name || null, notes: 'Importado por arquivo.',
        }).select('id').single();
        if (apptError || !appt) {
          result.failed.push({ line: row.line, name, reason: `lead criado, mas a agenda recusou ${c.type === 'visit' ? 'a visita' : 'a degustação'}: ${apptError?.message || 'erro'}` });
          continue;
        }
        result.appointments++;
        const key = c.type === 'visit' ? 'visit_commitment' : 'tasting_commitment';
        await supabase.from('leads').update({ [key]: { ...c, appointmentId: appt.id } }).eq('id', id).eq('master_id', o.masterId);
      }
      await supabase.from('lead_activities').insert({
        id: generateUuid(), lead_id: id, type: 'creation', title: 'Lead importado por arquivo',
        text: `Importado de "${o.fileName}" por ${o.userName}.`, author_name: o.userName, author_id: o.userId, timestamp: new Date().toISOString(),
      });
    } catch (e) {
      result.failed.push({ line: row.line, name: row.name || row.phone, reason: e instanceof Error ? e.message : 'erro ao gravar' });
    }
    onProgress(i + 1);
  }
  return result;
}
