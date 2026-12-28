import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isUuid, generateUuid } from '../utils/uuid';
import type { Source, SourceEventType } from '../types/sources';
import type { Venue, CommercialFunnel } from '../types/admin';
import { uazapiService } from './uazapiService';

const FINANCE_SOURCE_AUTO_CREATE = false as boolean;

export const sourceService = {
  /**
   * Mensagens RECEBIDAS por esta origem nos ultimos dias (so o horario, para o grafico do detalhe).
   * Consulta pontual ao abrir o detalhe; colunas minimas e janela curta para respeitar o egress.
   */
  async getReceivedMessageTimes(sourceId: string, days = 7): Promise<string[]> {
    if (!isSupabaseConfigured || !sourceId) return [];
    try {
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('lead_activities')
        .select('timestamp')
        .eq('type', 'contact')
        .ilike('title', '%recebid%')
        .gte('timestamp', since)
        .or(`metadata->>senderSourceId.eq.${sourceId},metadata->>sourceId.eq.${sourceId}`)
        .limit(5000);
      if (error) { console.warn('Erro ao buscar mensagens da origem:', error.message); return []; }
      return (data || []).map((r: any) => r.timestamp as string).filter(Boolean);
    } catch (err) {
      console.warn('Falha ao buscar mensagens da origem:', err);
      return [];
    }
  },

  /** Contratos gerados por leads desta origem (escopado por Master; contrato guarda source_id). */
  async getContractsBySource(sourceId: string, masterId: string): Promise<{ id: string; contactId?: string; status: string; total: number; createdAt: string }[]> {
    if (!isSupabaseConfigured || !sourceId || !masterId) return [];
    try {
      const { data, error } = await supabase
        .from('contracts')
        .select('id, contact_id, approval_status, total_amount, created_at')
        .eq('source_id', sourceId)
        .eq('master_id', masterId)
        .neq('approval_status', 'canceled');
      if (error) { console.warn('Erro ao buscar contratos da origem:', error.message); return []; }
      return (data || []).map((r: any) => ({ id: r.id, contactId: r.contact_id || undefined, status: r.approval_status, total: Number(r.total_amount || 0), createdAt: r.created_at }));
    } catch (err) {
      console.warn('Falha ao buscar contratos da origem:', err);
      return [];
    }
  },

  /**
   * Busca todas as origens com contadores de eventos agregados
   */
  async getAll(): Promise<Source[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data: sourcesData, error: sourcesError } = await supabase
        .from('sources')
        .select('*')
        .order('created_at', { ascending: false });

      if (sourcesError) {
        console.error('Erro ao buscar origens:', sourcesError);
        return [];
      }

      // BLINDAGEM DE EGRESS: Buscar eventos recentes (últimos 60 dias) para calcular métricas, evitando varredura de histórico infinito
      const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
      const { data: eventsData } = await supabase
        .from('source_events')
        .select('source_id, event_type')
        .gte('created_at', sixtyDaysAgo);

      const eventsMap: Record<string, { total: number; views: number; clicks: number; submits: number; leads: number }> = {};

      (eventsData || []).forEach(ev => {
        if (!eventsMap[ev.source_id]) {
          eventsMap[ev.source_id] = { total: 0, views: 0, clicks: 0, submits: 0, leads: 0 };
        }
        eventsMap[ev.source_id].total += 1;
        if (ev.event_type === 'form_view') eventsMap[ev.source_id].views += 1;
        if (ev.event_type === 'link_click') eventsMap[ev.source_id].clicks += 1;
        if (ev.event_type === 'form_submit') eventsMap[ev.source_id].submits += 1;
        if (ev.event_type === 'lead_created') eventsMap[ev.source_id].leads += 1;
      });

      return (sourcesData || []).map(row => {
        const isSystemReferral = Boolean(
          row.type === 'referral' ||
          (row.name && row.name.startsWith('Indicações • ')) ||
          row.configuration?.systemManaged
        );

        return {
          id: row.id,
          venueId: row.venue_id,
          masterId: row.master_id || undefined,
          name: row.name,
          type: (isSystemReferral ? 'referral' : row.type) as Source['type'],
          funnelId: row.funnel_id,
          whatsappInstanceId: isSystemReferral ? undefined : (row.whatsapp_instance_id || undefined),
          status: (row.status as 'active' | 'inactive') || 'active',
          callsEnabled: row.calls_enabled !== false,
          slug: row.slug || undefined,
          configuration: isSystemReferral ? { ...(row.configuration || {}), systemManaged: true } : (row.configuration || {}),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          totalEvents: eventsMap[row.id]?.total || 0,
          totalViews: eventsMap[row.id]?.views || 0,
          totalClicks: eventsMap[row.id]?.clicks || 0,
          totalSubmits: eventsMap[row.id]?.submits || 0,
          totalLeads: eventsMap[row.id]?.leads || 0,
        };
      });
    } catch (err) {
      console.error('Falha em sourceService.getAll:', err);
      return [];
    }
  },

  /**
   * Busca uma origem pública ativa pelo seu slug único (/r/:slug ou /f/:slug)
   */
  async getBySlug(slug: string): Promise<Source | null> {
    if (!isSupabaseConfigured || !slug) return null;
    try {
      // Visitante sem login: só pela função pública, que devolve a origem sem token nem configuração sensível
      const { data: rows, error } = await supabase.rpc('public_source_by_slug', { p_slug: slug.trim().toLowerCase() });
      const data = Array.isArray(rows) ? rows[0] : rows;
      if (error || !data) return null;

      return {
        id: data.id,
        venueId: data.venue_id,
        name: data.name,
        type: data.type,
        funnelId: data.funnel_id,
        status: data.status,
        callsEnabled: data.calls_enabled !== false,
        slug: data.slug,
        configuration: data.configuration || {},
        createdAt: '',
        updatedAt: '',
      };
    } catch (err) {
      console.error('Falha ao buscar origem por slug:', err);
      return null;
    }
  },

  /**
   * Salva ou atualiza uma origem no Supabase com garantia estrita de unicidade 1:N
   * Regra Arquitetural: Cada Origem pertence a no máximo 1 único Funil Comercial (1:N)
   */
  async upsert(source: Partial<Source> & { name: string; venueId: string; funnelId?: string; type: Source['type'] }): Promise<Source | null> {
    if (!isSupabaseConfigured) return null;
    try {
      const sourceId = source.id && isUuid(source.id) ? source.id : generateUuid();
      
      const safeVenueId = (source.venueId && source.venueId !== 'all' && isUuid(source.venueId)) ? source.venueId : null;

      const isSystemReferral = Boolean(
        source.type === 'referral' ||
        (source.name && source.name.startsWith('Indicações • ')) ||
        (source.configuration as any)?.systemManaged
      );

      const effectiveType = isSystemReferral ? 'referral' : source.type;
      const effectiveWhatsappInstance = isSystemReferral ? null : (source.whatsappInstanceId || null);
      const effectiveStatus = isSystemReferral ? 'active' : (source.status || 'active');
      const effectiveConfig = isSystemReferral 
        ? { ...(source.configuration || {}), systemManaged: true }
        : (source.configuration || {});

      // UNICIDADE 1:N: Se funnelId for informado, valida formato UUID ou anula
      const targetFunnelId = (source.funnelId && isUuid(source.funnelId)) ? source.funnelId : null;

      const payload: any = {
        id: sourceId,
        venue_id: safeVenueId,
        name: source.name,
        type: effectiveType,
        funnel_id: targetFunnelId,
        whatsapp_instance_id: effectiveWhatsappInstance,
        status: effectiveStatus,
        ...(source.callsEnabled === undefined ? {} : { calls_enabled: source.callsEnabled }),
        slug: effectiveType === 'form' && source.slug ? source.slug.trim().toLowerCase() : null,
        configuration: effectiveConfig,
        updated_at: new Date().toISOString(),
      };

      let { data, error } = await supabase
        .from('sources')
        .upsert(payload)
        .select()
        .single();

      if (error) {
        console.error('Erro ao salvar origem:', error.code, error.message, error.details, error.hint);
        return null;
      }

      return {
        id: data.id,
        venueId: data.venue_id,
        name: data.name,
        type: data.type,
        funnelId: data.funnel_id || '',
        whatsappInstanceId: data.whatsapp_instance_id || undefined,
        status: data.status,
        slug: data.slug,
        configuration: data.configuration || {},
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      };
    } catch (err) {
      console.error('Falha em sourceService.upsert:', err);
      return null;
    }
  },

  /**
   * Busca todas as origens vinculadas exclusivamente a um determinado funil comercial (1:N)
   */
  async getByFunnel(funnelId: string): Promise<Source[]> {
    if (!isSupabaseConfigured || !funnelId) return [];
    try {
      const { data, error } = await supabase
        .from('sources')
        .select('*')
        .eq('funnel_id', funnelId)
        .order('created_at', { ascending: false });

      if (error || !data) return [];

      return data.map(row => ({
        id: row.id,
        venueId: row.venue_id,
        name: row.name,
        type: row.type as Source['type'],
        funnelId: row.funnel_id,
        whatsappInstanceId: row.whatsapp_instance_id || undefined,
        status: (row.status as 'active' | 'inactive') || 'active',
        slug: row.slug || undefined,
        configuration: row.configuration || {},
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    } catch (err) {
      console.error('Falha em sourceService.getByFunnel:', err);
      return [];
    }
  },

  /**
   * Exclui uma origem e encerra a instância UAZAPI vinculada (se houver)
   */
  async delete(id: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      // Busca a origem antes de deletar para obter o token da instância UAZAPI
      const { data: sourceRow } = await supabase
        .from('sources')
        .select('type, whatsapp_instance_id, configuration')
        .eq('id', id)
        .single();

      // Encerra a instância UAZAPI antes de remover do banco para não deixar órfã
      if (sourceRow && sourceRow.type === 'whatsapp_api') {
        const instanceToken =
          sourceRow.whatsapp_instance_id ||
          (sourceRow.configuration as any)?.token ||
          (sourceRow.configuration as any)?.instanceToken ||
          (sourceRow.configuration as any)?.instanceKey;
        if (instanceToken) {
          try {
            await uazapiService.deleteInstance(instanceToken);
          } catch (uazErr) {
            console.warn('[sourceService.delete] Falha ao encerrar instância UAZAPI (prosseguindo com exclusão local):', uazErr);
          }
        }
      }

      const { error } = await supabase.from('sources').delete().eq('id', id);
      if (error) {
        console.error('Erro ao deletar origem:', error);
        return false;
      }
      return true;
    } catch (err) {
      console.error('Falha em sourceService.delete:', err);
      return false;
    }
  },

  /**
   * Ativa ou desativa uma origem
   */
  async toggleStatus(id: string, active: boolean): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const { error } = await supabase
        .from('sources')
        .update({ status: active ? 'active' : 'inactive', updated_at: new Date().toISOString() })
        .eq('id', id);
      return !error;
    } catch (err) {
      console.error('Falha em sourceService.toggleStatus:', err);
      return false;
    }
  },

  /**
   * Registra um evento de origem (link_click, form_view, form_submit, lead_created)
   */
  async recordEvent(
    sourceId: string,
    venueId: string,
    eventType: SourceEventType,
    leadId?: string,
    metadata: Record<string, any> = {}
  ): Promise<boolean> {
    if (!isSupabaseConfigured || !sourceId) return false;
    try {
      const eventPayload = {
        id: generateUuid(),
        source_id: sourceId,
        venue_id: venueId,
        event_type: eventType,
        lead_id: leadId || null,
        metadata: {
          ...metadata,
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          referrer: typeof document !== 'undefined' ? document.referrer : '',
          timestamp: new Date().toISOString(),
        },
      };

      const { error } = await supabase.from('source_events').insert(eventPayload);
      if (error) {
        console.warn('Não foi possível gravar evento de origem:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('Falha em sourceService.recordEvent:', err);
      return false;
    }
  },

  /**
   * Garante que cada casa de festa tenha sua Origem de Indicação nativa sincronizada.
   * Regra de negócio:
   * - Se houver exatamente 1 funil comercial na conta: vincula automaticamente.
   * - Se houver mais de 1 funil comercial: funnelId fica vazio/pendente para o gestor definir.
   */
  /** Garante a conexao de WhatsApp FIXA do Financeiro em toda casa (sem funil; e o unico numero usado dentro do Financeiro). */
  async ensureFinanceSources(venues: Venue[]): Promise<void> {
    // Desligado: o Financeiro não está pronto. Criava uma conexão nova por carregamento (Viena chegou a ter 4).
    if (FINANCE_SOURCE_AUTO_CREATE === false) return;
    if (!isSupabaseConfigured || venues.length === 0) return;
    try {
      const existing = await this.getAll();
      for (const venue of venues) {
        if (!isUuid(venue.id)) continue;
        const has = existing.some(s => s.venueId === venue.id && ((s.configuration as any)?.role === 'financeiro' || (s.name || '').startsWith('Financeiro • ')));
        if (has) continue;
        await this.upsert({
          id: generateUuid(),
          venueId: venue.id,
          name: `Financeiro • ${venue.name}`,
          type: 'whatsapp_api',
          funnelId: '',
          status: 'active',
          configuration: { role: 'financeiro', fixed: true },
        } as any);
      }
    } catch (err) {
      console.warn('Falha em sourceService.ensureFinanceSources:', err);
    }
  },

  async ensureDefaultReferralSources(venues: Venue[], funnels: CommercialFunnel[]): Promise<void> {
    if (!isSupabaseConfigured || venues.length === 0) return;
    try {
      // sistema de indicação desligado: não cria nem conserta origem de indicação
      const { data: flag } = await supabase.from('system_feature_flags').select('status').eq('feature_id', 'birthday_app').maybeSingle();
      if (flag && flag.status !== 'active') return;
      const existingSources = await this.getAll();

      for (const venue of venues) {
        // Encontra apenas os funis comerciais pertencentes à casa ou ao master da casa (ignora funis de pós-venda)
        const venueFunnels = funnels.filter(f => {
          if (f.isPostSale || f.category === 'Pós-Venda' || f.category === 'pos_venda') return false;
          // Se o funil e a casa possuem masterId e são diferentes, descarta sumariamente
          if (f.masterId && venue.masterId && f.masterId !== venue.masterId) return false;
          
          return f.venueId === venue.id || 
            (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.includes(venue.id)) ||
            (f.venueId === 'all' && (!f.masterId || f.masterId === venue.masterId));
        });
        const hasExactlyOneFunnel = venueFunnels.length === 1 && isUuid(venueFunnels[0].id);
        const primaryFunnel = venueFunnels.find(f => f.isPrimary);
        const autoFunnelId = hasExactlyOneFunnel 
          ? venueFunnels[0].id 
          : (primaryFunnel?.id && isUuid(primaryFunnel.id) ? primaryFunnel.id : '');

        // BLINDAGEM: apenas origens do tipo 'referral' / systemManaged são gerenciadas por esta função.
        // Origens de WhatsApp (whatsapp_api) com funnelId configurado manualmente pelo gestor NUNCA são tocadas aqui.
        const venueSources = existingSources.filter(s =>
          s.venueId === venue.id &&
          s.type !== 'whatsapp_api' &&
          (
            s.type === 'referral' ||
            (s.name && s.name.startsWith('Indicações • ')) ||
            (s.configuration as any)?.systemManaged
          )
        );
        const expectedName = `Indicações • ${venue.name}`;

        if (venueSources.length === 0) {
          await this.upsert({
            id: generateUuid(),
            venueId: venue.id,
            name: expectedName,
            type: 'referral',
            funnelId: autoFunnelId,
            status: 'active',
            configuration: {
              systemManaged: true,
            },
          });
        } else {
          // Mantém a primeira e auto-cura status, tipo, nome e funil
          const primarySource = venueSources[0];

          // CORREÇÃO CRÍTICA: valida contra TODOS os funis do sistema (não apenas da casa),
          // para que funis duplicados (que têm novo ID) sejam reconhecidos como válidos.
          const allFunnelIds = new Set(funnels.map(f => f.id));
          const isCurrentFunnelValid = Boolean(
            primarySource.funnelId &&
            primarySource.funnelId.trim() !== '' &&
            allFunnelIds.has(primarySource.funnelId)
          );
          // Só sobrescreve se o funil atual realmente não existe mais (foi deletado do sistema)
          const finalFunnelId = isCurrentFunnelValid ? primarySource.funnelId : autoFunnelId;

          const needsHeal =
            primarySource.name !== expectedName ||
            primarySource.funnelId !== finalFunnelId ||
            primarySource.type !== 'referral' ||
            primarySource.status !== 'active' ||
            primarySource.whatsappInstanceId !== undefined;

          if (needsHeal) {
            await this.upsert({
              ...primarySource,
              name: expectedName,
              funnelId: finalFunnelId,
              type: 'referral',
              status: 'active',
              whatsappInstanceId: undefined,
              configuration: {
                ...(primarySource.configuration || {}),
                systemManaged: true,
              },
            });
          }
          // Remove eventuais duplicatas excedentes
          if (venueSources.length > 1) {
            for (let i = 1; i < venueSources.length; i++) {
              await this.delete(venueSources[i].id);
            }
          }
        }
      }
    } catch (err) {
      console.error('Falha ao sincronizar origens padrão de indicação:', err);
    }
  },

  /**
   * Identifica a sub-origem e o funil de destino com base na mensagem de entrada do WhatsApp
   */
  matchWhatsAppSubSource(source: Source, messageText: string): { subSource?: string; funnelId?: string } {
    const defaultFunnelId = source.funnelId;
    if (!messageText || !source.configuration?.subSources || source.configuration.subSources.length === 0) {
      return { subSource: undefined, funnelId: defaultFunnelId };
    }

    const cleanMsg = messageText
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    for (const sub of source.configuration.subSources) {
      if (!sub.keyword) continue;

      const cleanKey = sub.keyword
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

      if (cleanKey && cleanMsg.includes(cleanKey)) {
        return {
          subSource: sub.name,
          funnelId: sub.funnelId || defaultFunnelId,
        };
      }
    }

    return { subSource: undefined, funnelId: defaultFunnelId };
  }
};

