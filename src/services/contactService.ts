import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isUuid } from '../utils/uuid';
import type { Contact, ContactDependent, ContactListFilter, Lead, Contract, SupplierProfile } from '../types/admin';
import { whatsappMediaService } from './whatsappMediaService';
import { generateSearchTermVariants } from '../utils/searchUtils';

// Gerador client-side Base36 de alta capacidade para códigos alfanuméricos
export function generateBase36Code(prefix: string, length: number = 8): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${prefix}-${result}`;
}

export interface GetContactsParams {
  masterId: string;
  venueIds?: string[];
  search?: string;
  limit?: number;
  offset?: number;
  filter?: ContactListFilter;
  /** Ordem da lista */
  sort?: 'recent' | 'oldest' | 'az' | 'za';
  /** Cadastro entre (YYYY-MM-DD) */
  createdFrom?: string;
  createdTo?: string;
  /** Negócios cujos fornecedores/colaboradores o usuário pode ver (compartilhamento `suppliers`). */
  supplierVenueIds?: string[];
}

/** Fornecedor/colaborador só aparece se a unidade de origem estiver liberada; contato comum passa sempre. */
const PLAIN_OR_PROMOTED = 'and(is_supplier.not.is.true,is_collaborator.not.is.true),custom_fields->>promotedLead.eq.true';

function supplierVisibilityFilter(supplierVenueIds: string[]): string {
  const ids = supplierVenueIds.filter(isUuid);
  const plain = 'and(is_supplier.not.is.true,is_collaborator.not.is.true)';
  return ids.length > 0 ? `${plain},owner_venue_id.in.(${ids.join(',')})` : plain;
}

/**
 * Filtro `.or()` do PostgREST para a busca de contatos NO BANCO.
 * Nome, e-mail e código por texto; telefones e CPF pelas colunas só-dígitos (casam com ou sem máscara/DDI).
 * Retorna undefined quando não há termo.
 */
export function buildContactSearchFilter(search?: string): string | undefined {
  const raw = (search || '').trim();
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  const isPhoneOrNumericQuery = /^[\d\s()+\-.]+$/.test(raw) && digits.length >= 3;
  const parts: string[] = [];

  if (!isPhoneOrNumericQuery) {
    const variants = generateSearchTermVariants(raw);
    for (const v of variants) {
      parts.push(`name.ilike.%${v}%`, `email.ilike.%${v}%`, `code.ilike.%${v}%`);
    }
  }

  if (digits.length >= 3) {
    const phoneDigits = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
    parts.push(
      `primary_phone_digits.ilike.%${phoneDigits}%`,
      `secondary_phone_digits.ilike.%${phoneDigits}%`,
      `cpf_digits.ilike.%${digits}%`
    );
  }
  return parts.length > 0 ? parts.join(',') : undefined;
}

/** Parentesco inverso (A e X de B  =>  B e Y de A). Usado para gravar o vinculo familiar nos dois sentidos. */
export function reciprocalKinship(kinship: string): string {
  const k = (kinship || '').toLowerCase();
  if (k.includes('filh')) return 'Pai/Mãe';
  if (k.includes('pai') || k.includes('mãe') || k.includes('mae')) return 'Filho(a) / Debutante';
  if (k.includes('cônjuge') || k.includes('conjuge') || k.includes('noiv')) return 'Cônjuge / Noivo(a)';
  if (k.includes('irm')) return 'Irmão(ã)';
  return 'Familiar';
}

/** Lançado quando já existe contato com o mesmo telefone ou CPF no Master. Carrega o contato existente. */
export class ContactDuplicateError extends Error {
  existing: Contact | null;
  constructor(existing: Contact | null, message?: string) {
    super(message || (existing ? `Já cadastrado: ${existing.name}` : 'Já existe um contato com este telefone ou CPF.'));
    this.name = 'ContactDuplicateError';
    this.existing = existing;
  }
}

// ── Bases de contatos (compartilhamento entre unidades) ─────────────────────────────────────────
// Cada unidade pertence a uma base (grupo do recurso `contacts` em venue_share_membership). Telefone/CPF são
// únicos por base: a mesma pessoa em unidades isoladas são contatos diferentes, sem dados cruzados.
const contactBaseByVenue = new Map<string, string | null>();

/** Esquece o cache de bases (chamar após o Master mudar o compartilhamento). */
export function clearContactBaseCache(): void {
  contactBaseByVenue.clear();
}

/** Bases das unidades informadas. Vazio = compartilhamento ainda não migrado (mantém o comportamento por Master). */
export async function getContactBaseIds(venueIds: Array<string | null | undefined>): Promise<string[]> {
  const ids = Array.from(new Set(venueIds.filter((v): v is string => Boolean(v) && isUuid(v as string))));
  if (!isSupabaseConfigured || ids.length === 0) return [];
  const missing = ids.filter(id => !contactBaseByVenue.has(id));
  if (missing.length > 0) {
    // Função do banco (funciona também sem login: formulário público e app da debutante)
    const { data, error } = await supabase.rpc('contact_base_ids_for_venues', { p_venue_ids: missing });
    if (error) return [];
    missing.forEach(id => contactBaseByVenue.set(id, null));
    (data || []).forEach((r: any) => contactBaseByVenue.set(r.venue_id, r.group_id));
  }
  return Array.from(new Set(ids.map(id => contactBaseByVenue.get(id)).filter((b): b is string => Boolean(b))));
}

export const contactService = {
  /**
   * Busca lista paginada e filtrada de contatos respeitando estritamente o isolamento master_id
   */
  async getContacts({
    masterId,
    venueIds,
    search,
    limit = 50,
    offset = 0,
    filter = 'all',
    sort = 'recent',
    createdFrom,
    createdTo,
    supplierVenueIds,
  }: GetContactsParams): Promise<Contact[]> {
    if (!isSupabaseConfigured || !masterId) return [];

    try {
      let query = supabase
        .from('contacts')
        .select(filter === 'active_contract' ? '*, contracts!inner(id)' : '*')
        .eq('master_id', masterId)
        .is('deleted_at', null)
        .order(sort === 'az' || sort === 'za' ? 'name' : 'created_at', { ascending: sort === 'az' || sort === 'oldest' })
        .range(offset, offset + limit - 1);
      if (createdFrom) query = query.gte('created_at', `${createdFrom}T00:00:00`);
      if (createdTo) query = query.lte('created_at', `${createdTo}T23:59:59`);
      if (filter === 'supplier') query = query.eq('is_supplier', true);
      if (filter === 'collaborator') query = query.eq('is_collaborator', true);
      if (filter === 'extras') query = query.or('is_supplier.eq.true,is_collaborator.eq.true');
      // Quem virou fornecedor ou colaborador deixa de ser contato comum: só aparece nas visões de Fornecedores e Colaboradores
      // parceiro transformado em lead a mao volta a ser um contato comum
      if (filter !== 'supplier' && filter !== 'collaborator' && filter !== 'extras' && filter !== 'any') query = query.or(PLAIN_OR_PROMOTED);
      if (filter === 'active_contract') query = query.in('contracts.approval_status', ['approved']);

      // Busca no banco (nome, e-mail, código, telefones e CPF com ou sem máscara)
      const searchFilter = buildContactSearchFilter(search);
      if (searchFilter) query = query.or(searchFilter);

      // Filtro por unidade: bases de contatos das unidades (compartilhamento definido pelo Master)
      if (venueIds && venueIds.length > 0) {
        const baseIds = await getContactBaseIds(venueIds);
        if (baseIds.length > 0) {
          query = query.in('contact_base_id', baseIds);
          if (supplierVenueIds) query = query.or(supplierVisibilityFilter(supplierVenueIds));
        } else {
          const { data: accessRows } = await supabase
            .from('contact_venue_access')
            .select('contact_id')
            .eq('master_id', masterId)
            .in('venue_id', venueIds);

          const allowedContactIds = (accessRows || []).map(r => r.contact_id);
          if (allowedContactIds.length === 0) return [];

          query = query.in('id', allowedContactIds);
        }
      }

      const { data, error } = await query;
      if (error) {
        console.error('Erro ao buscar contatos:', error);
        return [];
      }

      return (data || []).map(mapRowToContact);
    } catch (err) {
      console.error('Exceção em contactService.getContacts:', err);
      return [];
    }
  },

  /** Ids (dentre os informados) que tem contrato ativo (aprovado): vira a tag "Contrato ativo" na lista. */
  async getActiveContractContactIds(masterId: string, contactIds: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    if (!isSupabaseConfigured || !masterId || contactIds.length === 0) return out;
    for (let i = 0; i < contactIds.length; i += 100) {
      const { data } = await supabase.from('contracts').select('contact_id').eq('master_id', masterId).eq('approval_status', 'approved').in('contact_id', contactIds.slice(i, i + 100));
      (data || []).forEach((r: any) => out.add(r.contact_id));
    }
    return out;
  },

  /** Marca ou desmarca o contato como fornecedor (e guarda a ficha). */
  async setSupplier(contactId: string, masterId: string, isSupplier: boolean, profile?: SupplierProfile): Promise<boolean> {
    if (!isSupabaseConfigured || !contactId || !masterId) return false;
    const patch: Record<string, any> = { is_supplier: isSupplier, updated_at: new Date().toISOString() };
    if (profile) patch.supplier_profile = profile;
    const { error } = await supabase.from('contacts').update(patch).eq('id', contactId).eq('master_id', masterId);
    if (error) { console.warn('[contactService.setSupplier]', error.message); return false; }
    return true;
  },

  /** Contatos marcados como fornecedor ou colaborador (para Mensagens Extras e Caixa de Entrada). */
  async getExtraContacts(masterId: string): Promise<Contact[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data } = await supabase
      .from('contacts')
      .select('*')
      .eq('master_id', masterId)
      .or('is_supplier.eq.true,is_collaborator.eq.true')
      .is('deleted_at', null)
      .limit(1500);
    return (data || []).map(mapRowToContact);
  },

  /** Alias mantido por compatibilidade: retorna fornecedores do Master. */
  async getSuppliers(masterId: string): Promise<Contact[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data } = await supabase.from('contacts').select('*').eq('master_id', masterId).eq('is_supplier', true).is('deleted_at', null).limit(1000);
    return (data || []).map(mapRowToContact);
  },

  /** Vincula ou atualiza o status de colaborador de um contato na base. */
  async setCollaborator(contactId: string, masterId: string, isCollaborator: boolean, collaboratorId?: string | null, profile?: SupplierProfile): Promise<boolean> {
    if (!isSupabaseConfigured || !contactId || !masterId) return false;
    const patch: Record<string, any> = { is_collaborator: isCollaborator, updated_at: new Date().toISOString() };
    if (collaboratorId !== undefined) patch.collaborator_id = collaboratorId;
    if (profile) patch.supplier_profile = profile;
    const { error } = await supabase.from('contacts').update(patch).eq('id', contactId).eq('master_id', masterId);
    if (error) { console.warn('[contactService.setCollaborator]', error.message); return false; }
    return true;
  },

  /**
   * Total REAL de contatos no banco (mesmos filtros do getContacts, sem paginação).
   * É este número que as telas mostram — nunca o tamanho da lista carregada.
   */
  async countContacts({
    masterId,
    venueIds,
    search,
    filter = 'all',
    createdFrom,
    createdTo,
    supplierVenueIds,
  }: { masterId: string; venueIds?: string[]; search?: string; filter?: ContactListFilter; createdFrom?: string; createdTo?: string; supplierVenueIds?: string[] }): Promise<number> {
    if (!isSupabaseConfigured || !masterId) return 0;

    try {
      let query = supabase
        .from('contacts')
        .select(filter === 'active_contract' ? 'id, contracts!inner(id)' : 'id', { count: 'exact', head: true })
        .eq('master_id', masterId)
        .is('deleted_at', null);
      if (createdFrom) query = query.gte('created_at', `${createdFrom}T00:00:00`);
      if (createdTo) query = query.lte('created_at', `${createdTo}T23:59:59`);
      if (filter === 'supplier') query = query.eq('is_supplier', true);
      if (filter === 'collaborator') query = query.eq('is_collaborator', true);
      if (filter === 'extras') query = query.or('is_supplier.eq.true,is_collaborator.eq.true');
      // Quem virou fornecedor ou colaborador deixa de ser contato comum: só aparece nas visões de Fornecedores e Colaboradores
      // parceiro transformado em lead a mao volta a ser um contato comum
      if (filter !== 'supplier' && filter !== 'collaborator' && filter !== 'extras' && filter !== 'any') query = query.or(PLAIN_OR_PROMOTED);
      if (filter === 'active_contract') query = query.in('contracts.approval_status', ['approved']);

      const searchFilter = buildContactSearchFilter(search);
      if (searchFilter) query = query.or(searchFilter);

      if (venueIds && venueIds.length > 0) {
        const baseIds = await getContactBaseIds(venueIds);
        if (baseIds.length > 0) {
          query = query.in('contact_base_id', baseIds);
          if (supplierVenueIds) query = query.or(supplierVisibilityFilter(supplierVenueIds));
        } else {
          const { data: accessRows } = await supabase
            .from('contact_venue_access')
            .select('contact_id')
            .eq('master_id', masterId)
            .in('venue_id', venueIds);
          const allowedContactIds = (accessRows || []).map(r => r.contact_id);
          if (allowedContactIds.length === 0) return 0;
          query = query.in('id', allowedContactIds);
        }
      }

      const { count, error } = await query;
      if (error) {
        console.error('Erro ao contar contatos:', error);
        return 0;
      }
      return count ?? 0;
    } catch (err) {
      console.error('Exceção em contactService.countContacts:', err);
      return 0;
    }
  },

  /**
   * Localiza contatos do Master pelos telefones informados, em lotes (sem o teto de 500 contatos da busca geral).
   * Casa por tolerância de telefone (nono dígito/DDI) com `isPhoneMatch`. Retorna mapa telefone(dígitos) -> contato.
   */
  async findByPhones(masterId: string, phones: string[], baseIds?: string[]): Promise<Map<string, Contact>> {
    const found = new Map<string, Contact>();
    if (!isSupabaseConfigured || !masterId || phones.length === 0) return found;
    const { isPhoneMatch } = await import('./leadService');
    const unique = Array.from(new Set(phones.map(p => p.replace(/\D/g, '')).filter(p => p.length >= 8)));

    for (let i = 0; i < unique.length; i += 20) {
      const chunk = unique.slice(i, i + 20);
      // Últimos 4 dígitos: robusto a máscaras como "(21) 99999-9999"; o casamento exato é refeito em memória
      const orFilter = chunk
        .flatMap(p => [`primary_phone.ilike.%${p.slice(-4)}%`, `secondary_phone.ilike.%${p.slice(-4)}%`])
        .join(',');
      let phoneQuery = supabase
        .from('contacts')
        .select('*')
        .eq('master_id', masterId)
        .is('deleted_at', null)
        .or(orFilter);
      if (baseIds && baseIds.length > 0) phoneQuery = phoneQuery.in('contact_base_id', baseIds);
      const { data, error } = await phoneQuery.limit(1000);
      if (error) { console.warn('findByPhones:', error.message); continue; }
      const contacts = (data || []).map(mapRowToContact);
      for (const phone of chunk) {
        const match = contacts.find(c => isPhoneMatch(phone, c.primaryPhone) || isPhoneMatch(phone, c.secondaryPhone));
        if (match) found.set(phone, match);
      }
    }
    return found;
  },

  /**
   * Obtém detalhes completos de um contato, incluindo dependentes e unidades
   */
  async getContactById(id: string, masterId: string): Promise<Contact | null> {
    if (!isSupabaseConfigured || !id || !masterId) return null;

    try {
      const { data, error } = await supabase
        .from('contacts')
        .select('*')
        .eq('id', id)
        .eq('master_id', masterId)
        .is('deleted_at', null)
        .maybeSingle();

      if (error || !data) {
        if (error) console.error('Erro ao buscar contato por ID:', error);
        return null;
      }

      const contact = mapRowToContact(data);

      // Carrega dependentes vinculados
      const { data: depRows } = await supabase
        .from('contact_dependents')
        .select(`
          id,
          master_id,
          parent_contact_id,
          dependent_contact_id,
          kinship,
          created_at,
          dependent_contact:contacts!contact_dependents_dependent_contact_id_fkey(*)
        `)
        .eq('parent_contact_id', id)
        .eq('master_id', masterId);

      if (depRows) {
        contact.dependents = depRows.map((r: any) => ({
          id: r.id,
          masterId: r.master_id,
          parentContactId: r.parent_contact_id,
          dependentContactId: r.dependent_contact_id,
          kinship: r.kinship,
          createdAt: r.created_at,
          dependentContact: r.dependent_contact ? mapRowToContact(r.dependent_contact) : undefined,
        }));
      }

      // Carrega unidades vinculadas
      const { data: venueRows } = await supabase
        .from('contact_venue_access')
        .select('venue_id')
        .eq('contact_id', id)
        .eq('master_id', masterId);

      if (venueRows) {
        contact.venueIds = venueRows.map(v => v.venue_id);
      }

      return contact;
    } catch (err) {
      console.error('Exceção em contactService.getContactById:', err);
      return null;
    }
  },

  /** "Tem cartao de credito?" fica no CONTATO (custom_fields.hasCreditCard), para valer em todos os contratos e leads da pessoa. */
  async getHasCreditCard(masterId: string, phone?: string | null, venueId?: string | null): Promise<{ contactId: string; value: boolean | null } | null> {
    const c = await this.findExisting(masterId, { phones: [phone], venueId });
    if (!c) return null;
    const v = (c.customFields || {}).hasCreditCard;
    return { contactId: c.id, value: typeof v === 'boolean' ? v : null };
  },

  /** Parceiro transformado em lead: volta a aparecer nos Contatos do comercial. Marca os contatos de parceiro com o telefone. */
  async markPromotedLead(masterId: string, phone: string): Promise<void> {
    const digits = (phone || '').replace(/\D/g, '');
    if (!isSupabaseConfigured || !masterId || digits.length < 8) return;
    const found = await this.findByPhones(masterId, [digits], []);
    const c = found.get(digits);
    if (!c) return;
    await supabase.from('contacts').update({ custom_fields: { ...(c.customFields || {}), promotedLead: 'true' } }).eq('id', c.id).eq('master_id', masterId);
  },

  /** Deixou de ser lead: o contato volta a ser só parceiro. */
  async unmarkPromotedLead(masterId: string, phone: string): Promise<void> {
    const digits = (phone || '').replace(/\D/g, '');
    if (!isSupabaseConfigured || !masterId || digits.length < 8) return;
    const c = (await this.findByPhones(masterId, [digits], [])).get(digits);
    if (!c) return;
    const fields: Record<string, any> = { ...(c.customFields || {}) };
    delete fields.promotedLead;
    await supabase.from('contacts').update({ custom_fields: fields }).eq('id', c.id).eq('master_id', masterId);
  },

  /** value null = "nao informado" (remove a marca do contato). */
  async setHasCreditCard(masterId: string, phone: string | null | undefined, value: boolean | null, venueId?: string | null): Promise<boolean> {
    const c = await this.findExisting(masterId, { phones: [phone], venueId });
    if (!c) return false;
    const fields: Record<string, any> = { ...(c.customFields || {}) };
    if (value === null) delete fields.hasCreditCard; else fields.hasCreditCard = value;
    const updated = await this.updateContact(c.id, masterId, { customFields: fields });
    return Boolean(updated);
  },

  /**
   * Procura contato existente por telefone (principal/secundário, com tolerância) e/ou CPF.
   * Com `venueId`, procura SÓ na base de contatos da unidade (unidades isoladas nunca enxergam umas às outras).
   */
  async findExisting(masterId: string, ref: { phones?: Array<string | null | undefined>; cpf?: string | null; venueId?: string | null }): Promise<Contact | null> {
    if (!isSupabaseConfigured || !masterId) return null;
    const baseIds = ref.venueId ? await getContactBaseIds([ref.venueId]) : [];
    const phones = (ref.phones || []).map(p => (p || '').replace(/\D/g, '')).filter(p => p.length >= 8);
    if (phones.length) {
      const map = await this.findByPhones(masterId, phones, baseIds);
      for (const p of phones) { const c = map.get(p); if (c) return c; }
    }
    const cpfDigits = (ref.cpf || '').replace(/\D/g, '');
    if (cpfDigits.length === 11) {
      let cpfQuery = supabase
        .from('contacts').select('*')
        .eq('master_id', masterId).is('deleted_at', null).eq('cpf_digits', cpfDigits);
      if (baseIds.length > 0) cpfQuery = cpfQuery.in('contact_base_id', baseIds);
      const { data } = await cpfQuery.limit(1).maybeSingle();
      if (data) return mapRowToContact(data);
    }
    return null;
  },

  /**
   * ÚNICA porta de entrada para criar contato: devolve o existente (completando só campos vazios) ou cria.
   */
  async findOrCreateContact(
    data: Partial<Contact> & { masterId: string; venueId?: string }
  ): Promise<{ contact: Contact; created: boolean }> {
    const existing = await this.findExisting(data.masterId, { phones: [data.primaryPhone, data.secondaryPhone], cpf: data.cpf, venueId: data.venueId });
    if (existing) {
      const fill: Partial<Contact> = {};
      if (!existing.email && data.email?.trim()) fill.email = data.email.trim();
      if (!existing.cpf && data.cpf?.trim()) fill.cpf = data.cpf.trim();
      if (!existing.secondaryPhone && data.secondaryPhone?.trim()) fill.secondaryPhone = data.secondaryPhone.trim();
      let contact = existing;
      if (Object.keys(fill).length) {
        try { contact = (await this.updateContact(existing.id, data.masterId, fill)) || existing; } catch { /* mantém o existente */ }
      }
      if (data.venueId && isUuid(data.venueId)) {
        await supabase.from('contact_venue_access')
          .upsert({ master_id: data.masterId, contact_id: contact.id, venue_id: data.venueId }, { onConflict: 'contact_id,venue_id' });
      }
      return { contact, created: false };
    }
    try {
      const created = await this.createContact(data);
      if (!created) throw new Error('Falha ao salvar contato.');
      return { contact: created, created: true };
    } catch (err) {
      // Corrida: outro cadastro criou entre a checagem e o insert
      if (err instanceof ContactDuplicateError && err.existing) return { contact: err.existing, created: false };
      throw err;
    }
  },

  /**
   * Cria um novo contato na Central de Contatos. Recusa duplicado (telefone/CPF) com ContactDuplicateError.
   */
  async createContact(
    data: Partial<Contact> & { masterId: string; venueId?: string }
  ): Promise<Contact | null> {
    if (!isSupabaseConfigured || !data.masterId || !data.name || !data.primaryPhone) {
      throw new Error('Nome, telefone principal e masterId são obrigatórios para criar um contato.');
    }

    try {
      // Todo contato pertence a uma unidade (base de contatos). Sem unidade o banco recusa.
      if (!data.venueId || !isUuid(data.venueId)) {
        throw new Error('Escolha o negócio do contato: todo contato pertence a um negócio.');
      }
      const dup = await this.findExisting(data.masterId, { phones: [data.primaryPhone, data.secondaryPhone], cpf: data.cpf, venueId: data.venueId });
      if (dup) throw new ContactDuplicateError(dup);
      const [contactBaseId] = await getContactBaseIds([data.venueId]);

      const code = data.code || generateBase36Code('CONT', 8);
      const payload: Record<string, any> = {
        master_id: data.masterId,
        code,
        name: data.name.trim(),
        nickname: data.nickname?.trim() || null,
        primary_phone: data.primaryPhone.trim(),
        secondary_phone: data.secondaryPhone?.trim() || null,
        email: data.email?.trim() || null,
        cpf: data.cpf?.trim() || null,
        rg: data.rg?.trim() || null,
        birth_date: data.birthDate || null,
        profile_picture_url: data.profilePictureUrl || null,
        postal_code: data.postalCode || null,
        street: data.street || null,
        number: data.number || null,
        complement: data.complement || null,
        neighborhood: data.neighborhood || null,
        city: data.city || null,
        state: data.state || null,
        relationship_role: data.relationshipRole || 'Titular',
        notes: data.notes || null,
        custom_fields: data.customFields || {},
        owner_venue_id: data.venueId,
        ...(contactBaseId ? { contact_base_id: contactBaseId } : {}),
      };

      const { data: created, error } = await supabase
        .from('contacts')
        .insert(payload)
        .select()
        .single();

      if (error?.code === '23505') {
        const again = await this.findExisting(data.masterId, { phones: [data.primaryPhone, data.secondaryPhone], cpf: data.cpf, venueId: data.venueId });
        throw new ContactDuplicateError(again);
      }
      if (error || !created) {
        console.error('Erro ao criar contato:', error);
        throw new Error(error?.message || 'Falha ao salvar contato.');
      }

      // Vincula à unidade de origem se informada
      if (data.venueId && isUuid(data.venueId)) {
        await supabase
          .from('contact_venue_access')
          .insert({
            master_id: data.masterId,
            contact_id: created.id,
            venue_id: data.venueId,
          })
          .maybeSingle();
      }

      return mapRowToContact(created);
    } catch (err: any) {
      console.error('Exceção em contactService.createContact:', err);
      throw err;
    }
  },

  /**
   * Atualiza dados cadastrais de um contato existente
   */
  async updateContact(
    id: string,
    masterId: string,
    updates: Partial<Contact>
  ): Promise<Contact | null> {
    if (!isSupabaseConfigured || !id || !masterId) return null;

    try {
      const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };

      if (updates.name !== undefined) payload.name = updates.name.trim();
      if (updates.nickname !== undefined) payload.nickname = updates.nickname?.trim() || null;
      if (updates.primaryPhone !== undefined) payload.primary_phone = updates.primaryPhone.trim();
      if (updates.secondaryPhone !== undefined) payload.secondary_phone = updates.secondaryPhone?.trim() || null;
      if (updates.email !== undefined) payload.email = updates.email?.trim() || null;
      if (updates.cpf !== undefined) payload.cpf = updates.cpf?.trim() || null;
      if (updates.rg !== undefined) payload.rg = updates.rg?.trim() || null;
      if (updates.birthDate !== undefined) payload.birth_date = updates.birthDate || null;
      if (updates.profilePictureUrl !== undefined) payload.profile_picture_url = updates.profilePictureUrl || null;
      if (updates.postalCode !== undefined) payload.postal_code = updates.postalCode || null;
      if (updates.street !== undefined) payload.street = updates.street || null;
      if (updates.number !== undefined) payload.number = updates.number || null;
      if (updates.complement !== undefined) payload.complement = updates.complement || null;
      if (updates.neighborhood !== undefined) payload.neighborhood = updates.neighborhood || null;
      if (updates.city !== undefined) payload.city = updates.city || null;
      if (updates.state !== undefined) payload.state = updates.state || null;
      if (updates.relationshipRole !== undefined) payload.relationship_role = updates.relationshipRole || null;
      if (updates.notes !== undefined) payload.notes = updates.notes || null;
      if (updates.customFields !== undefined) payload.custom_fields = updates.customFields;

      const { data, error } = await supabase
        .from('contacts')
        .update(payload)
        .eq('id', id)
        .eq('master_id', masterId)
        .select()
        .single();

      if (error || !data) {
        console.error('Erro ao atualizar contato:', error);
        return null;
      }

      return mapRowToContact(data);
    } catch (err) {
      console.error('Exceção em contactService.updateContact:', err);
      return null;
    }
  },

  /**
   * Exclusão com proteção rígida de ativos:
   * Bloqueia a exclusão se houver leads ativos ou contratos vigentes vinculados ao contato.
   */
  async deleteContact(id: string, masterId: string): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured || !id || !masterId) {
      return { success: false, message: 'Parâmetros inválidos.' };
    }

    try {
      // 1. Verifica Leads ativos vinculados
      const { count: leadsCount, error: errLeads } = await supabase
        .from('leads')
        .select('*', { count: 'exact', head: true })
        .eq('contact_id', id)
        .eq('master_id', masterId)
        .neq('is_archived', true);

      if (errLeads) {
        console.error('Erro ao verificar leads do contato:', errLeads);
      }

      // 2. Verifica Contratos ativos vinculados
      const { count: contractsCount, error: errContracts } = await supabase
        .from('contracts')
        .select('*', { count: 'exact', head: true })
        .eq('contact_id', id)
        .eq('master_id', masterId)
        .neq('approval_status', 'canceled');

      if (errContracts) {
        console.error('Erro ao verificar contratos do contato:', errContracts);
      }

      const activeLeads = leadsCount || 0;
      const activeContracts = contractsCount || 0;

      // Bloqueio de segurança se houver ativos vigentes
      if (activeLeads > 0 || activeContracts > 0) {
        return {
          success: false,
          message: `Não é possível excluir este contato: existem ativos vigentes vinculados (${activeLeads} lead(s) em funil comercial e ${activeContracts} contrato(s)). Encerre ou arquive os ativos antes de prosseguir.`,
        };
      }

      // Busca o code do contato para o cascade do avatar no R2
      const { data: contactData } = await supabase
        .from('contacts')
        .select('code')
        .eq('id', id)
        .eq('master_id', masterId)
        .single();

      // Exclusão lógica segura
      const { error } = await supabase
        .from('contacts')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id)
        .eq('master_id', masterId);

      if (error) {
        return { success: false, message: error.message };
      }

      // Cascade: remove avatar do R2 (falha silenciosa — foto órfã não é crítico)
      if (contactData?.code) {
        whatsappMediaService.deleteContactAvatar(masterId, contactData.code).catch(() => { });
      }

      return { success: true };
    } catch (err: any) {
      console.error('Exceção em contactService.deleteContact:', err);
      return { success: false, message: err.message || 'Erro inesperado ao excluir contato.' };
    }
  },

  /**
   * Obtém os ativos vinculados ao contato (Leads e Contratos) para visão 360 na ficha.
   * Regra F5: Contratos onde o contato é titular OU onde é familiar/dependente (mãe, pai, debutante)
   * aparecem como ativo oficial do contato!
   */
  async getContactAssets(
    contactId: string,
    masterId: string
  ): Promise<{ leads: Lead[]; contracts: Contract[] }> {
    if (!isSupabaseConfigured || !contactId || !masterId) {
      return { leads: [], contracts: [] };
    }

    try {
      // 1. Busca contatos da família (dependentes e titulares vinculados)
      const { data: familyDeps } = await supabase
        .from('contact_dependents')
        .select('parent_contact_id, dependent_contact_id, kinship')
        .eq('master_id', masterId)
        .or(`parent_contact_id.eq.${contactId},dependent_contact_id.eq.${contactId}`);

      const relatedContactIds = new Set<string>([contactId]);
      const kinshipMap = new Map<string, string>();

      (familyDeps || []).forEach(d => {
        if (d.parent_contact_id === contactId && d.dependent_contact_id) {
          relatedContactIds.add(d.dependent_contact_id);
          kinshipMap.set(d.dependent_contact_id, d.kinship || 'Familiar');
        } else if (d.dependent_contact_id === contactId && d.parent_contact_id) {
          relatedContactIds.add(d.parent_contact_id);
          kinshipMap.set(d.parent_contact_id, d.kinship || 'Familiar');
        }
      });

      const allContactIds = Array.from(relatedContactIds);

      // 2. Busca leads vinculados diretamente ao contato
      const leadsRes = await supabase
        .from('leads')
        .select('*')
        .eq('contact_id', contactId)
        .eq('master_id', masterId)
        .order('created_at', { ascending: false });

      // 3. Busca contratos onde ele é titular OU familiar em contact_dependents
      let contractsQuery = supabase
        .from('contracts')
        .select('*')
        .eq('master_id', masterId)
        .order('created_at', { ascending: false });

      if (allContactIds.length > 1) {
        contractsQuery = contractsQuery.in('contact_id', allContactIds);
      } else {
        contractsQuery = contractsQuery.eq('contact_id', contactId);
      }

      const { data: contractsData } = await contractsQuery;

      const leads: Lead[] = (leadsRes.data || []).map((r: any) => ({
        id: r.id,
        masterId: r.master_id,
        code: r.code,
        commercialCode: r.commercial_code,
        contactId: r.contact_id,
        name: r.name,
        phone: r.phone,
        email: r.email,
        venueId: r.venue_id,
        venueName: r.venue_name,
        funnelId: r.funnel_id,
        stage: r.stage,
        dealValue: r.deal_value ? Number(r.deal_value) : undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        debutanteId: r.debutante_id,
        debutanteName: r.debutante_name,
        debutanteSlug: r.debutante_slug,
        age: r.age || 15,
        group: r.group || '',
        isValidated: r.is_validated ?? false,
        pointsGranted: r.points_granted || 0,
        participants: [],
        tasks: [],
        activities: [],
      }));

      const contracts: Contract[] = (contractsData || []).map((r: any) => {
        const isSelfTitular = r.contact_id === contactId;
        const kin = !isSelfTitular ? kinshipMap.get(r.contact_id) : undefined;
        return {
          id: r.id,
          masterId: r.master_id,
          contractCode: r.contract_code,
          contactId: r.contact_id,
          originLeadId: r.origin_lead_id,
          originFunnelId: r.origin_funnel_id,
          venueId: r.venue_id,
          eventType: r.event_type,
          eventTitle: r.event_title,
          contractTitle: r.contract_title || (kin ? `${r.contract_title || 'Contrato'} (${kin})` : undefined),
          eventDate: r.event_date,
          eventTime: r.event_time,
          guestCount: r.guest_count,
          packageName: r.package_name,
          clientSnapshot: r.client_snapshot || {},
          commercialFieldsSnapshot: r.commercial_fields_snapshot || {},
          totalAmount: Number(r.total_amount || 0),
          paymentTerms: r.payment_terms,
          sdrId: r.sdr_id,
          sdrName: r.sdr_name || '',
          closerId: r.closer_id,
          closerName: r.closer_name || '',
          approvalStatus: r.approval_status,
          submittedBy: r.submitted_by,
          submittedAt: r.submitted_at,
          approvedBy: r.approved_by,
          approvedByName: r.approved_by_name,
          approvedByRole: r.approved_by_role,
          approvedAt: r.approved_at,
          rejectionReason: r.rejection_reason,
          targetPosSaleFunnelIds: r.target_pos_sale_funnel_ids || [],
          debutanteId: r.debutante_id,
          debutanteSlug: r.debutante_slug,
          handoverNotes: r.handover_notes,
          contractFileUrl: r.contract_file_url,
          attachments: r.attachments || [],
          notes: r.notes,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });

      return { leads, contracts };
    } catch (err) {
      console.error('Exceção em getContactAssets:', err);
      return { leads: [], contracts: [] };
    }
  },

  /**
   * Vincula um dependente a um contato titular
   */
  async addContactDependent(params: {
    masterId: string;
    parentContactId: string;
    dependentContactId: string;
    kinship: string;
  }): Promise<ContactDependent | null> {
    if (!isSupabaseConfigured || !params.masterId) return null;

    try {
      const { data, error } = await supabase
        .from('contact_dependents')
        .insert({
          master_id: params.masterId,
          parent_contact_id: params.parentContactId,
          dependent_contact_id: params.dependentContactId,
          kinship: params.kinship.trim(),
        })
        .select()
        .single();

      if (error || !data) {
        console.error('Erro ao adicionar dependente:', error);
        return null;
      }

      return {
        id: data.id,
        masterId: data.master_id,
        parentContactId: data.parent_contact_id,
        dependentContactId: data.dependent_contact_id,
        kinship: data.kinship,
        createdAt: data.created_at,
      };
    } catch (err) {
      console.error('Exceção em addContactDependent:', err);
      return null;
    }
  },

  /**
   * Cadastra alguem do grupo familiar de um contato.
   * - Se a pessoa ja existe nos contatos (telefone ou CPF, dentro do mesmo Master), reconhece e reaproveita; senao cria o contato.
   * - O vinculo e gravado nos DOIS sentidos: A entra no grupo familiar de B e B entra no de A.
   * Idempotente: repetir nao duplica.
   */
  async linkFamilyMember(params: {
    masterId: string;
    parentContactId: string;
    name: string;
    phone?: string;
    cpf?: string;
    email?: string;
    birthDate?: string;
    notes?: string;
    kinship: string;
    venueId?: string;
    /** Telefone provisorio quando a pessoa ainda nao tem numero proprio. */
    fallbackPhone?: string;
  }): Promise<{ contact: Contact; created: boolean; dependent: ContactDependent | null } | null> {
    if (!isSupabaseConfigured || !params.masterId || !params.parentContactId || !params.name.trim()) return null;
    try {
      // Familiar pertence à mesma unidade do contato principal quando a tela não informa
      if (!params.venueId) {
        const { data: parentRow } = await supabase
          .from('contacts').select('owner_venue_id').eq('id', params.parentContactId).eq('master_id', params.masterId).maybeSingle();
        if (parentRow?.owner_venue_id) params = { ...params, venueId: parentRow.owner_venue_id };
      }
      const familyBaseIds = await getContactBaseIds([params.venueId]);
      const digits = (params.phone || '').replace(/\D/g, '');
      let contact: Contact | null = null;

      if (digits.length >= 8) {
        const found = await this.findByPhones(params.masterId, [digits], familyBaseIds);
        contact = found.get(digits) || Array.from(found.values())[0] || null;
      }
      const cpfRaw = (params.cpf || '').trim();
      if (!contact && cpfRaw) {
        const cpfDigits = cpfRaw.replace(/\D/g, '');
        const variants = Array.from(new Set([cpfRaw, cpfDigits].filter(Boolean)));
        let familyCpfQuery = supabase
          .from('contacts').select('*').eq('master_id', params.masterId).is('deleted_at', null).in('cpf', variants);
        if (familyBaseIds.length > 0) familyCpfQuery = familyCpfQuery.in('contact_base_id', familyBaseIds);
        const { data } = await familyCpfQuery.limit(1);
        if (data && data.length > 0) contact = mapRowToContact(data[0]);
      }

      let created = false;
      if (!contact) {
        const primaryPhone = digits.length >= 8 ? digits : (params.fallbackPhone || '');
        if (!primaryPhone) return null;
        const res = await this.findOrCreateContact({
          masterId: params.masterId,
          name: params.name.trim(),
          primaryPhone,
          email: params.email,
          cpf: cpfRaw || undefined,
          birthDate: params.birthDate || undefined,
          relationshipRole: params.kinship,
          notes: params.notes,
          venueId: params.venueId,
        });
        contact = res.contact;
        created = res.created;
      }
      if (!contact) return null;
      if (contact.id === params.parentContactId) {
        // É a própria pessoa (titular/contratante): não cria vínculo de dependente consigo mesma
        return { contact, created, dependent: null };
      }

      // Valida se o parentContactId existe na tabela contacts para evitar violação de FK 23503
      const { data: parentCheck } = await supabase.from('contacts').select('id').eq('id', params.parentContactId).maybeSingle();
      if (!parentCheck) {
        console.warn(`[contactService.linkFamilyMember] Contato pai ${params.parentContactId} não existe em contacts. Retornando contato criado sem dependente.`);
        return { contact, created, dependent: null };
      }

      const { error } = await supabase.from('contact_dependents').upsert([
        { master_id: params.masterId, parent_contact_id: params.parentContactId, dependent_contact_id: contact.id, kinship: params.kinship.trim() },
        { master_id: params.masterId, parent_contact_id: contact.id, dependent_contact_id: params.parentContactId, kinship: reciprocalKinship(params.kinship) },
      ], { onConflict: 'parent_contact_id,dependent_contact_id', ignoreDuplicates: true });
      if (error) {
        console.error('Erro ao vincular grupo familiar:', error);
        return null;
      }

      const { data: row } = await supabase
        .from('contact_dependents').select('*').eq('master_id', params.masterId)
        .eq('parent_contact_id', params.parentContactId).eq('dependent_contact_id', contact.id).maybeSingle();
      const dependent: ContactDependent | null = row ? {
        id: row.id, masterId: row.master_id, parentContactId: row.parent_contact_id,
        dependentContactId: row.dependent_contact_id, kinship: row.kinship, createdAt: row.created_at, dependentContact: contact,
      } : null;
      return { contact, created, dependent };
    } catch (err) {
      console.error('Exceção em linkFamilyMember:', err);
      return null;
    }
  },

  /**
   * Remove vínculo de dependente
   */
  async removeContactDependent(id: string, masterId: string): Promise<boolean> {
    if (!isSupabaseConfigured || !id || !masterId) return false;

    try {
      const { error } = await supabase
        .from('contact_dependents')
        .delete()
        .eq('id', id)
        .eq('master_id', masterId);

      return !error;
    } catch (err) {
      console.error('Exceção em removeContactDependent:', err);
      return false;
    }
  },

  /**
   * Helper compartilhado: verifica se existem contratos ativos e apaga definitivamente
   * os ativos comerciais (leads), tarefas vinculadas (admin_tasks) e clientes sem contrato.
   * Fornecedor e Colaborador NÃO podem manter ativos comerciais (nem em cancelado).
   */
  async checkExtraRoleEligibility(params: {
    masterId: string;
    contactId?: string | null;
    phone?: string | null;
  }): Promise<{ eligible: boolean; reason?: string }> {
    if (!isSupabaseConfigured || !params.masterId) return { eligible: true };
    try {
      let contactId = params.contactId || null;
      const digits = (params.phone || '').replace(/\D/g, '');
      const last8 = digits.length >= 8 ? digits.slice(-8) : '';

      if (!contactId && last8) {
        const { data: ct } = await supabase
          .from('contacts')
          .select('id')
          .eq('master_id', params.masterId)
          .or(`primary_phone_digits.ilike.%${last8}%,secondary_phone_digits.ilike.%${last8}%`)
          .limit(1)
          .maybeSingle();
        if (ct?.id) contactId = ct.id;
      }

      if (contactId) {
        const { data: ctContracts } = await supabase
          .from('contracts')
          .select('id')
          .eq('master_id', params.masterId)
          .eq('contact_id', contactId)
          .not('approval_status', 'in', '(canceled,cancelled)')
          .limit(1);
        if (ctContracts && ctContracts.length > 0) {
          return { eligible: false, reason: 'Contato possui contrato vinculado.' };
        }
      }

      // Verifica propostas ativas vinculadas ao contato ou leads com o mesmo telefone
      const leadIdsForCheck = new Set<string>();
      if (contactId) {
        const { data: cLeads } = await supabase
          .from('leads')
          .select('id')
          .eq('master_id', params.masterId)
          .eq('contact_id', contactId);
        (cLeads || []).forEach((r: any) => { if (r.id) leadIdsForCheck.add(r.id); });
      }
      if (last8) {
        const { data: pLeads } = await supabase
          .from('leads')
          .select('id')
          .eq('master_id', params.masterId)
          .ilike('phone', `%${last8}%`);
        (pLeads || []).forEach((r: any) => { if (r.id) leadIdsForCheck.add(r.id); });
      }

      if (contactId) {
        const { data: ctProps } = await supabase
          .from('proposals')
          .select('id')
          .eq('master_id', params.masterId)
          .eq('contact_id', contactId)
          .eq('status', 'active')
          .limit(1);
        if (ctProps && ctProps.length > 0) {
          return { eligible: false, reason: 'Contato possui proposta ativa.' };
        }
      }

      const lIds = Array.from(leadIdsForCheck);
      if (lIds.length > 0) {
        const { data: lProps } = await supabase
          .from('proposals')
          .select('id')
          .eq('master_id', params.masterId)
          .in('lead_id', lIds)
          .eq('status', 'active')
          .limit(1);
        if (lProps && lProps.length > 0) {
          return { eligible: false, reason: 'Contato possui proposta ativa em funil.' };
        }
      }

      return { eligible: true };
    } catch {
      return { eligible: true };
    }
  },

  async _purgeAssetsForExtraRole(params: {
    contactId: string;
    masterId: string;
    leadId?: string;
    clientId?: string;
  }): Promise<{ ok: boolean; message?: string; deletedLeadIds: string[]; deletedClientIds: string[] }> {
    const { data: ctRow } = await supabase
      .from('contacts')
      .select('primary_phone_digits')
      .eq('id', params.contactId)
      .eq('master_id', params.masterId)
      .maybeSingle();

    const elig = await this.checkExtraRoleEligibility({
      masterId: params.masterId,
      contactId: params.contactId,
      phone: ctRow?.primary_phone_digits,
    });
    if (!elig.eligible) {
      return {
        ok: false,
        message: elig.reason ? `Por regra do sistema, não pode ser convertido: ${elig.reason}` : 'Por regra do sistema, quem tem contrato ou proposta ativa não pode ser convertido.',
        deletedLeadIds: [],
        deletedClientIds: [],
      };
    }

    if (params.clientId && isUuid(params.clientId)) {
      const { data: clContracts } = await supabase
        .from('contracts')
        .select('id')
        .eq('master_id', params.masterId)
        .eq('client_id', params.clientId)
        .not('approval_status', 'in', '(canceled,cancelled)')
        .limit(1);

      if (clContracts && clContracts.length > 0) {
        return {
          ok: false,
          message: 'Por regra do sistema, quem tem contrato não pode ser convertido.',
          deletedLeadIds: [],
          deletedClientIds: [],
        };
      }
    }

    // Localiza todos os leads vinculados ao contato (por leadId, contact_id ou telefone)
    const leadIdSet = new Set<string>();
    if (params.leadId && isUuid(params.leadId)) leadIdSet.add(params.leadId);
    const { data: linkedLeads } = await supabase
      .from('leads')
      .select('id')
      .eq('master_id', params.masterId)
      .eq('contact_id', params.contactId);
    (linkedLeads || []).forEach((r: any) => { if (r.id) leadIdSet.add(r.id); });

    const last8 = (ctRow?.primary_phone_digits || '').replace(/\D/g, '').slice(-8);
    if (last8.length >= 8) {
      const { data: phoneLeads } = await supabase
        .from('leads')
        .select('id')
        .eq('master_id', params.masterId)
        .ilike('phone', `%${last8}%`);
      (phoneLeads || []).forEach((r: any) => { if (r.id) leadIdSet.add(r.id); });
    }

    const deletedLeadIds = Array.from(leadIdSet);
    if (deletedLeadIds.length > 0) {
      await supabase.from('admin_tasks').delete().eq('master_id', params.masterId).in('lead_id', deletedLeadIds);
      await supabase.from('appointments').delete().in('lead_id', deletedLeadIds);
      await supabase.from('leads').delete().eq('master_id', params.masterId).in('id', deletedLeadIds);
    }

    // Apaga cliente sem contrato correspondente (e as tarefas/compromissos dele, ligados por debutante_id)
    let clientIds: string[] = [];
    if (params.clientId && isUuid(params.clientId)) {
      clientIds = [params.clientId];
    } else {
      const { data: migrated } = await supabase.from('clients').select('id').eq('migrated_to_contact_id', params.contactId).eq('master_id', params.masterId);
      clientIds = (migrated || []).map((r: any) => r.id).filter(Boolean);
    }
    if (clientIds.length > 0) {
      await supabase.from('admin_tasks').delete().eq('master_id', params.masterId).in('debutante_id', clientIds);
      await supabase.from('appointments').delete().in('debutante_id', clientIds);
      await supabase.from('clients').delete().in('id', clientIds).eq('master_id', params.masterId);
    }

    return { ok: true, deletedLeadIds, deletedClientIds: clientIds };
  },

  /**
   * Converte um contato (lead ou cliente sem contratos conectados) em Fornecedor.
   * Apaga definitivamente os ativos (leads/clientes sem contrato) e suas tarefas vinculadas.
   */
  async convertToSupplier(params: {
    contactId: string;
    masterId: string;
    leadId?: string;
    clientId?: string;
    category?: string;
    serviceType?: string;
    notes?: string;
  }): Promise<{ success: boolean; message?: string; deletedLeadIds?: string[]; deletedClientIds?: string[] }> {
    if (!isSupabaseConfigured || !params.masterId || !params.contactId) {
      return { success: false, message: 'Parâmetros inválidos.' };
    }

    try {
      const purge = await this._purgeAssetsForExtraRole(params);
      if (!purge.ok) return { success: false, message: purge.message };

      const { error: ctErr } = await supabase
        .from('contacts')
        .update({
          is_supplier: true,
          supplier_profile: {
            category: params.category || params.serviceType || 'Geral',
            serviceType: params.serviceType || params.category || 'Geral',
            converted_at: new Date().toISOString(),
            notes: params.notes || 'Convertido para Fornecedor',
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.contactId)
        .eq('master_id', params.masterId);

      if (ctErr) {
        console.error('Erro ao marcar contato como fornecedor:', ctErr);
        return { success: false, message: 'Erro ao atualizar contato para fornecedor.' };
      }

      return { success: true, deletedLeadIds: purge.deletedLeadIds, deletedClientIds: purge.deletedClientIds };
    } catch (err: any) {
      console.error('Exceção ao converter contato em fornecedor:', err);
      return { success: false, message: err?.message || 'Falha ao converter em fornecedor.' };
    }
  },

  /**
   * Converte um contato em Colaborador (e opcionalmente vincula a um funcionário da base).
   * Apaga definitivamente os ativos (leads/clientes sem contrato) e suas tarefas vinculadas.
   */
  async convertToCollaborator(params: {
    contactId: string;
    masterId: string;
    leadId?: string;
    clientId?: string;
    collaboratorId?: string | null;
    serviceType?: string;
    notes?: string;
  }): Promise<{ success: boolean; message?: string; deletedLeadIds?: string[]; deletedClientIds?: string[] }> {
    if (!isSupabaseConfigured || !params.masterId || !params.contactId) {
      return { success: false, message: 'Parâmetros inválidos.' };
    }

    try {
      const purge = await this._purgeAssetsForExtraRole(params);
      if (!purge.ok) return { success: false, message: purge.message };

      const { error: ctErr } = await supabase
        .from('contacts')
        .update({
          is_collaborator: true,
          collaborator_id: params.collaboratorId || null,
          supplier_profile: {
            category: params.serviceType || 'Equipe / Colaborador',
            serviceType: params.serviceType || 'Equipe / Colaborador',
            converted_at: new Date().toISOString(),
            notes: params.notes || 'Convertido para Colaborador',
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.contactId)
        .eq('master_id', params.masterId);

      if (ctErr) {
        console.error('Erro ao marcar contato como colaborador:', ctErr);
        return { success: false, message: 'Erro ao atualizar contato para colaborador.' };
      }

      return { success: true, deletedLeadIds: purge.deletedLeadIds, deletedClientIds: purge.deletedClientIds };
    } catch (err: any) {
      console.error('Exceção ao converter contato em colaborador:', err);
      return { success: false, message: err?.message || 'Falha ao converter em colaborador.' };
    }
  },
};

function mapRowToContact(row: any): Contact {
  return {
    id: row.id,
    masterId: row.master_id,
    code: row.code,
    contactBaseId: row.contact_base_id ?? null,
    ownerVenueId: row.owner_venue_id ?? null,
    name: row.name,
    nickname: row.nickname,
    primaryPhone: row.primary_phone,
    secondaryPhone: row.secondary_phone,
    email: row.email,
    cpf: row.cpf,
    rg: row.rg,
    birthDate: row.birth_date,
    profilePictureUrl: row.profile_picture_url,
    postalCode: row.postal_code,
    street: row.street,
    number: row.number,
    complement: row.complement,
    neighborhood: row.neighborhood,
    city: row.city,
    state: row.state,
    familyGroupId: row.family_group_id,
    relationshipRole: row.relationship_role || 'Titular',
    notes: row.notes,
    customFields: row.custom_fields || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    isSupplier: Boolean(row.is_supplier),
    isCollaborator: Boolean(row.is_collaborator),
    collaboratorId: row.collaborator_id || null,
    supplierProfile: row.supplier_profile || {},
  };
}
