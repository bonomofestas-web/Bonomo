// F5: o usuário do OpenTask é o colaborador logado no portal (collaborators.id = public.ot_uid()).
import { createClient, getMe } from "../shims/supabase-server";
import { NotFoundError } from "../shims/next-navigation";

export type CurrentUser = { id: string; email: string; name: string; avatarUrl: string | null };

/** Colaborador logado. Sem sessão, a tela do OpenTask não abre (o portal cuida do login). */
export async function requireUser(): Promise<CurrentUser> {
  const me = await getMe();
  if (!me) throw new NotFoundError();
  const supabase = await createClient();
  const { data: profile } = await supabase.from("ot_profiles").select("name, avatar_url").eq("id", me.id).maybeSingle();
  return {
    id: me.id,
    email: me.email,
    name: profile?.name || me.email.split("@")[0] || "Usuário",
    avatarUrl: profile?.avatar_url ?? null,
  };
}
