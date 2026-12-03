// F5: o modelo de uma rotina é uma tarefa escondida no banco. Só enquanto a tela de edição da rotina está aberta
// enviamos o cabeçalho que libera AQUELE modelo; no resto do app ele não existe.
import { supabase } from '../../../lib/supabase';

const HEADER = 'x-f5-routine';
let current: string | null = null;

export const routineScope = () => current;

export function setRoutineScope(id: string | null) {
  current = id;
  const rest = (supabase as unknown as { rest?: { headers?: Headers | Record<string, string> } }).rest;
  const h = rest?.headers;
  if (!h) return;
  if (h instanceof Headers) { if (id) h.set(HEADER, id); else h.delete(HEADER); }
  else if (id) h[HEADER] = id; else delete h[HEADER];
}
