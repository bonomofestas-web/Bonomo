/** Confirmação de identidade do Fiore por código no e-mail cadastrado (o Fiore nunca escolhe o endereço nem vê o código antes). */
import { createHmac, randomInt } from 'crypto';
import { db } from './mcp-scope.js';
import { identityCodeMail, sendMail } from './mail.js';
import { VERIFY_DAYS } from './fiore-access.js';

interface Who { masterId: string; contactId: string }

const hashCode = (contactId: string, code: string) =>
  createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY || 'f5').update(`${contactId}:${code}`).digest('hex');

const mask = (email: string) => email.replace(/^(.{1,2})[^@]*/, '$1***');

/** Número ligado a um usuário: o e-mail dele. Sem usuário: o do Master, que é quem confirma esses casos. */
async function emailOf(who: Who): Promise<{ email: string; name: string } | null> {
  const { data: contact } = await db().from('fiore_contacts').select('collaborator_id, name').eq('id', who.contactId).eq('master_id', who.masterId).eq('active', true).maybeSingle();
  if (!contact) return null;
  const id = contact.collaborator_id || who.masterId;
  const { data: person } = await db().from('collaborators').select('id, master_id, email, active').eq('id', id).maybeSingle();
  const belongs = person && (person.id === who.masterId || person.master_id === who.masterId);
  const email = String(person?.email || '').trim().toLowerCase();
  if (!belongs || person.active === false || !email.includes('@') || email.endsWith('.local')) return null;
  return { email, name: String(contact.name || '') };
}

export async function sendIdentityCode(who: Who): Promise<{ ok: boolean; message: string }> {
  const target = await emailOf(who);
  if (!target) return { ok: false, message: 'Este acesso não tem um e-mail cadastrado. Peça para a gerência conferir o cadastro no F5.' };
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const { data: status, error } = await db().rpc('f5_fiore_code_issue', { p_contact: who.contactId, p_master: who.masterId, p_hash: hashCode(who.contactId, code) });
  if (error) return { ok: false, message: 'Não consegui gerar o código agora.' };
  if (status === 'aguarde') return { ok: false, message: 'Um código acabou de ser enviado. Peça para a pessoa olhar o e-mail (e o spam) antes de pedir outro.' };
  if (status === 'limite') return { ok: false, message: 'Muitos códigos pedidos. Tente de novo em uma hora ou confirme com a senha no F5, aba Fiore.' };
  const mail = identityCodeMail(code, target.name);
  if (!(await sendMail(target.email, mail.subject, mail.html))) return { ok: false, message: 'Não consegui enviar o e-mail. A pessoa pode confirmar com a senha no F5, aba Fiore.' };
  return { ok: true, message: `Código enviado para ${mask(target.email)}, vale 10 minutos. Peça para a pessoa responder com os 6 números e chame confirm_identity.` };
}

export async function confirmIdentityCode(who: Who, raw: unknown): Promise<{ ok: boolean; message: string }> {
  const code = String(raw || '').replace(/\D/g, '');
  if (code.length !== 6) return { ok: false, message: 'O código tem 6 números.' };
  const { data: status, error } = await db().rpc('f5_fiore_code_check', { p_contact: who.contactId, p_master: who.masterId, p_hash: hashCode(who.contactId, code), p_days: VERIFY_DAYS });
  if (error) return { ok: false, message: 'Não consegui conferir o código agora.' };
  if (status === 'ok') return { ok: true, message: `Identidade confirmada por ${VERIFY_DAYS} dias. Pode responder o que a pessoa pediu.` };
  if (status === 'errado') return { ok: false, message: 'Código errado. Peça para conferir o e-mail mais recente.' };
  if (status === 'bloqueado') return { ok: false, message: 'Tentativas esgotadas para este código. Envie um novo com send_identity_code.' };
  return { ok: false, message: 'O código venceu ou não foi pedido. Envie um novo com send_identity_code.' };
}
