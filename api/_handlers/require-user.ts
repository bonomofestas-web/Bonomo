import type { VercelRequest } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

export interface SessionUser { id: string; masterId: string }

/**
 * Conta do espaço de trabalho aberto nesta sessão, pela mesma regra que o banco usa nas telas (f5_active_space).
 * Quem participa de vários espaços nunca pode ser resolvido pela "primeira ficha" do e-mail. Null = recusar.
 */
export async function activeMasterId(token: string): Promise<string | null> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  if (!url || !anon || !token) return null;
  const asUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await asUser.rpc('f5_current_master_id');
  return !error && data ? String(data) : null;
}

/** Quem está chamando: sessão válida do Supabase com ficha ativa ligada a uma conta. Null = recusar. */
export async function requireUser(req: VercelRequest): Promise<SessionUser | null> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!url || !key || !token) return null;

  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await db.auth.getUser(token);
  const email = data?.user?.email?.trim().toLowerCase();
  if (error || !email) return null;

  const { data: rows } = await db.from('collaborators').select('id, email, role, master_id, is_dev, active').ilike('email', email).limit(100);
  // Varios espacos: vale a ficha do espaço ativo da sessão; sem isso, a primeira ficha válida
  const activeSpace = String((data?.user?.app_metadata as any)?.active_space_id || '');
  const mine = (rows || []).filter((r: any) => String(r.email).toLowerCase() === email && r.active !== false);
  const me = mine.find((r: any) => activeSpace && (r.master_id || r.id) === activeSpace) || mine.find((r: any) => r.id === data?.user?.id) || mine[0];
  // Ficha neutra (cadastro solto, sem conta) não tem acesso a nada
  if (!me || (!me.master_id && me.role !== 'master' && !me.is_dev)) return null;
  return { id: me.id, masterId: me.master_id || me.id };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Pastas separadas por conta: o primeiro UUID do caminho é o Master dono. */
const PER_MASTER = ['team-chat', 'agent-chat', 'whatsapp-stickers', 'agenda-covers', 'avatars', 'leads', 'sites', 'branding', 'catalog'];

/** Documentos: o nome é sempre sorteado pelo servidor. Escolher o nome permitiria gravar por cima de um já enviado. */
const RANDOM_NAME_ONLY = ['contracts', 'contracts_pending', 'contratos', 'propostas', 'proposals', 'client_documents'];

/**
 * O único arquivo que o navegador apaga é a foto de um contato excluído, na pasta da própria conta.
 * Qualquer outra chave é recusada (a limpeza de mídias antigas e do Fiore roda no servidor, sem passar por aqui).
 */
export function canDeleteFile(key: unknown, masterId: string): boolean {
  if (typeof key !== 'string' || !UUID.test(masterId)) return false;
  const m = /^(?:local_dev\/)?avatars\/([0-9a-f-]{36})\/picture_[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.exec(key);
  return Boolean(m && m[1].toLowerCase() === masterId.toLowerCase());
}

/** Recusa caminhos que saem da pasta ou que apontam para a pasta de outra conta. */
export function isSafeUploadPath(folder: unknown, customKey: unknown, masterId: string): boolean {
  if (typeof folder !== 'string' || (customKey != null && typeof customKey !== 'string')) return false;
  const path = customKey ? `${folder}/${customKey}` : folder;
  const parts = path.split('/');
  if (parts.some(p => !p || p === '.' || p === '..') || /[\\?#%\x00-\x1f]/.test(path)) return false;
  if (customKey && RANDOM_NAME_ONLY.includes(parts[0])) return false;
  if (PER_MASTER.includes(parts[0]) && UUID.test(parts[1] || '') && parts[1].toLowerCase() !== masterId.toLowerCase()) return false;
  return true;
}

const BLOCKED_EXT = /\.(html?|xhtml|svg|js|mjs|cjs|php\d?|exe|bat|cmd|sh|msi|dll|jar|apk|com|scr|vbs|ps1|swf)$/i;
const BLOCKED_MIME = /(html|svg|javascript|ecmascript|x-msdownload|x-sh|x-httpd|xml)/i;
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** Nunca aceita arquivo que o navegador executaria (HTML, SVG, JS) nem executável; o resto vale por tipo declarado. */
export function isAllowedUpload(fileName: unknown, contentType: unknown): boolean {
  const name = typeof fileName === 'string' ? fileName : '';
  const mime = typeof contentType === 'string' ? contentType : '';
  if (name.length > 255 || mime.length > 120) return false;
  if (BLOCKED_EXT.test(name) || BLOCKED_MIME.test(mime)) return false;
  return true;
}
