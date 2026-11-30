// Limpa tarefas e compromissos PENDENTES que ficaram órfãos de regra:
//  - lead perdido (etapa isLoss / 'lost') ou removido do funil;
//  - lead cujo contato virou colaborador ou fornecedor.
// Tarefas concluídas e compromissos realizados NÃO são tocados (histórico real).
//
// Uso:
//   node scripts/cleanup-orphan-tasks.mjs                  -> simula no staging (.env.local), não apaga nada
//   node scripts/cleanup-orphan-tasks.mjs --apply          -> apaga no staging
//   node scripts/cleanup-orphan-tasks.mjs --env=.env --confirm-production [--apply]  -> produção (só o responsável)
import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const envFile = (args.find(a => a.startsWith('--env=')) || '--env=.env.local').slice(6);
const confirmProd = args.includes('--confirm-production');

const env = {};
const envPath = path.resolve(__dirname, '..', envFile);
if (!fs.existsSync(envPath)) { console.error(`Arquivo ${envFile} não encontrado.`); process.exit(1); }
for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#') || !t.includes('=')) continue;
  const i = t.indexOf('=');
  env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '');
}
const url = env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('VITE_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausente.'); process.exit(1); }
const isProd = url.includes('isclgcnxzkzdztrwfxng');
if (isProd && !confirmProd) { console.error('Banco de PRODUÇÃO detectado. Use --confirm-production para continuar.'); process.exit(1); }

const db = createClient(url, key, { auth: { persistSession: false } });
const TASK_CLOSED = ['completed', 'no_result', 'no_show', 'cancelled'];
const APPT_PENDING = ['scheduled', 'confirmed', 'rescheduled', 'reschedule_target'];
const last8 = p => String(p || '').replace(/\D/g, '').slice(-8);

async function all(table, select, build = q => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(db.from(table).select(select)).range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const funnels = await all('commercial_funnels', 'id, stages');
const lossStages = new Map(funnels.map(f => [f.id, new Set((Array.isArray(f.stages) ? f.stages : []).filter(s => s?.isLoss).map(s => s.id))]));
const extraContacts = await all('contacts', 'id, master_id, primary_phone_digits, secondary_phone_digits, is_supplier, is_collaborator', q => q.or('is_supplier.eq.true,is_collaborator.eq.true'));
const extraByMaster = new Map();
for (const c of extraContacts) {
  const set = extraByMaster.get(c.master_id) || new Set();
  [c.primary_phone_digits, c.secondary_phone_digits].map(last8).filter(k => k.length === 8).forEach(k => set.add(k));
  set.add(`contact:${c.id}`);
  extraByMaster.set(c.master_id, set);
}

const leads = await all('leads', 'id, master_id, name, phone, stage, funnel_id, contact_id, custom_field_values');
const reasonByLead = new Map();
for (const l of leads) {
  const extra = extraByMaster.get(l.master_id);
  let reason = null;
  if (l.stage === 'lost' || lossStages.get(l.funnel_id)?.has(l.stage)) reason = 'perdido';
  else if (l.custom_field_values?.is_removed_from_funnel) reason = 'removido do funil';
  if (extra && ((l.contact_id && extra.has(`contact:${l.contact_id}`)) || extra.has(last8(l.phone)))) reason = 'colaborador/fornecedor';
  if (reason) reasonByLead.set(l.id, { reason, name: l.name });
}

const leadIds = Array.from(reasonByLead.keys());
const tasks = [];
const appts = [];
for (let i = 0; i < leadIds.length; i += 200) {
  const chunk = leadIds.slice(i, i + 200);
  const { data: t } = await db.from('admin_tasks').select('id, lead_id, title, status, due_date').in('lead_id', chunk).not('status', 'in', `(${TASK_CLOSED.join(',')})`);
  tasks.push(...(t || []));
  const { data: a } = await db.from('appointments').select('id, lead_id, title, status, date').in('lead_id', chunk).in('status', APPT_PENDING);
  appts.push(...(a || []));
}

console.log(`Banco: ${isProd ? 'PRODUÇÃO' : 'staging'} | modo: ${apply ? 'APAGAR' : 'simulação'}`);
console.log(`Leads na regra: ${leadIds.length} | tarefas pendentes: ${tasks.length} | compromissos pendentes: ${appts.length}\n`);
for (const t of tasks) {
  const r = reasonByLead.get(t.lead_id);
  console.log(`[tarefa] ${t.title} (${t.status}, ${t.due_date || 'sem data'}) | lead: ${r.name} | motivo: ${r.reason}`);
}
for (const a of appts) {
  const r = reasonByLead.get(a.lead_id);
  console.log(`[compromisso] ${a.title} (${a.status}, ${a.date || 'sem data'}) | lead: ${r.name} | motivo: ${r.reason}`);
}

if (apply) {
  for (let i = 0; i < tasks.length; i += 200) await db.from('admin_tasks').delete().in('id', tasks.slice(i, i + 200).map(t => t.id));
  for (let i = 0; i < appts.length; i += 200) await db.from('appointments').delete().in('id', appts.slice(i, i + 200).map(a => a.id));
  console.log('\nRemovidos.');
} else {
  console.log('\nNada foi apagado. Rode com --apply para remover.');
}
