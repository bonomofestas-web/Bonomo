import { supabase } from '../lib/supabase';

/**
 * Campo personalizado é do funil: apagar remove a definição (tela) e o valor guardado nos leads daquele funil (aqui).
 * O banco confere a conta (master) do funil; funis de outras contas e outros funis da mesma conta não são tocados.
 */
const BATCH = 300;

/** O banco limpa em lotes (funil grande estoura o tempo de uma chamada só): repete até não sobrar valor. */
async function runBatches(call: () => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<number> {
  let total = 0;
  for (let i = 0; i < 500; i++) {
    const { data, error } = await call();
    if (error) throw new Error(error.message);
    const n = Number(data) || 0;
    if (n === 0) return total;
    total += n;
  }
  throw new Error('Ainda restam valores a apagar neste funil. Salve de novo para continuar.');
}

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
    return runBatches(() => supabase.rpc('f5_funnel_field_purge', { p_funnel: funnelId, p_fields: fieldIds, p_limit: BATCH }));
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
    return runBatches(() => supabase.rpc('f5_funnel_native_purge', { p_funnel: funnelId, p_keys: keys, p_limit: BATCH }));
  },
};
