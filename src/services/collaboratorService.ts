import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { Collaborator } from '../types/admin';

/** Ficha do banco -> Collaborator (setores, departamento e cargos também vêm de `permissions`). */
export const mapCollaboratorRow = (row: any): Collaborator => {
  const rawPerms: string[] = Array.isArray(row.permissions) ? row.permissions : [];
  const jobTitlePerm = rawPerms.find(p => p.startsWith('job_title:'));
  const resolvedJobTitle = row.custom_job_title || row.job_title || (jobTitlePerm ? decodeURIComponent(jobTitlePerm.replace('job_title:', '')) : undefined);
  const deptPerm = rawPerms.find(p => p.startsWith('dept:'))?.replace('dept:', '');
  const sectorPerms = rawPerms.filter(p => p.startsWith('sector:')).map(p => p.replace('sector:', '')) as NonNullable<Collaborator['sectors']>;
  const resolvedDepartment = row.department || deptPerm || undefined;
  const resolvedSectors: Collaborator['sectors'] = (Array.isArray(row.sectors) && row.sectors.length > 0)
    ? row.sectors
    : (sectorPerms.length > 0 ? sectorPerms : (resolvedDepartment ? [resolvedDepartment as NonNullable<Collaborator['sectors']>[number]] : undefined));

  const jobRoles = rawPerms.filter(p => p.startsWith('jobrole:')).map(p => p.replace('jobrole:', ''));

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    jobRoles,
    role: row.role || 'sdr',
    venueId: row.venue_id || 'all',
    venueIds: row.venue_ids || [],
    avatarUrl: row.avatar_url,
    phone: row.phone,
    active: row.active ?? true,
    isFirstAccess: row.is_first_access ?? false,
    activatedAt: row.activated_at || undefined,
    lastLoginAt: row.last_login_at || undefined,
    password: row.password,
    customJobTitle: resolvedJobTitle,
    department: resolvedDepartment,
    sectors: resolvedSectors,
    isDev: Boolean(row.is_dev),
    masterId: row.master_id || undefined,
    permissions: rawPerms,
    pinnedFunnelIds: Array.isArray(row.pinned_funnel_ids) ? row.pinned_funnel_ids : [],
    theme: row.theme || 'light',
    goals: row.goals && typeof row.goals === 'object' ? row.goals : undefined,
    createdAt: row.created_at || new Date().toISOString(),
  };
};

/** Lista gravada em `permissions`: acesso por setor, departamento e cargos. */
export const buildPermissions = (collab: Partial<Collaborator>): string[] => {
  let perms = Array.isArray(collab.permissions) ? [...collab.permissions] : [];
  if (collab.department && !perms.includes(`dept:${collab.department}`)) perms.push(`dept:${collab.department}`);
  (collab.sectors || []).forEach(s => { if (!perms.includes(`sector:${s}`)) perms.push(`sector:${s}`); });
  if (collab.customJobTitle !== undefined) {
    perms = perms.filter(p => !p.startsWith('job_title:'));
    if (collab.customJobTitle && collab.customJobTitle.trim()) perms.push(`job_title:${encodeURIComponent(collab.customJobTitle.trim())}`);
  }
  // Cargos por setor: substitui o conjunto inteiro (cargo removido some do cadastro)
  if (collab.jobRoles !== undefined) {
    perms = perms.filter(p => !p.startsWith('jobrole:'));
    collab.jobRoles.forEach(r => perms.push(`jobrole:${r}`));
  }
  return perms;
};

