// Shim do cliente Supabase "de servidor" do OpenTask: no F5 tudo roda no navegador com o cliente único
// (src/lib/supabase.ts) e as regras RLS do banco. auth.getUser() devolve o COLABORADOR logado
// (collaborators.id), que é a identidade usada pelas tabelas ot_*.
import { supabase } from '../../../lib/supabase';

export type OtUser = { id: string; email: string };

let mePromise: Promise<OtUser | null> | null = null;
let meToken: string | null = null;

/** Colaborador logado (id = public.ot_uid()). Cache por sessão. */
export async function getMe(): Promise<OtUser | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? null;
  if (!token) { mePromise = null; meToken = null; return null; }
  if (!mePromise || meToken !== token) {
    meToken = token;
    const email = data.session?.user?.email ?? '';
    mePromise = (async () => {
      const { data: id } = await supabase.rpc('ot_uid');
      return id ? { id: String(id), email } : null;
    })();
  }
  return mePromise;
}

const auth = new Proxy(supabase.auth, {
  get(target, prop, receiver) {
    if (prop === 'getUser') {
      return async () => {
        const me = await getMe();
        return { data: { user: me }, error: null };
      };
    }
    const v = Reflect.get(target, prop, receiver);
    return typeof v === 'function' ? v.bind(target) : v;
  },
});

const client = new Proxy(supabase, {
  get(target, prop, receiver) {
    if (prop === 'auth') return auth;
    const v = Reflect.get(target, prop, receiver);
    return typeof v === 'function' ? v.bind(target) : v;
  },
});

export type OtSupabase = typeof supabase;

export async function createClient(): Promise<OtSupabase> {
  return client as OtSupabase;
}
