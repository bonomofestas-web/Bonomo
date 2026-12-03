/**
 * Checagem de isolamento dos agentes de IA (MCP). Roda SÓ contra o staging.
 *   npx tsx scripts/check-agent-isolation.ts                 → chama o handler local (api/_handlers/mcp.ts) direto
 *   MCP_URL=https://<preview>/api/mcp npx tsx scripts/...    → chama o endpoint publicado (preview da Vercel)
 *
 * Usa dados fictícios fixos (funis "Teste IA A/B/Pós" no Master de teste) e cria agentes/chaves de teste,
 * revogando as chaves no fim. Falha (exit 1) se qualquer tool alcançar lead de outro funil ou de outro Master.
 * Nunca envia WhatsApp real: o funil de teste não tem número conectado.
 */
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'isclgcnxzkzdztrwfxng';
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
const URL = process.env.VITE_SUPABASE_URL || '';
if (!URL || URL.includes(PROD_REF) || (process.env.MCP_URL || '').includes('app.f5system')) {
  console.error('Abortado: este teste só roda no staging.');
  process.exit(1);
}
const db = createClient(URL, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });

const MASTER = 'd0000000-0000-0000-0000-000000000001';
const VENUE = 'a1111111-1111-1111-1111-111111111111';
const F_A = 'aa000000-0000-4000-8000-0000000000a1';
const F_B = 'aa000000-0000-4000-8000-0000000000b1';
const F_POS = 'aa000000-0000-4000-8000-0000000000c1';
const L_A1 = 'aa000000-0000-4000-8000-00000000a001';
const L_A2 = 'aa000000-0000-4000-8000-00000000a002';
const L_B1 = 'aa000000-0000-4000-8000-00000000b001';
const L_C1 = 'aa000000-0000-4000-8000-00000000c001';
const AG_COM = 'aa000000-0000-4000-8000-0000000a9e01';
const AG_POS = 'aa000000-0000-4000-8000-0000000a9e02';
const AG_BAD = 'aa000000-0000-4000-8000-0000000a9e03'; // comercial apontando para funil pós-venda (inválido)

async function seed() {
  await db.from('commercial_funnels').upsert([
    { id: F_A, name: 'Teste IA A', venue_id: VENUE, master_id: MASTER, is_post_sale: false, stages: [{ id: 'novo', name: 'Novo', order: 0 }, { id: 'qualificado', name: 'Qualificado', order: 1 }, { id: 'restrita', name: 'Restrita', order: 2, allowedCollaboratorIds: ['00000000-0000-0000-0000-000000000000'] }] },
    { id: F_B, name: 'Teste IA B', venue_id: VENUE, master_id: MASTER, is_post_sale: false, stages: [{ id: 'novo', name: 'Novo', order: 0 }] },
    { id: F_POS, name: 'Teste IA Pós', venue_id: VENUE, master_id: MASTER, is_post_sale: true, stages: [{ id: 'boas_vindas', name: 'Boas-vindas', order: 0 }, { id: 'briefing', name: 'Briefing', order: 1 }] },
  ], { onConflict: 'id', ignoreDuplicates: true });
  await db.from('leads').upsert([
    { id: L_A1, code: 'LEAD-TIAA0001', name: '[TESTE IA] Lead A1', phone: '5511900000001', stage: 'novo', funnel_id: F_A, venue_id: VENUE, master_id: MASTER },
    { id: L_A2, code: 'LEAD-TIAA0002', name: '[TESTE IA] Lead A2', phone: '5511900000002', stage: 'novo', funnel_id: F_A, venue_id: VENUE, master_id: MASTER },
    { id: L_B1, code: 'LEAD-TIAB0001', name: '[TESTE IA] Lead B1', phone: '5511900000003', stage: 'novo', funnel_id: F_B, venue_id: VENUE, master_id: MASTER },
    { id: L_C1, code: 'LEAD-TIAC0001', name: '[TESTE IA] Cliente Pós 1', phone: '5511900000004', stage: 'boas_vindas', funnel_id: F_POS, venue_id: VENUE, master_id: MASTER },
  ], { onConflict: 'id', ignoreDuplicates: true });
  const agent = (id: string, name: string, role: string, funnel: string) => ({
    id, email: `agente-${id}@agentes.f5system.local`, name, role, master_id: MASTER, venue_id: VENUE, venue_ids: [VENUE],
    active: true, is_first_access: false, is_agent: true, agent_funnel_id: funnel, agent_config: { instructions: 'Teste', max_messages_per_hour: 5 },
    permissions: [`dept:${role}`, `sector:${role}`],
  });
  await db.from('collaborators').upsert([
    agent(AG_COM, '[TESTE IA] Atendente Comercial', 'comercial', F_A),
    agent(AG_POS, '[TESTE IA] Atendente Pós', 'pos_venda', F_POS),
    agent(AG_BAD, '[TESTE IA] Agente inválido', 'comercial', F_POS),
  ], { onConflict: 'id' });
}

