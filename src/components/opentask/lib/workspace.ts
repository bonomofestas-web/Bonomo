// F5: cada Master tem um único workspace do OpenTask (ot_workspaces.master_id), criado no primeiro acesso.
import { notFound } from "../shims/next-navigation";
import { createClient } from "../shims/supabase-server";
import type { Role, WorkspaceSummary } from "./roles";

/** Workspace do Master do usuário logado (lista com 0 ou 1 item; RLS já filtra). */
export async function getMyWorkspaces(): Promise<WorkspaceSummary[]> {
  const supabase = await createClient();
  const [{ data: ws }, { data: role }] = await Promise.all([
    supabase.from("ot_workspaces").select("id, name").limit(1).maybeSingle(),
    supabase.rpc("ot_my_role"),
  ]);
  if (!ws || !role) return [];
  return [{ id: ws.id as string, name: ws.name as string, role: role as Role }];
}

/** Garante o workspace do Master e devolve o id (null se o colaborador não tem acesso ao OpenTask).
 *  F5: falha de rede/servidor lança erro (antes virava "sem acesso" sem chance de tentar de novo). */
export async function ensureWorkspace(): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_ensure_workspace");
  if (error) {
    if (error.code === "42501" || error.code === "28000") return null;
    throw new Error(error.message || "Falha ao carregar Projetos.");
  }
  return data ? String(data) : null;
}

/** Workspace atual a partir do id do caminho; 404 se a pessoa não é membro. */
export async function requireWorkspace(id: string): Promise<WorkspaceSummary> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const all = await getMyWorkspaces();
  const ws = all.find((w) => w.id === id);
  if (!ws) notFound();
  return ws;
}
