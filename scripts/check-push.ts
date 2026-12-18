/**
 * Checagem das notificações push: quem recebe, isolamento entre Masters, preferências e aparelho morto. Roda SÓ contra o staging.
 *   npx tsx scripts/check-push.ts
 * Pré-requisito: dados de scripts/check-agent-isolation.ts. O envio é simulado; cria registros temporários e os apaga no fim.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL.includes('isclgcnxzkzdztrwfxng')) {
  console.error('Abortado: este teste só roda no staging.');
  process.exit(1);
}

const db = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
const MASTER = 'd0000000-0000-0000-0000-000000000001';
const VENUE = 'a1111111-1111-1111-1111-111111111111';
const FUNNEL = 'aa000000-0000-4000-8000-0000000000a1';

let failures = 0;
const check = (label: string, ok: boolean, info: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${label}${!ok && info ? `  → ${JSON.stringify(info)}` : ''}`);
};
const must = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

async function main() {
  const { dispatchEvent } = await import('../api/_handlers/push.js');
  const other = must(await db.from('collaborators').select('id').eq('role', 'master').neq('id', MASTER).limit(1))![0].id;
  const leadId = randomUUID(), activityId = randomUUID(), apptId = randomUUID();
  const endpoints = { mine: `https://push.test/${randomUUID()}`, other: `https://push.test/${randomUUID()}` };
  const sent: { endpoint: string; content: any }[] = [];
  let gone = false;
  const send = async (s: { endpoint: string }, payload: string) => {
    if (gone) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push({ endpoint: s.endpoint, content: JSON.parse(payload) });
  };
  try {
    must(await db.from('push_subscriptions').insert([
      { master_id: MASTER, collaborator_id: MASTER, endpoint: endpoints.mine, p256dh: 'x', auth: 'y' },
      { master_id: other, collaborator_id: other, endpoint: endpoints.other, p256dh: 'x', auth: 'y' },
    ]));
    // Lead sem dono: quem recebe é a gestão da própria conta
    must(await db.from('leads').insert({ id: leadId, master_id: MASTER, venue_id: VENUE, funnel_id: FUNNEL, name: 'Teste Push', phone: '5521900000000', stage: 'novo' }));
    must(await db.from('lead_activities').insert({ id: activityId, lead_id: leadId, master_id: MASTER, type: 'contact', title: 'Mensagem recebida no WhatsApp', text: 'Oi, tudo bem?', author_name: 'Cliente (WhatsApp)', status: 'delivered', timestamp: new Date().toISOString() }));
    must(await db.from('leads').update({ created_at: new Date(Date.now() - 3_600_000).toISOString() }).eq('id', leadId));

    await dispatchEvent('lead', leadId, send);
    check('lead novo chega à gestão da conta', sent.some(s => s.endpoint === endpoints.mine && s.content.title === 'Novo lead para você'), sent);
    await dispatchEvent('message', activityId, send);
    check('mensagem chega com o nome e o texto', sent.some(s => s.content.title === 'Teste Push' && s.content.body === 'Oi, tudo bem?'), sent);
    check('nada chega à outra conta', !sent.some(s => s.endpoint === endpoints.other), sent);

    must(await db.from('appointments').insert({ id: apptId, venue_id: VENUE, lead_id: leadId, lead_name: 'Teste Push', title: 'Visita', category: 'visit', date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), time: '15:00', responsible_collaborator_id: MASTER }));
    const notes = must(await db.from('notifications').select('id, recipient_id, title').eq('entity_id', apptId));
    check('agendamento vira uma notificação para o responsável', notes!.length === 1 && notes![0].recipient_id === MASTER, notes);
    sent.length = 0;
    await dispatchEvent('notification', notes![0].id, send);
    check('a notificação do agendamento é enviada', sent.length === 1 && sent[0].content.title === 'Agendamento marcado', sent);

    const before = must(await db.from('notification_prefs').select('muted_types').eq('collaborator_id', MASTER).maybeSingle());
    must(await db.from('notification_prefs').upsert({ collaborator_id: MASTER, master_id: MASTER, muted_types: ['message'] }));
    sent.length = 0;
    await dispatchEvent('message', activityId, send);
    check('tipo silenciado não é enviado', sent.length === 0, sent);
    if (before) must(await db.from('notification_prefs').update({ muted_types: before.muted_types }).eq('collaborator_id', MASTER));
    else must(await db.from('notification_prefs').delete().eq('collaborator_id', MASTER));

    gone = true;
    await dispatchEvent('lead', leadId, send);
    const left = must(await db.from('push_subscriptions').select('endpoint').in('endpoint', Object.values(endpoints)));
    check('aparelho que não existe mais é removido (só o da conta)', left!.length === 1 && left![0].endpoint === endpoints.other, left);
  } finally {
    await db.from('push_subscriptions').delete().in('endpoint', Object.values(endpoints));
    await db.from('notifications').delete().in('entity_id', [apptId, leadId]);
    await db.from('appointments').delete().eq('id', apptId);
    await db.from('lead_activities').delete().eq('lead_id', leadId);
    await db.from('leads').delete().eq('id', leadId);
  }
  console.log(failures ? `\n${failures} falha(s)` : '\nPush OK');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