const createdKeys: string[] = [];
async function newKey(agentId: string, scopes: string[]) {
  const raw = `f5_sk_${randomBytes(32).toString('base64url')}`;
  const { data, error } = await db.from('collaborator_api_keys').insert({
    master_id: MASTER, collaborator_id: agentId, name: 'teste-isolamento', key_prefix: raw.slice(0, 12),
    key_hash: createHash('sha256').update(raw).digest('hex'), scopes,
  }).select('id').single();
  if (error) throw error;
  createdKeys.push(data.id);
  return { raw, id: data.id as string };
}

let handler: any = null;
async function rpc(key: string, method: string, params: any = {}): Promise<{ status: number; body: any }> {
  const payload = { jsonrpc: '2.0', id: 1, method, params };
  if (process.env.MCP_URL) {
    const r = await fetch(process.env.MCP_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}` }, body: JSON.stringify(payload) });
    return { status: r.status, body: await r.json().catch(() => null) };
  }
  handler ??= (await import('../api/_handlers/mcp.ts')).default;
  let status = 200; let text = '';
  const res: any = { statusCode: 200, setHeader() {}, end(t?: string) { status = this.statusCode; text = t || ''; } };
  await handler({ method: 'POST', headers: { authorization: `Bearer ${key}` }, query: {}, body: payload }, res);
  return { status, body: text ? JSON.parse(text) : null };
}
const call = async (key: string, name: string, args: any = {}) => {
  const r = await rpc(key, 'tools/call', { name, arguments: args });
  const res = r.body?.result;
  return { status: r.status, isError: Boolean(res?.isError), text: String(res?.content?.[0]?.text || r.body?.error?.message || '') };
};

let failures = 0;
const check = (label: string, ok: boolean, info = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${label}${!ok && info ? `  → ${info}` : ''}`);
};

