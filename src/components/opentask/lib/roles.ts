// Papéis e permissões (sem dependências de servidor: pode ser usado em componentes de cliente).
export type Role = "owner" | "admin" | "member" | "guest";
export type WorkspaceSummary = { id: string; name: string; role: Role };

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  member: "Membro",
  guest: "Convidado",
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  owner: "Controle total de Projetos, incluindo apagar espaços.",
  admin: "Gerencia membros, convites e estrutura.",
  member: "Cria e edita tarefas e listas.",
  guest: "Só visualiza e comenta.",
};

export const canManage = (role: Role) => role === "owner" || role === "admin";
export const canEdit = (role: Role) => role !== "guest";