export const collaboratorService = {
  async getAll(): Promise<Collaborator[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('collaborators')
        .select('*')
        .order('name');

      if (error) {
        console.error('Erro ao buscar colaboradores:', error);
        return [];
      }

      // Regra: agente de IA NÃO é colaborador. Fica fora de equipe, seletores (SDR, Closer, responsável), metas e
      // contagens; só aparece na área de Agentes (agentStore/agentService consultam à parte).
      return (data || []).filter((row: { is_agent?: boolean | null }) => !row.is_agent).map(mapCollaboratorRow);
    } catch (err) {
      console.error('Falha em collaboratorService.getAll:', err);
      return [];
    }
  },

  async upsert(collab: Partial<Collaborator> & { id?: string; email?: string; theme?: string }): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const isUuid = !!collab.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(collab.id);
      
      const payload: any = { updated_at: new Date().toISOString() };
      if (collab.name !== undefined) payload.name = collab.name;
      if (collab.email !== undefined) payload.email = collab.email.trim().toLowerCase();
      if (collab.role !== undefined) payload.role = collab.role;
      if (collab.isDev !== undefined) payload.is_dev = collab.isDev;
      if (collab.venueId !== undefined) payload.venue_id = collab.venueId === 'all' ? null : collab.venueId;
      if (collab.venueIds !== undefined) payload.venue_ids = collab.venueIds;
      if (collab.avatarUrl !== undefined) payload.avatar_url = collab.avatarUrl;
      if (collab.phone !== undefined) payload.phone = collab.phone;
      if (collab.active !== undefined) payload.active = collab.active;
      // Não sobrescreve hash de senha se for placeholder ou vazio
      if (collab.password && collab.password !== '••••••••' && !collab.password.includes('••')) {
        payload.password = collab.password;
      }
      if (collab.theme !== undefined) payload.theme = collab.theme;
      if (collab.masterId !== undefined) payload.master_id = collab.masterId;
      if (collab.isFirstAccess !== undefined) payload.is_first_access = collab.isFirstAccess;
      if (collab.activatedAt !== undefined) payload.activated_at = collab.activatedAt;
      if (collab.lastLoginAt !== undefined) payload.last_login_at = collab.lastLoginAt;
      if (collab.pinnedFunnelIds !== undefined) payload.pinned_funnel_ids = collab.pinnedFunnelIds;
      if (collab.goals !== undefined) payload.goals = collab.goals;

      // Preserva metadados de setores e cargo na coluna permissions (que é array no Supabase)
      if (collab.sectors || collab.department || collab.permissions || collab.customJobTitle !== undefined || collab.jobRoles !== undefined) {
        payload.permissions = buildPermissions(collab);
      }

      const stripOptionalColumns = (obj: Record<string, any>) => {
        const safe = { ...obj };
        delete safe.pinned_funnel_ids;
        delete safe.goals;
        delete safe.custom_job_title;
        delete safe.sectors;
        delete safe.department;
        return safe;
      };

      // 1. Tenta atualizar por ID caso seja UUID
      if (isUuid && collab.id) {
        let { data: updated, error: updateErr } = await supabase
          .from('collaborators')
          .update(payload)
          .eq('id', collab.id)
          .select('id');

        if (updateErr) {
          const retry = await supabase
            .from('collaborators')
            .update(stripOptionalColumns(payload))
            .eq('id', collab.id)
            .select('id');
          updated = retry.data;
          updateErr = retry.error;
        }

        if (!updateErr && updated && updated.length > 0) {
          return true;
        }
      }

      // 2. Se não encontrou por ID, mas tem e-mail, busca e atualiza pelo e-mail (case-insensitive)
      if (collab.email) {
        const cleanEmail = collab.email.trim().toLowerCase();
        let { data: updatedByEmail, error: emailErr } = await supabase
          .from('collaborators')
          .update(payload)
          .ilike('email', cleanEmail)
          .select('id');

        if (emailErr) {
          const retry = await supabase
            .from('collaborators')
            .update(stripOptionalColumns(payload))
            .ilike('email', cleanEmail)
            .select('id');
          updatedByEmail = retry.data;
          emailErr = retry.error;
        }

        if (!emailErr && updatedByEmail && updatedByEmail.length > 0) {
          return true;
        }
      }

      // 3. Se realmente não existe nem por ID nem por e-mail, insere novo (com fallback para colunas opcionais)
      if (isUuid && collab.id) {
        payload.id = collab.id;
      }
      let { error: insertErr } = await supabase.from('collaborators').insert(payload);
      if (insertErr) {
        const retryInsert = await supabase.from('collaborators').insert(stripOptionalColumns(payload));
        insertErr = retryInsert.error;
      }
      if (insertErr) {
        console.error('Erro ao inserir colaborador:', insertErr);
        return false;
      }
      return true;
    } catch (err) {
      console.error('Falha em collaboratorService.upsert:', err);
      return false;
    }
  },

  async delete(id: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const query = isUuid 
        ? supabase.from('collaborators').delete().eq('id', id)
        : supabase.from('collaborators').delete().ilike('email', `%${id}%`);
      const { error } = await query;
      if (error) {
        console.error('Erro ao deletar colaborador:', error);
        return false;
      }
      return true;
    } catch (err) {
      console.error('Falha em collaboratorService.delete:', err);
      return false;
    }
  },
};

export const featureFlagService = {
  async getAll(): Promise<{ flags: Record<string, string>; descriptions: Record<string, string> }> {
    if (!isSupabaseConfigured) return { flags: {}, descriptions: {} };
    try {
      const { data, error } = await supabase
        .from('system_feature_flags')
        .select('feature_id, status, coming_soon_message');

      if (error) {
        return { flags: {}, descriptions: {} };
      }

      const flags: Record<string, string> = {};
      const descriptions: Record<string, string> = {};
      (data || []).forEach(row => {
        flags[row.feature_id] = row.status;
        if (row.coming_soon_message) {
          descriptions[row.feature_id] = row.coming_soon_message;
        }
      });
      return { flags, descriptions };
    } catch {
      return { flags: {}, descriptions: {} };
    }
  },

  async update(featureId: string, status: string, comingSoonMessage?: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const payload: any = {
        feature_id: featureId,
        status,
        updated_at: new Date().toISOString(),
      };
      if (comingSoonMessage !== undefined) {
        payload.coming_soon_message = comingSoonMessage;
      }

      const { error } = await supabase
        .from('system_feature_flags')
        .upsert(payload);

      return !error;
    } catch {
      return false;
    }
  },
};

