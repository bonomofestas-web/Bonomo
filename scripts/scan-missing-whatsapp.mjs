// Varredura SÓ LEITURA: conversas do WhatsApp (UAZAPI) que podem não ter chegado ao sistema.
//
// Uso: node scripts/scan-missing-whatsapp.mjs [--prod] [--days 30] [--out relatorio.md]
//
// Para cada instância ativa (sources.type = whatsapp_api), lista as conversas com mensagem nos últimos N dias
// e compara com o banco (mesmo Master, pelo telefone):
//   - conversa sem lead e sem contato no sistema
//   - última mensagem no WhatsApp mais nova que a última registrada no lead (diferença > 10 min)
// Não grava nada: nem no banco, nem na UAZAPI.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const PROD = process.argv.includes('--prod');
const DAYS = Number(arg('--days', '30'));
const OUT = arg('--out', 'varredura-whatsapp.md');
const GAP_MS = 10 * 60 * 1000;

const env = Object.fromEntries(
  fs.readFileSync(PROD ? '.env' : '.env.local', 'utf8').split('\n')
    .map(l => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
    .map(m => [m[1], m[2].trim().replace(/^['"]|['"]$/g, '')]),
);
const url = env.VITE_SUPABASE_URL;
if (PROD !== url.includes('isclgcnxzkzdztrwfxng')) throw new Error(`Ambiente inesperado: --prod=${PROD} URL=${url}`);
const UAZ = String(env.UAZAPI_SERVER_URL || env.VITE_UAZAPI_SERVER_URL || 'https://f5system.uazapi.com').replace(/\/$/, '');
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const since = Date.now() - DAYS * 86400000;
const key8 = p => String(p || '').replace(/\D/g, '').slice(-8);
const toMs = v => { const n = Number(v || 0); return n > 1e11 ? n : n * 1000; };
const fmt = ms => (ms ? new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const mask = p => { const d = String(p || '').replace(/\D/g, ''); return d.length > 6 ? `${d.slice(0, 4)}****${d.slice(-4)}` : d; };

async function listChats(token) {
  const out = [];
  for (let offset = 0; offset < 5000; offset += 200) {
    let res;
    for (let a = 0; a < 4; a++) {
      res = await fetch(`${UAZ}/chat/find`, { method: 'POST', headers: { 'Content-Type': 'application/json', token }, body: JSON.stringify({ compact: true, sort: '-wa_lastMsgTimestamp', limit: 200, offset }) });
      if (res.status !== 429) break;
      await new Promise(r => setTimeout(r, 1500 * 2 ** a));
    }
    if (!res.ok) { if (offset === 0) throw new Error(`UAZAPI ${res.status}`); break; }
    const data = await res.json();
    const chats = Array.isArray(data) ? data : (data.chats || data.data || []);
    if (!chats.length) break;
    let older = false;
    for (const c of chats) {
      const last = toMs(c.wa_lastMsgTimestamp || c.wa_lastMessageTimestamp);
      if (last && last < since) { older = true; continue; }
      out.push(c);
    }
    if (older || chats.length < 200) break;
  }
  return out;
}

const { data: sources } = await db.from('sources').select('id, name, venue_id, master_id, whatsapp_instance_id, configuration, status').eq('type', 'whatsapp_api').eq('status', 'active');
const { data: venues } = await db.from('venues').select('id, name, master_id');
const { data: masters } = await db.from('collaborators').select('id, name').eq('role', 'master');

const lines = [`# Varredura de mensagens do WhatsApp (${PROD ? 'produção' : 'staging'})`, '', `Período: últimos ${DAYS} dias · gerado em ${fmt(Date.now())}`, ''];
const summary = [];
const cacheLeads = new Map();

for (const s of sources || []) {
  const token = s.whatsapp_instance_id || s.configuration?.token || s.configuration?.instanceToken;
  const venue = venues.find(v => v.id === s.venue_id);
  const masterId = s.master_id || venue?.master_id;
  const masterName = masters.find(m => m.id === masterId)?.name || '?';
  if (!token || !masterId) { summary.push({ s, error: 'sem token ou conta' }); continue; }

  if (!cacheLeads.has(masterId)) {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from('leads').select('id, code, name, phone, last_message_at, source_id').eq('master_id', masterId).range(from, from + 999);
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const { data: contacts } = await db.from('contacts').select('primary_phone, secondary_phone, is_supplier, is_collaborator').eq('master_id', masterId).is('deleted_at', null).limit(20000);
    cacheLeads.set(masterId, { leads: all, contacts: contacts || [] });
  }
  const { leads, contacts } = cacheLeads.get(masterId);
  const byPhone = new Map();
  leads.forEach(l => { const k = key8(l.phone); if (k.length === 8) byPhone.set(k, [...(byPhone.get(k) || []), l]); });
  const contactPhones = new Map();
  contacts.forEach(c => [c.primary_phone, c.secondary_phone].forEach(p => { const k = key8(p); if (k.length === 8) contactPhones.set(k, c); }));

  let chats;
  try { chats = await listChats(token); } catch (e) { summary.push({ s, masterName, error: e.message }); continue; }

  const noLead = [];
  const behind = [];
  let checked = 0;
  for (const c of chats) {
    const jid = String(c.wa_chatid || c.id || '');
    if (/@g\.us|@newsletter|@broadcast/.test(jid)) continue;
    const phone = String(c.phone || jid.replace(/@.*$/, '')).replace(/\D/g, '');
    const k = key8(phone);
    if (k.length !== 8) continue;
    checked += 1;
    const last = toMs(c.wa_lastMsgTimestamp || c.wa_lastMessageTimestamp);
    const found = byPhone.get(k) || [];
    if (!found.length) {
      const ct = contactPhones.get(k);
      noLead.push({ phone, name: c.wa_name || c.wa_contactName || c.name || '', last, kind: ct ? (ct.is_supplier ? 'fornecedor' : ct.is_collaborator ? 'colaborador' : 'contato sem lead') : 'não cadastrado' });
      continue;
    }
    let dbLast = Math.max(...found.map(l => (l.last_message_at ? new Date(l.last_message_at).getTime() : 0)));
    if (last && last - dbLast > GAP_MS) {
      // confirma pela última mensagem realmente gravada (o resumo do lead pode não ter sido atualizado)
      const { data: act } = await db.from('lead_activities').select('timestamp').in('lead_id', found.map(l => l.id)).eq('type', 'contact').order('timestamp', { ascending: false }).limit(1);
      if (act?.[0]?.timestamp) dbLast = Math.max(dbLast, new Date(act[0].timestamp).getTime());
      if (last - dbLast > GAP_MS) behind.push({ phone, lead: found[0], last, dbLast });
    }
  }
  summary.push({ s, masterName, venue: venue?.name, chats: checked, noLead: noLead.length, behind: behind.length });

  lines.push(`## ${s.name} · ${venue?.name || '—'} · conta ${masterName}`, '', `Conversas com mensagem no período: **${checked}** · sem lead: **${noLead.length}** · com mensagem mais nova no WhatsApp do que no sistema: **${behind.length}**`, '');
  if (behind.length) {
    lines.push('| Lead | Telefone | Última no WhatsApp | Última no sistema |', '|---|---|---|---|');
    behind.sort((a, b) => b.last - a.last).forEach(b => lines.push(`| ${b.lead.code} ${b.lead.name || ''} | ${mask(b.phone)} | ${fmt(b.last)} | ${fmt(b.dbLast)} |`));
    lines.push('');
  }
  const realNoLead = noLead.filter(n => n.kind === 'não cadastrado' || n.kind === 'contato sem lead');
  if (realNoLead.length) {
    lines.push('Conversas sem lead no sistema:', '', '| Nome no WhatsApp | Telefone | Última mensagem | Situação |', '|---|---|---|---|');
    realNoLead.sort((a, b) => b.last - a.last).forEach(n => lines.push(`| ${n.name.replace(/\|/g, ' ')} | ${mask(n.phone)} | ${fmt(n.last)} | ${n.kind} |`));
    lines.push('');
  }
}

lines.splice(4, 0, '| Instância | Unidade | Conta | Conversas | Sem lead | Atrasadas |', '|---|---|---|---|---|---|',
  ...summary.map(x => x.error ? `| ${x.s.name} | — | ${x.masterName || '—'} | erro: ${x.error} | | |` : `| ${x.s.name} | ${x.venue || '—'} | ${x.masterName} | ${x.chats} | ${x.noLead} | ${x.behind} |`), '');
fs.writeFileSync(OUT, lines.join('\n'));
summary.forEach(x => console.log(x.error ? `${x.s.name}: ERRO ${x.error}` : `${x.s.name} (${x.venue}, ${x.masterName}): ${x.chats} conversas · sem lead ${x.noLead} · atrasadas ${x.behind}`));
console.log(`\nRelatório: ${OUT}`);
