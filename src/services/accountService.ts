import { supabase } from '../lib/supabase';
import type { StartState } from './platformService';

export interface AccountTest { until: string; days_left: number; expired: boolean }
export interface AccountStatus {
  test: AccountTest | null;
  locked: string | null;
  /** Só o dono da conta recebe uso e limites. */
  usage: Record<string, number> | null;
  limits: Record<string, number | null> | null;
  start?: StartState | null;
}

/** Situação da própria conta (teste, uso e limites). A conta vem da sessão no banco, nunca de parâmetro. */
export async function fetchAccountStatus(): Promise<AccountStatus | null> {
  const { data, error } = await supabase.rpc('my_account_status');
  if (error || !data) return null;
  return data as AccountStatus;
}
