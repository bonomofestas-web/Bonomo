import { createClient } from '@supabase/supabase-js';
import { sendMail } from './mail.js';

/**
 * Avisos por e-mail da assinatura (vencimento, atraso, somente leitura, conta encerrando, exclusão próxima).
 * Roda no cron diário já existente. Sem RESEND_API_KEY/RESEND_FROM nada é enviado e o aviso fica pendente por 3 dias.
 */
const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const br = (v?: string | null) => (v ? new Date(v.length === 10 ? `${v}T12:00:00` : v).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
const brl = (n?: number | null) => (n ? Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '');

interface Notice { id: string; kind: string; email: string; name: string; due_date?: string; amount?: number; access_until?: string; delete_on?: string }

const template = (n: Notice): { subject: string; body: string } | null => {
  switch (n.kind) {
    case 'due_soon': return { subject: 'Sua assinatura do F5 System vence em 3 dias', body: `A cobrança de ${brl(n.amount)} vence em ${br(n.due_date)}. Para renovar ou tirar dúvidas, fale com o suporte dentro do sistema.` };
    case 'overdue': return { subject: 'Sua assinatura do F5 System venceu', body: `A cobrança de ${brl(n.amount)} venceu em ${br(n.due_date)}. Você tem 7 dias para regularizar sem perder nada; depois a conta fica em modo somente leitura (você vê tudo, mas não registra nada novo).` };
    case 'readonly': return { subject: 'Sua conta do F5 System está em modo somente leitura', body: 'A assinatura segue em atraso, por isso a conta agora só permite consulta. Regularize com o suporte e tudo volta ao normal na hora. Seus dados continuam guardados.' };
    case 'closing_soon': return { subject: 'Sua conta do F5 System será encerrada em 3 dias', body: `Você pediu o cancelamento. O acesso vai até ${br(n.access_until)}. Depois a conta fica encerrada por 30 dias e pode ser reativada nesse prazo. Se desistiu, é só reativar em Configurações > Assinatura.` };
    case 'closed': return { subject: 'Sua conta do F5 System foi encerrada', body: `A conta está encerrada e pode ser reativada até ${br(n.delete_on)}. Depois dessa data todos os dados são apagados sem possibilidade de recuperação. Para reativar, entre no sistema e clique em "Reativar minha conta".` };
    case 'delete_7d': return { subject: 'Seus dados do F5 System serão apagados em 7 dias', body: `Em ${br(n.delete_on)} a conta e todos os dados serão apagados de vez. Para manter, entre e reative a conta antes dessa data. Para guardar uma cópia, baixe seus dados em Configurações > Privacidade e dados.` };
    case 'delete_1d': return { subject: 'Seus dados do F5 System serão apagados amanhã', body: `Esta é a última chance: em ${br(n.delete_on)} a conta e todos os dados serão apagados sem possibilidade de recuperação. Entre e reative a conta se quiser mantê-la.` };
    default: return null;
  }
};

export async function runBillingNotices(): Promise<{ found: number; sent: number }> {
  const url = process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return { found: 0, sent: 0 };
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc('f5_billing_notices_collect');
  if (error || !Array.isArray(data)) return { found: 0, sent: 0 };
  const appUrl = (process.env.APP_URL || 'https://app.sistemaf5.com.br').trim();
  let sent = 0;
  for (const n of data as Notice[]) {
    const t = template(n);
    if (!t || !n.email) continue;
    const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a"><h2 style="margin:0 0 12px">${esc(t.subject)}</h2>
<p style="line-height:1.5">Olá, ${esc(n.name || '')}.</p><p style="line-height:1.5">${esc(t.body)}</p>
<p style="margin:24px 0"><a href="${esc(appUrl)}" style="background:#0ea5e9;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">Abrir o F5 System</a></p></div>`;
    if (await sendMail(n.email, t.subject, html)) {
      await db.rpc('f5_billing_notice_sent', { p_id: n.id });
      sent++;
    }
  }
  return { found: data.length, sent };
}
