// Redistribui pela roleta do funil os leads que ficaram no nome de uma pessoa por engano (ex.: o Master).
//
// Uso:
//   node scripts/redistribute-master-leads.mjs --prod --from <colaborador_id> --out <arquivo.csv>           → SIMULAÇÃO (não grava)
//   node scripts/redistribute-master-leads.mjs --prod --from <colaborador_id> --out <arquivo.csv> --apply   → grava
//   Sem --prod usa o staging (.env.local).
//
// Regra (a mesma do webhook): configuração da unidade no funil (venue_distribution_config[unidade] = round_robin)
// ou, se a unidade herda, a roleta geral do funil (distribution_mode = round_robin + assigned_sdr_ids).
// Só colaboradores ativos. A roleta gira em sequência a partir do ponteiro atual do funil.
// Lead em funil sem roleta não muda (vai para a lista "sem roleta").
// Idempotente: só mexe em lead que ainda está no nome de --from.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : undefined; };
const PROD = process.argv.includes('--prod');
const APPLY = process.argv.includes('--apply');
const FROM = arg('--from');
const OUT = arg('--out') || 'redistribuicao.csv';
if (!FROM || !/^[0-9a-f-]{36}$/i.test(FROM)) throw new Error('Informe --from <id do colaborador>');

const env = Object.fromEntries(
  fs.readFileSync(PROD ? '.env' : '.env.local', 'utf8').split('\n')
    .map(l => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
    .map(m => [m[1], m[2].trim().replace(/^['"]|['"]$/g, '')]),
);
const url = env.VITE_SUPABASE_URL;
if (PROD !== url.includes('isclgcnxzkzdztrwfxng')) throw new Error(`Ambiente inesperado: --prod=${PROD} URL=${url}`);
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: from } = await db.from('collaborators').select('id, name, master_id').eq('id', FROM).single();
const masterId = from.master_id || from.id;

const [{ data: funnels }, { data: collabs }, { data: venues }, { data: leads }] = await Promise.all([
  db.from('commercial_funnels').select('id, name, is_post_sale, category, distribution_mode, assigned_sdr_ids, round_robin_next_index, venue_distribution_config, duplicate_rule_config').eq('master_id', masterId),
  db.from('collaborators').select('id, name, role, avatar_url, active').or(`master_id.eq.${masterId},id.eq.${masterId}`),
  db.from('venues').select('id, name').eq('master_id', masterId),
  db.from('leads').select('id, code, name, funnel_id, venue_id, stage, sdr_id').eq('sdr_id', FROM).eq('master_id', masterId),
]);

const collab = new Map(collabs.map(c => [c.id, c]));
const venueName = id => venues.find(v => v.id === id)?.name || '—';
const pointer = new Map(funnels.map(f => [f.id, Number(f.round_robin_next_index) || 0]));

const rouletteOf = (f, venueId) => {
  const map = f.venue_distribution_config || f.duplicate_rule_config?._venueDistributionConfig || {};
  const cfg = venueId ? map[venueId] : undefined;
  let ids = [];
  if (cfg?.distributionMode === 'round_robin' && Array.isArray(cfg.assignedSdrIds) && cfg.assignedSdrIds.length) ids = cfg.assignedSdrIds;
  else if (cfg?.distributionMode === 'manual') ids = [];
  else if ((!cfg || cfg.distributionMode === 'inherit') && f.distribution_mode === 'round_robin' && Array.isArray(f.assigned_sdr_ids)) ids = f.assigned_sdr_ids;
  // só ativos e nunca a própria pessoa de origem
  return ids.map(id => collab.get(id)).filter(c => c && c.active !== false && c.id !== FROM);
};

const plan = [];
const noRoulette = [];
for (const l of leads.sort((a, b) => String(a.code).localeCompare(String(b.code)))) {
  const f = funnels.find(x => x.id === l.funnel_id);
  if (!f || f.is_post_sale) { noRoulette.push({ l, f, why: f ? 'funil de pós-venda' : 'funil não encontrado' }); continue; }
  const list = rouletteOf(f, l.venue_id);
  if (!list.length) { noRoulette.push({ l, f, why: 'funil sem roleta para a unidade' }); continue; }
  const idx = pointer.get(f.id) || 0;
  const chosen = list[idx % list.length];
  pointer.set(f.id, (idx + 1) % list.length);
  plan.push({ l, f, chosen });
}

const csv = ['codigo;lead;funil;unidade;etapa;novo_sdr']
  .concat(plan.map(p => [p.l.code, p.l.name, p.f.name, venueName(p.l.venue_id), p.l.stage, p.chosen.name].map(v => String(v ?? '').replace(/;/g, ',')).join(';')))
  .concat(noRoulette.map(n => [n.l.code, n.l.name, n.f?.name || n.l.funnel_id, venueName(n.l.venue_id), n.l.stage, `SEM MUDANÇA (${n.why})`].map(v => String(v ?? '').replace(/;/g, ',')).join(';')));
fs.writeFileSync(OUT, csv.join('\n'));

const byPerson = {};
plan.forEach(p => { const k = `${p.f.name} → ${p.chosen.name}`; byPerson[k] = (byPerson[k] || 0) + 1; });
console.log(`Leads no nome de ${from.name}: ${leads.length}`);
console.log(`Redistribuir: ${plan.length} · Sem roleta (não mudam): ${noRoulette.length}`);
Object.entries(byPerson).sort().forEach(([k, v]) => console.log(`  ${k}: ${v}`));
noRoulette.forEach(n => console.log(`  sem mudança: ${n.l.code} ${n.l.name} (${n.f?.name || '?'}: ${n.why})`));
console.log(`Relatório: ${OUT}`);

if (!APPLY) { console.log('\nSIMULAÇÃO: nada foi gravado. Rode com --apply para gravar.'); process.exit(0); }

let ok = 0;
for (const p of plan) {
  const now = new Date().toISOString();
  const { data: upd, error } = await db.from('leads')
    .update({ sdr_id: p.chosen.id, sdr_name: p.chosen.name, assigned_to: p.chosen.name })
    .eq('id', p.l.id).eq('sdr_id', FROM).select('id');
  if (error) { console.error('erro', p.l.code, error.message); continue; }
  if (!upd?.length) continue; // já mudou por outro caminho
  await db.from('lead_activities').insert({
    id: crypto.randomUUID(), lead_id: p.l.id, master_id: masterId, timestamp: now, type: 'status_change',
    title: 'Distribuição Automática',
    text: `Lead redistribuído pela Roleta Comercial do funil para o SDR ${p.chosen.name} (correção: estava no nome de ${from.name} por engano).`,
    author_name: 'Robô F5 Automações', author_id: null, author_avatar_url: '/logo_f5.png', status: 'sent',
  });
  await db.from('lead_participants').insert({
    id: crypto.randomUUID(), lead_id: p.l.id, collaborator_id: p.chosen.id, collaborator_name: p.chosen.name,
    collaborator_role: p.chosen.role || 'sdr', collaborator_avatar_url: p.chosen.avatar_url || null, action: 'round_robin', timestamp: now,
  });
  ok += 1;
}
for (const [id, idx] of pointer) {
  if (plan.some(p => p.f.id === id)) await db.from('commercial_funnels').update({ round_robin_next_index: idx }).eq('id', id);
}
console.log(`\nGRAVADO: ${ok} lead(s) redistribuído(s).`);
