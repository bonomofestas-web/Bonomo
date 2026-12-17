import { supabase } from '../lib/supabase';

/**
 * Campo personalizado é do funil: apagar remove a definição (tela) e o valor guardado nos leads daquele funil (aqui).
 * O banco confere a conta (master) do funil; funis de outras contas e outros funis da mesma conta não são tocados.
 */
export const funnelFieldService = {
  /** Quantos leads do funil têm valor preenchido neste campo (para avisar antes de apagar). */
  async countValues(funnelId: string, fieldId: string): Promise<number> {
    const { data, error } = await supabase.rpc('f5_funnel_field_count', { p_funnel: funnelId, p_field: fieldId });
    if (error) throw new Error(error.message);
    return Number(data) || 0;
  },
  /** Remove o valor dos campos em todos os leads do funil. Irreversível. */
  async purgeValues(funnelId: string, fieldIds: string[]): Promise<number> {
    if (!fieldIds.length) return 0;
    const { data, error } = await supabase.rpc('f5_funnel_field_purge', { p_funnel: funnelId, p_fields: fieldIds });
    if (error) throw new Error(error.message);
    return Number(data) || 0;
  },
  /** Campos padrão da ficha (Entrada, Bairro, Tipo de evento...): quantos leads do funil têm valor. */
  async countNativeValues(funnelId: string, key: string): Promise<number> {
    const { data, error } = await supabase.rpc('f5_funnel_native_count', { p_funnel: funnelId, p_key: key });
    if (error) throw new Error(error.message);
    return Number(data) || 0;
  },
  /** Limpa o valor dos campos padrão nos leads do funil. Irreversível. Nunca vale para SDR, Especialista, Valor Venda e Temperatura. */
  async purgeNativeValues(funnelId: string, keys: string[]): Promise<number> {
    if (!keys.length) return 0;
    const { data, error } = await supabase.rpc('f5_funnel_native_purge', { p_funnel: funnelId, p_keys: keys });
    if (error) throw new Error(error.message);
    return Number(data) || 0;
  },
};