async function main() {
  await seed();
  await db.from('agent_queue').delete().in('lead_id', [L_A1, L_A2, L_B1, L_C1]);
  await db.from('agent_lead_state').delete().in('lead_id', [L_A1, L_A2, L_B1, L_C1]);
  await db.from('collaborators').update({ active: true }).eq('id', AG_COM);
  // Lead de OUTRO Master (qualquer um) para tentar vazar
  const { data: foreign } = await db.from('leads').select('id, code').neq('master_id', MASTER).limit(1).maybeSingle();

  const all = ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read', 'whatsapp:send', 'agenda:write'];
  const com = await newKey(AG_COM, all);
  const pos = await newKey(AG_POS, all);
  const readOnly = await newKey(AG_COM, ['leads:read']);
  const bad = await newKey(AG_BAD, all);
  const revoked = await newKey(AG_COM, all);
  await db.from('collaborator_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', revoked.id);

  // Autenticação
  check('chave inexistente → 401', (await rpc('f5_sk_' + 'x'.repeat(43), 'tools/list')).status === 401);
  check('chave revogada → 401', (await rpc(revoked.raw, 'tools/list')).status === 401);
  check('área do agente diferente do tipo do funil → 401', (await rpc(bad.raw, 'tools/list')).status === 401);

  // Tools por modo e por escopo
  const toolsCom = ((await rpc(com.raw, 'tools/list')).body?.result?.tools || []).map((t: any) => t.name);
  const toolsPos = ((await rpc(pos.raw, 'tools/list')).body?.result?.tools || []).map((t: any) => t.name);
  const toolsRo = ((await rpc(readOnly.raw, 'tools/list')).body?.result?.tools || []).map((t: any) => t.name);
  check('comercial não vê get_contract', !toolsCom.includes('get_contract') && toolsCom.includes('send_whatsapp_text'));
  check('pós-venda vê get_contract', toolsPos.includes('get_contract'));
  check('chave só leitura não vê escrita', !toolsRo.includes('add_note') && !toolsRo.includes('send_whatsapp_text') && toolsRo.includes('list_leads'));
  check('chave só leitura não executa add_note', (await call(readOnly.raw, 'add_note', { lead: L_A1, text: 'x' })).isError);

  // Listagem só do próprio funil
  const listCom = await call(com.raw, 'list_leads', { limit: 100, include_archived: true });
  const idsCom = JSON.parse(listCom.text || '[]').map((l: any) => l.id);
  check('comercial lista só A1 e A2', idsCom.length === 2 && idsCom.includes(L_A1) && idsCom.includes(L_A2), JSON.stringify(idsCom));
  const listPos = await call(pos.raw, 'list_leads', { limit: 100, include_archived: true });
  const idsPos = JSON.parse(listPos.text || '[]').map((l: any) => l.id);
  check('pós-venda lista só C1', idsPos.length === 1 && idsPos[0] === L_C1, JSON.stringify(idsPos));
  const search = await call(com.raw, 'list_leads', { search: 'TESTE IA' });
  check('busca não atravessa funil', !search.text.includes(L_B1) && !search.text.includes(L_C1));

  // Conteúdo de WhatsApp só com a permissão whatsapp:read (nem o preview da última mensagem vaza)
  await db.from('leads').update({ last_message_text: 'PREVIA-SECRETA' }).eq('id', L_A1);
  const roList = await call(readOnly.raw, 'list_leads', { search: 'Lead A1' });
  const roLead = await call(readOnly.raw, 'get_lead', { lead: L_A1 });
  check('sem whatsapp:read a prévia da mensagem não aparece', !roList.text.includes('PREVIA-SECRETA') && !roLead.text.includes('PREVIA-SECRETA'), roList.text);
  const fullList = await call(com.raw, 'list_leads', { search: 'Lead A1' });
  check('com whatsapp:read a prévia aparece', fullList.text.includes('PREVIA-SECRETA'));
  await db.from('leads').update({ last_message_text: null }).eq('id', L_A1);

  // Toda tool com lead de outro funil / outro Master → não encontrado
  const targets: Array<[string, string]> = [['outro funil (B1 por id)', L_B1], ['outro funil (B1 por código)', 'LEAD-TIAB0001'], ['funil pós (C1)', L_C1]];
  if (foreign) targets.push(['outro Master (id)', foreign.id], ['outro Master (código)', foreign.code]);
  const leadTools: Array<[string, any]> = [
    ['get_lead', {}], ['get_conversation', {}], ['update_lead', { fields: { name: 'HACK' } }], ['move_lead_stage', { stage_id: 'novo' }],
    ['add_note', { text: 'HACK' }], ['create_task', { title: 'HACK' }], ['send_whatsapp_text', { text: 'HACK' }],
    ['finish_turn', {}], ['handoff_to_human', { summary: 'HACK' }],
    ['send_whatsapp_media', { type: 'image', url: 'https://example.com/a.jpg' }],
    ['add_lead_contact', { name: 'HACK', role: 'debutante' }],
    ['get_available_slots', { type: 'visit' }],
    ['book_appointment', { type: 'visit', date: '2030-01-10', time: '10:00' }],
    ['send_whatsapp_media', { type: 'document', file_name: 'x.txt', content_type: 'text/plain', base64: 'SEFDSw==' }],
    ['get_media_upload_link', { file_name: 'x.pdf' }],
  ];
  for (const [label, ref] of targets) {
    for (const [tool, extra] of leadTools) {
      const r = await call(com.raw, tool, { lead: ref, ...extra });
      check(`comercial ${tool} em ${label} bloqueado`, r.isError && /não encontrado/i.test(r.text) && !r.text.includes('SEGREDO'), r.text);
    }
  }
  const posCross = await call(pos.raw, 'get_lead', { lead: L_A1 });
  check('pós-venda não lê lead do comercial', posCross.isError && /não encontrado/i.test(posCross.text));
  const posContract = await call(pos.raw, 'get_contract', { lead: L_A1 });
  check('pós-venda get_contract em lead de outro funil bloqueado', posContract.isError);

  // Escritas no próprio funil + travas
  const upd = await call(com.raw, 'update_lead', { lead: L_A1, fields: { funnel_id: F_B, venue_id: 'x', master_id: 'x' } });
  check('update_lead ignora funnel/venue/master', upd.isError && /Nenhum campo/i.test(upd.text), upd.text);
  const upd2 = await call(com.raw, 'update_lead', { lead: L_A1, fields: { estimated_guests: 150, interest_service: 'Festa 15 anos' }, custom_fields: { origem_ia: 'teste' } });
  check('update_lead no próprio funil', !upd2.isError, upd2.text);
  const mv = await call(com.raw, 'move_lead_stage', { lead: L_A1, stage_id: 'qualificado' });
  check('move_lead_stage no próprio funil', !mv.isError, mv.text);
  const mvBad = await call(com.raw, 'move_lead_stage', { lead: L_A1, stage_id: 'boas_vindas' });
  check('move para etapa de outro funil bloqueado', mvBad.isError, mvBad.text);
  const mvR = await call(com.raw, 'move_lead_stage', { lead: L_A1, stage_id: 'restrita' });
  check('etapa restrita a outra pessoa bloqueada', mvR.isError, mvR.text);
  await call(com.raw, 'move_lead_stage', { lead: L_A1, stage_id: 'novo' });
  const note = await call(com.raw, 'add_note', { lead: 'LEAD-TIAA0001', text: 'Nota de teste do agente' });
  check('add_note por código no próprio funil', !note.isError, note.text);
  const taskBad = await call(com.raw, 'create_task', { lead: L_A1, title: 'Ligar', assign_to_id: MASTER });
  check('tarefa para fora da equipe do funil bloqueada', taskBad.isError, taskBad.text);
  const task = await call(com.raw, 'create_task', { lead: L_A1, title: 'Ligar para o lead (teste IA)', due_date: '2026-12-10' });
  check('create_task no próprio funil', !task.isError, task.text);
  const conv = await call(com.raw, 'get_conversation', { lead: L_A1 });
  check('get_conversation do próprio funil', !conv.isError && conv.text.includes('orçamento') && !conv.text.includes('SEGREDO'), conv.text);
  const noConvo = await call(com.raw, 'send_whatsapp_text', { lead: L_A2, text: 'oi' });
  check('envio para lead sem conversa bloqueado', noConvo.isError && /sem conversa/i.test(noConvo.text), noConvo.text);
  const noSrc = await call(com.raw, 'send_whatsapp_text', { lead: L_A1, text: 'oi' });
  check('envio sem número do funil bloqueado (nada sai)', noSrc.isError, noSrc.text);

  // ── Mídia por link ──
  const mediaActId = crypto.randomUUID();
  await db.from('lead_activities').insert({
    id: mediaActId, lead_id: L_A1, master_id: MASTER, type: 'contact', title: 'Mensagem recebida via WhatsApp',
    text: '[media:https://mmg.whatsapp.net/xyz.enc|audio] ', message_type: 'audio', author_name: 'Cliente', timestamp: new Date().toISOString(),
    metadata: { permanentR2Url: 'https://media.exemplo.com/whatsapp/teste.ogg', mediaMime: 'audio/ogg', transcription: 'quero orçamento para 150 pessoas' },
  });
  const convMedia = await call(com.raw, 'get_conversation', { lead: L_A1, limit: 5 });
  check('get_conversation entrega o link permanente da mídia (nunca o .enc do WhatsApp)',
    convMedia.text.includes('https://media.exemplo.com/whatsapp/teste.ogg') && !convMedia.text.includes('mmg.whatsapp.net') && convMedia.text.includes('quero orçamento para 150'), convMedia.text.slice(-400));
  await db.from('lead_activities').delete().eq('id', mediaActId);
  const mediaBadUrl = await call(com.raw, 'send_whatsapp_media', { lead: L_A1, type: 'image', url: 'https://127.0.0.1/a.jpg' });
  check('send_whatsapp_media recusa link interno', mediaBadUrl.isError, mediaBadUrl.text);
  const mediaNoSrc = await call(com.raw, 'send_whatsapp_media', { lead: L_A1, type: 'image', url: 'https://example.com/a.jpg' });
  check('send_whatsapp_media sem número do funil bloqueado (nada sai)', mediaNoSrc.isError, mediaNoSrc.text);

  // Mídia do agente: o F5 é intermediário (guarda, anexa e dispara); sem número no funil de teste nada sai nem é guardado
  const b64NoSrc = await call(com.raw, 'send_whatsapp_media', { lead: L_A1, type: 'document', file_name: 'teste.txt', content_type: 'text/plain', base64: Buffer.from('teste F5').toString('base64') });
  check('send_whatsapp_media base64 sem número do funil bloqueado', b64NoSrc.isError && /WhatsApp|conversa/i.test(b64NoSrc.text), b64NoSrc.text);
  const noFile = await call(com.raw, 'send_whatsapp_media', { lead: L_A1, type: 'image' });
  check('send_whatsapp_media sem arquivo recusado', noFile.isError && /url|base64/i.test(noFile.text), noFile.text);
  const linkNoSrc = await call(com.raw, 'get_media_upload_link', { lead: L_A1, file_name: 'video.mp4' });
  check('get_media_upload_link sem número do funil bloqueado', linkNoSrc.isError, linkNoSrc.text);
  const linkNoScope = await call(readOnly.raw, 'get_media_upload_link', { lead: L_A1, file_name: 'video.mp4' });
  check('get_media_upload_link exige whatsapp:send', linkNoScope.isError && /indispon/i.test(linkNoScope.text), linkNoScope.text);

  // ── Pessoas na ficha ──
  const { data: leadBefore } = await db.from('leads').select('contacts, event_type, estimated_guests, desired_period, event_year, decision_makers, debutante_name, visit_commitment, closer_id, closer_name').eq('id', L_A1).maybeSingle();
  const deb = await call(com.raw, 'add_lead_contact', { lead: L_A1, name: 'Júlia Teste', role: 'debutante', birth_date: '2012-05-10' });
  check('add_lead_contact adiciona a debutante', !deb.isError && /"added":true/.test(deb.text), deb.text);
  const debDup = await call(com.raw, 'add_lead_contact', { lead: L_A1, name: 'Mãe Teste', role: 'mae', phone: '5511900000001' });
  check('add_lead_contact recusa telefone já usado na ficha', debDup.isError, debDup.text);
  const { data: afterDeb } = await db.from('leads').select('contacts').eq('id', L_A1).maybeSingle();
  check('debutante gravada em leads.contacts', (afterDeb?.contacts || []).some((c: any) => c.name === 'Júlia Teste' && c.role === 'debutante'));

  // ── Agenda: unidade sem configuração → "não é possível" ──
  const { data: cfgBackup } = await db.from('venue_agenda_configs').select('*').eq('venue_id', VENUE).maybeSingle();
  await db.from('venue_agenda_configs').delete().eq('venue_id', VENUE);
  const noCfg = await call(com.raw, 'get_available_slots', { lead: L_A1, type: 'tasting' });
  check('sem agenda configurada → não é possível', !noCfg.isError && /"available":false/.test(noCfg.text) && /Não é possível fazer agendamento/.test(noCfg.text), noCfg.text);
  const noCfgBook = await call(com.raw, 'book_appointment', { lead: L_A1, type: 'tasting', date: '2030-01-10', time: '10:00' });
  check('book_appointment sem agenda não marca', !noCfgBook.isError && /"booked":false/.test(noCfgBook.text), noCfgBook.text);

  // ── Agenda configurada (temporária): horários, requisitos e marcação ──
  const days = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, { dayOfWeek: d, enabled: true, startTime: '09:00', endTime: '12:00', slotDurationMinutes: 60 }]));
  await db.from('venue_agenda_configs').insert({
    venue_id: VENUE, visits_rule: { enabledDays: [0, 1, 2, 3, 4, 5, 6], timeSlots: [], durationMinutes: 60, maxConcurrentPerSlot: 1, maxPaxPerSlot: 10, daySchedules: days },
    tastings_rule: {}, blackout_dates: [], closer_distribution_mode: 'round_robin', closer_ids: [], closer_next_index: 0, closer_auto_notify: false,
  });
  const slots = await call(com.raw, 'get_available_slots', { lead: L_A1, type: 'visit', days: 5 });
  const slotsBody = JSON.parse(slots.text || '{}');
  check('get_available_slots devolve horários da unidade', !slots.isError && slotsBody.available === true && slotsBody.days?.length > 0, slots.text);
  const tastingOff = await call(com.raw, 'get_available_slots', { lead: L_A1, type: 'tasting' });
  check('degustação não configurada → não é possível', /"available":false/.test(tastingOff.text), tastingOff.text);
  const pick = slotsBody.days?.find((d: any) => d.date > new Date().toISOString().slice(0, 10)) || slotsBody.days?.[0];
  await db.from('leads').update({ event_type: null, estimated_guests: null, desired_period: null, event_year: null, decision_makers: null, debutante_name: null, visit_commitment: null }).eq('id', L_A1);
  const missing = await call(com.raw, 'book_appointment', { lead: L_A1, type: 'visit', date: pick?.date, time: pick?.times?.[0], pax: 3 });
  check('book_appointment lista o que falta perguntar', /"booked":false/.test(missing.text) && /faltam_dados/.test(missing.text) && /convidados/i.test(missing.text), missing.text);
  await call(com.raw, 'update_lead', { lead: L_A1, fields: { event_type: '15 anos', estimated_guests: 150, desired_period: 'Maio', event_year: '2027', decision_makers: 'Mãe e pai' } });
  const booked = await call(com.raw, 'book_appointment', { lead: L_A1, type: 'visit', date: pick?.date, time: pick?.times?.[0], pax: 3 });
  const bookedBody = JSON.parse(booked.text || '{}');
  check('book_appointment marca a visita', !booked.isError && bookedBody.booked === true, booked.text);
  const { data: appts } = await db.from('appointments').select('id, venue_id, lead_id, date, time').eq('lead_id', L_A1).eq('date', pick?.date || '');
  check('agendamento gravado na agenda da unidade', (appts || []).some((a: any) => a.venue_id === VENUE && a.time === pick?.times?.[0]));
  const { data: bookTasks } = await db.from('admin_tasks').select('database_id, custom_type').eq('lead_id', L_A1).eq('created_by_id', AG_COM).eq('database_id', 'db_visits_tastings');
  check('tarefa da visita criada (Visitas & Degustações)', (bookTasks || []).length === 1, JSON.stringify(bookTasks));
  const { data: leadAfter } = await db.from('leads').select('visit_commitment').eq('id', L_A1).maybeSingle();
  check('compromisso de visita gravado no lead', leadAfter?.visit_commitment?.status === 'scheduled' && leadAfter?.visit_commitment?.date === pick?.date);
  const again = await call(com.raw, 'book_appointment', { lead: L_A1, type: 'visit', date: pick?.date, time: pick?.times?.[0], pax: 3 });
  check('não marca duas visitas para o mesmo cliente', /"booked":false/.test(again.text), again.text);
  // vaga lotada (máx. 1 por horário): o mesmo horário some da lista
  const slots2 = JSON.parse((await call(com.raw, 'get_available_slots', { lead: L_A1, type: 'visit', days: 5 })).text || '{}');
  const sameDay = slots2.days?.find((d: any) => d.date === pick?.date);
  check('horário ocupado deixa de aparecer', !sameDay || !sameDay.times.includes(pick?.times?.[0]), JSON.stringify(sameDay));

  // limpeza da agenda e da ficha
  await db.from('appointments').delete().eq('lead_id', L_A1);
  await db.from('admin_tasks').delete().eq('master_id', MASTER).eq('lead_id', L_A1).eq('created_by_id', AG_COM);
  await db.from('venue_agenda_configs').delete().eq('venue_id', VENUE);
  if (cfgBackup) await db.from('venue_agenda_configs').insert(cfgBackup);
  if (leadBefore) await db.from('leads').update(leadBefore).eq('id', L_A1);

  // Limpeza: tarefas criadas pelo teste e chaves
  await db.from('admin_tasks').delete().eq('master_id', MASTER).eq('lead_id', L_A1).eq('created_by_id', AG_COM);
  await db.from('collaborator_api_keys').update({ revoked_at: new Date().toISOString() }).in('id', createdKeys).is('revoked_at', null);

  console.log(failures ? `\n${failures} falha(s).` : '\nIsolamento OK.');
  process.exit(failures ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
