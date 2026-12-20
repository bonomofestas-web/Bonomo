import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { passesCaptcha } from './_handlers/turnstile.js';
import { createInvite, validInvite } from './_handlers/invite-token.js';
import { requireUser } from './_handlers/require-user.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  try {
    // Gera a assinatura do link de primeiro acesso: só gerência ou acima, e só para alguém da própria conta
    if (req.body?.action === 'invite_link') {
      const caller = await requireUser(req);
      if (!caller) return res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
      const targetId = String(req.body?.collabId || '');
      const { data: people } = await supabase.from('collaborators').select('id, master_id, role, is_dev, permissions').in('id', [caller.id, targetId]);
      const me = people?.find((c: any) => c.id === caller.id);
      const target = people?.find((c: any) => c.id === targetId);
      const perms = (c: any): string[] => (Array.isArray(c?.permissions) ? c.permissions.map(String) : []);
      const isTop = (c: any) => c?.is_dev === true || c?.id === caller.masterId
        || ['master', 'dev', 'diretor', 'diretoria'].includes(String(c?.role || '').toLowerCase())
        || perms(c).some(p => p.startsWith('jobrole:diretoria:'));
      const isManager = isTop(me) || ['admin', 'gerencia', 'gerente'].includes(String(me?.role || '').toLowerCase())
        || perms(me).some(p => p === 'sector:gerencia' || p.startsWith('jobrole:gerencia:'));
      if (!target || target.master_id !== caller.masterId || !isManager || (isTop(target) && !isTop(me))) {
        return res.status(403).json({ success: false, error: 'Sem permissão para gerar o link deste colaborador.' });
      }
      return res.status(200).json({ success: true, ...createInvite(target.id) });
    }

    const { email, collabId, password, invite } = req.body || {};

    const cleanEmail = (email && typeof email === 'string') ? email.trim().toLowerCase() : '';
    const cleanId = (collabId && typeof collabId === 'string') ? collabId.trim() : '';
    const cleanPassword = (password && typeof password === 'string') ? password.trim() : '';

    if (!cleanPassword || cleanPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'A senha deve conter no mínimo 6 caracteres.' });
    }

    if (!cleanEmail && !cleanId) {
      return res.status(400).json({ success: false, error: 'Identificador ou e-mail do colaborador é obrigatório.' });
    }

    // Sem sessão válida, esta rota serve para testar senhas: exige captcha
    const bearer = String(req.headers.authorization || '').startsWith('Bearer ') ? String(req.headers.authorization).slice(7).trim() : '';
    const signedIn = bearer ? Boolean((await supabase.auth.getUser(bearer)).data?.user) : false;
    if (!signedIn && !(await passesCaptcha(req, req.body?.turnstileToken, 'first_access'))) {
      return res.status(403).json({ success: false, error: 'Não foi possível confirmar que você é uma pessoa. Recarregue a página e tente de novo.' });
    }

    // 1. Localiza o colaborador na tabela 'collaborators' (por ID ou por e-mail)
    let collabRecord: any = null;

    if (cleanEmail) {
      const { data: byEmail } = await supabase
        .from('collaborators')
        .select('*')
        .ilike('email', cleanEmail.replace(/[\\%_]/g, '\\$&'))
        .limit(1);
      if (byEmail && byEmail.length > 0) {
        collabRecord = byEmail[0];
      }
    }

    if (!collabRecord && cleanId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
      if (isUuid) {
        const { data: byId } = await supabase
          .from('collaborators')
          .select('*')
          .eq('id', cleanId)
          .limit(1);
        if (byId && byId.length > 0) {
          collabRecord = byId[0];
        }
      }
    }

    if (!collabRecord) {
      return res.status(404).json({
        success: false,
        error: 'Colaborador não encontrado na base de dados. Verifique o e-mail ou contate a gerência.'
      });
    }

    if (collabRecord.active === false) {
      return res.status(403).json({
        success: false,
        error: 'Esta conta de colaborador foi desativada pela gerência.'
      });
    }

    const effectiveEmail = (collabRecord.email || cleanEmail).trim().toLowerCase();

    const { data: listData } = await supabase.auth.admin.listUsers({ perPage: 1000 });
    const existingAuthUser = listData?.users?.find((u: any) => u.email?.toLowerCase() === effectiveEmail);

    // ── PROVA OBRIGATÓRIA: antes esta rota trocava a senha de QUALQUER conta só com o e-mail. ─────────────
    // Aceita: (a) sessão do próprio usuário (link/código de recuperação do Supabase Auth);
    // (c) senha atual correta (autorreparo do login); (d) conta nunca ativada, só com o link de primeiro acesso assinado pelo servidor.
    // NÃO aceita código da tabela password_reset_codes: ele é gerado no navegador e qualquer um pode inserir.
    let hasProof = false;
    const authHeader = String(req.headers.authorization || '');
    const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (accessToken) {
      const { data: sessionUser } = await supabase.auth.getUser(accessToken);
      if (sessionUser?.user?.email?.toLowerCase() === effectiveEmail) hasProof = true;
    }
    // O hash da senha fica em collaborator_secrets (fora do alcance do navegador). Sem texto puro.
    const { data: secretRow, error: secretErr } = await supabase.from('collaborator_secrets').select('password_hash').eq('collaborator_id', collabRecord.id).maybeSingle();
    // Compatível com o banco antes da migração de segurança (hash ainda em collaborators.password)
    const legacyHash = typeof collabRecord.password === 'string' && /^\$2[aby]\$/.test(collabRecord.password);
    const hasStoredPassword = Boolean(secretRow?.password_hash) || legacyHash || Boolean(secretErr && collabRecord.password);
    if (!hasProof && hasStoredPassword) {
      const { data: isMatch } = await supabase.rpc('verify_collaborator_password', { email_input: effectiveEmail, password_input: cleanPassword });
      if (isMatch) hasProof = true;
    }
    if (!hasProof && !hasStoredPassword && (!existingAuthUser || !existingAuthUser.last_sign_in_at) && validInvite(collabRecord.id, invite)) {
      hasProof = true;
    }
    if (!hasProof) {
      return res.status(403).json({ success: false, error: 'Não foi possível confirmar a identidade. Peça um novo link de acesso à gerência ou use "Esqueceu a senha?".' });
    }

    // 2. Atualiza ou cria a conta no Supabase Auth com permissão administrativa (Admin API)
    let authUpdated = false;
    try {

      if (existingAuthUser) {
        // Usuário já existe no Auth: atualiza a senha e confirma o e-mail
        const { error: updateAuthErr } = await supabase.auth.admin.updateUserById(existingAuthUser.id, {
          password: cleanPassword,
          email_confirm: true,
          user_metadata: {
            name: collabRecord.name,
            role: collabRecord.role,
            master_id: collabRecord.master_id,
          }
        });
        if (!updateAuthErr) authUpdated = true;
      } else {
        // Usuário não existe no Auth: cria usuário com senha e confirmação automática
        const { error: createAuthErr } = await supabase.auth.admin.createUser({
          email: effectiveEmail,
          password: cleanPassword,
          email_confirm: true,
          user_metadata: {
            name: collabRecord.name,
            role: collabRecord.role,
            master_id: collabRecord.master_id,
          }
        });
        if (!createAuthErr) authUpdated = true;
      }
    } catch (authErr) {
      console.warn('[activate-collaborator] Aviso na sincronização do Supabase Auth:', authErr);
    }

    // 3. Atualiza o registro na tabela 'collaborators' (is_first_access = false, ativação e senha)
    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      password: cleanPassword,
      is_first_access: false,
      active: true,
      activated_at: nowIso,
      last_login_at: nowIso,
      updated_at: nowIso,
    };

    const { error: updateCollabErr } = await supabase
      .from('collaborators')
      .update(updatePayload)
      .eq('id', collabRecord.id);

    if (updateCollabErr) {
      console.error('[activate-collaborator] Erro ao atualizar colaboradores:', updateCollabErr);
      return res.status(500).json({
        success: false,
        error: 'Falha ao registrar a nova senha no banco de dados.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Conta ativada com sucesso!',
      email: effectiveEmail,
      collabId: collabRecord.id,
      name: collabRecord.name,
      role: collabRecord.role,
      authUpdated,
    });
  } catch (err: any) {
    console.error('Erro em /api/activate-collaborator:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Erro interno ao ativar colaborador.' });
  }
}
