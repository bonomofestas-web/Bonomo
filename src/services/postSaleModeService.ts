import { supabase } from '../lib/supabase';

/**
 * Formato de venda e pós-venda do espaço de trabalho (um por Master, vale para todas as unidades):
 * - parallel: ao virar venda gera o processo contratual e leva o lead ao pós-venda na hora, cada um com sua independência;
 * - contract_first: marca Ganho no dashboard na hora, mas o cliente só chega ao pós-venda quando o contrato é finalizado;
 * - client_only: o lead já cai no pós-venda como cliente; não há esteira de contrato, só o registro do serviço.
 */
export type PostSaleMode = 'parallel' | 'contract_first' | 'client_only';

export const POST_SALE_MODES: Array<{ id: PostSaleMode; name: string; short: string; when: string; sale: string }> = [
  { id: 'parallel', name: 'Contrato e pós-venda juntos', short: 'Venda gera contrato e já vai para o pós-venda',
    when: 'Ao arrastar para Ganho, o processo contratual começa e o cliente já aparece no pós-venda. Os dois andam de forma independente.', sale: 'A venda conta no dashboard na hora.' },
  { id: 'contract_first', name: 'Contrato antes do pós-venda', short: 'Pós-venda só depois do contrato finalizado',
    when: 'Ao arrastar para Ganho, a venda conta e o contrato começa. O cliente só chega ao pós-venda quando o contrato é finalizado.', sale: 'A venda conta no dashboard na hora.' },
  { id: 'client_only', name: 'Só cliente, sem contrato', short: 'Venda já vira cliente no pós-venda',
    when: 'Ao arrastar para Ganho, o lead já cai no pós-venda como cliente ativo. A área de contratos vira só um registro do serviço, para gerar o calendário de entradas.', sale: 'A venda conta no dashboard na hora.' },
];

export const isPostSaleMode = (v: unknown): v is PostSaleMode => v === 'parallel' || v === 'contract_first' || v === 'client_only';

export const postSaleModeService = {
  async mine(): Promise<PostSaleMode> {
    const { data, error } = await supabase.rpc('my_post_sale_mode');
    return !error && isPostSaleMode(data) ? data : 'parallel';
  },
  async setMine(mode: PostSaleMode): Promise<PostSaleMode> {
    const { data, error } = await supabase.rpc('space_set_post_sale_mode', { p_mode: mode });
    if (error) throw new Error(error.message);
    return isPostSaleMode(data) ? data : mode;
  },
  /** Formato de um espaço específico do usuário (sem trocar de espaço). O banco confere que ele é membro. */
  async ofSpace(spaceId: string): Promise<PostSaleMode> {
    const { data, error } = await supabase.rpc('space_get_post_sale_mode', { p_space: spaceId });
    if (error) throw new Error(error.message);
    return isPostSaleMode(data) ? data : 'parallel';
  },
  async setOfSpace(spaceId: string, mode: PostSaleMode): Promise<PostSaleMode> {
    const { data, error } = await supabase.rpc('space_set_post_sale_mode', { p_space: spaceId, p_mode: mode });
    if (error) throw new Error(error.message);
    return isPostSaleMode(data) ? data : mode;
  },
  async ofAccount(masterId: string): Promise<PostSaleMode> {
    const { data, error } = await supabase.rpc('platform_get_post_sale_mode', { p_master: masterId });
    return !error && isPostSaleMode(data) ? data : 'parallel';
  },
  async setOfAccount(masterId: string, mode: PostSaleMode): Promise<void> {
    const { error } = await supabase.rpc('platform_set_post_sale_mode', { p_master: masterId, p_mode: mode });
    if (error) throw new Error(error.message);
  },
};
