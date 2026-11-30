import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read .env.local first, fallback to .env
let envVars = {};
for (const envFile of ['.env.local', '.env']) {
  const envPath = path.resolve(__dirname, `../${envFile}`);
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const idx = trimmed.indexOf('=');
        if (idx !== -1) {
          const key = trimmed.slice(0, idx).trim();
          const value = trimmed.slice(idx + 1).trim();
          if (!envVars[key]) {
            envVars[key] = value;
          }
        }
      }
    }
  }
}

const supabaseUrl = envVars.VITE_SUPABASE_URL || 'http://127.0.0.1:54321';
const serviceRoleKey = envVars.SUPABASE_SERVICE_ROLE_KEY || '';

const ALLOWED_STAGING_HOSTS = ['127.0.0.1', 'localhost', 'zwozhktkapedthteckai.supabase.co'];
if (supabaseUrl.includes('isclgcnxzkzdztrwfxng') || !ALLOWED_STAGING_HOSTS.some(h => supabaseUrl.includes(h))) {
  console.error(`❌ TRAVA DE SEGURANÇA: restore-local-data só pode gravar em instância local ou staging autorizado (${supabaseUrl}).`);
  process.exit(1);
}

console.log('🔄 Conectando ao Supabase Local para restaurar dados de teste...');
console.log(`📍 URL: ${supabaseUrl}`);

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

// Encontrar a pasta de backup mais recente
const backupsRoot = path.resolve(__dirname, '../supabase/backups');
if (!fs.existsSync(backupsRoot)) {
  console.error('❌ Nenhuma pasta de backup encontrada em supabase/backups');
  process.exit(1);
}

const dirs = fs.readdirSync(backupsRoot)
  .filter(d => fs.statSync(path.join(backupsRoot, d)).isDirectory() && d.startsWith('backup_'))
  .sort()
  .reverse();

if (dirs.length === 0) {
  console.error('❌ Nenhum backup encontrado em supabase/backups');
  process.exit(1);
}

const latestBackupFolder = path.join(backupsRoot, dirs[0]);
console.log(`📁 Usando o backup mais recente: ${dirs[0]}\n`);

// Ordem estrita de integridade referencial (foreign keys)
const TABLES_TO_RESTORE = [
  'system_feature_flags',
  'system_broadcast_announcements',
  'system_goals',
  'job_sectors',
  'collaborators',
  'venues',
  'job_roles',
  'job_role_labels',
  'job_role_order',
  'benefit_catalog_items',
  'vip_reward_catalog_items',
  'journey_templates',
  'sources',
  'mql_questions',
  'mql_profiles',
  'quick_messages',
  'whatsapp_stickers',
  'commercial_funnels',
  'mql_profile_funnels',
  'venue_agenda_configs',
  'venue_baselines',
  'venue_goals',
  'team_goals',
  'collaborator_goals',
  'collaborator_history',
  'collaborator_presence',
  'collaborator_time_logs',
  'goal_periods',
  'goal_results',
  'goal_audit',
  'task_databases',
  'task_custom_statuses',
  'task_custom_types',
  'task_property_definitions',
  'family_groups',
  'debutantes',
  'source_events',
  'surveys',
  'survey_questions',
  'notification_prefs',
  'contacts',
  'contact_dependents',
  'contact_venue_access',
  'leads',
  'lead_activities',
  'lead_participants',
  'lead_stage_history',
  'user_pinned_leads',
  'appointments',
  'proposals',
  'supplier_quotes',
  'whatsapp_media',
  'contracts',
  'clients',
  'contract_funnel_placements',
  'contract_card_changes',
  'venue_events',
  'event_schedules',
  'guests',
  'referrals',
  'admin_tasks',
  'task_comments',
  'support_tickets',
  'support_ticket_messages',
  'notifications',
  'survey_responses',
  'fin_accounts',
  'fin_categories',
  'fin_card_terminals',
  'fin_budgets',
  'fin_recurrences',
  'fin_contract_reviews',
  'fin_contract_stage_overrides',
  'fin_contract_cancellations',
  'fin_receivables',
  'fin_payables',
  'fin_payable_allocations',
  'fin_card_settlements',
  'fin_revenue_recognition',
  'fin_transactions',
  'fin_audit_log',
  'contact_dedupe_log',
  'lead_dedupe_log'
];

const CONFLICT_KEY_BY_TABLE = {
  collaborator_presence: 'collaborator_id',
  notification_prefs: 'collaborator_id',
  system_feature_flags: 'feature_id',
};

const GENERATED_COLUMNS_BY_TABLE = {
  contacts: ['primary_phone_digits', 'cpf_digits', 'primary_phone_key', 'secondary_phone_digits'],
  fin_transactions: ['net_amount'],
  fin_card_settlements: ['net_part'],
  leads: ['phone_key'],
};

const CLEAR_SEEDED_BEFORE_RESTORE = new Set(['collaborators', 'job_sectors', 'venue_goals', 'fin_categories']);

function sanitizeRows(table, records, stripFields = []) {
  const genCols = GENERATED_COLUMNS_BY_TABLE[table] || [];
  if (genCols.length === 0 && stripFields.length === 0) return records;
  return records.map((row) => {
    const clean = { ...row };
    for (const col of genCols) delete clean[col];
    for (const col of stripFields) clean[col] = null;
    return clean;
  });
}

async function upsertInBatches(table, records, batchSize = 200, stripFields = []) {
  const onConflict = CONFLICT_KEY_BY_TABLE[table] || 'id';
  const cleanRecords = sanitizeRows(table, records, stripFields);
  let okCount = 0;
  let errCount = 0;
  let lastError = null;

  for (let i = 0; i < cleanRecords.length; i += batchSize) {
    const batch = cleanRecords.slice(i, i + batchSize);
    const { error } = await supabase
      .from(table)
      .upsert(batch, { onConflict, ignoreDuplicates: false });
    if (!error) {
      okCount += batch.length;
    } else {
      // Fallback linha a linha para não perder todo o lote caso haja órfãos pontuais
      for (const item of batch) {
        const { error: rowErr } = await supabase
          .from(table)
          .upsert([item], { onConflict, ignoreDuplicates: false });
        if (!rowErr) {
          okCount += 1;
        } else {
          errCount += 1;
          lastError = rowErr;
        }
      }
    }
  }
  return { okCount, errCount, lastError };
}

async function restore() {
  let deferredCollaborators = null;
  let deferredContracts = null;

  for (const table of TABLES_TO_RESTORE) {
    const jsonPath = path.join(latestBackupFolder, `${table}.json`);
    if (!fs.existsSync(jsonPath)) {
      console.log(`⏭️  Tabela "${table}": arquivo não encontrado no backup, pulando.`);
      continue;
    }

    try {
      const records = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      if (!Array.isArray(records) || records.length === 0) {
        console.log(`ℹ️  Tabela "${table}": 0 registros no backup.`);
        continue;
      }

      if (CLEAR_SEEDED_BEFORE_RESTORE.has(table)) {
        await supabase.from(table).delete().neq('id', '00000000-0000-0000-0000-000000000000');
      }

      // Garante que colaboradores raiz (sem master_id ou master_id == id) entrem antes de subordinados
      const orderedRecords = table === 'collaborators'
        ? [...records].sort((a, b) => {
            const aRoot = !a.master_id || a.master_id === a.id ? 0 : 1;
            const bRoot = !b.master_id || b.master_id === b.id ? 0 : 1;
            return aRoot - bRoot;
          })
        : records;

      console.log(`⏳ Restaurando "${table}" (${orderedRecords.length} registros)...`);

      // Quebra ciclos: collaborators.venue_id <-> venues.master_id e contracts.client_id <-> clients.contract_id
      const stripFields = table === 'collaborators'
        ? ['venue_id']
        : (table === 'contracts' ? ['client_id'] : []);
      if (table === 'collaborators') {
        deferredCollaborators = orderedRecords;
      }
      if (table === 'contracts') {
        deferredContracts = orderedRecords;
      }

      const { okCount, errCount, lastError } = await upsertInBatches(table, orderedRecords, 200, stripFields);

      if (errCount > 0) {
        console.warn(`⚠️  "${table}": ${okCount} importados, ${errCount} ignorados (${lastError?.message})`);
      } else {
        console.log(`✅ Tabela "${table}": ${okCount} registros sincronizados com sucesso.`);
      }

      if (table === 'venues' && deferredCollaborators && deferredCollaborators.length > 0) {
        console.log(`⏳ Vinculando venue_id em "collaborators" (${deferredCollaborators.length} registros)...`);
        const linkRes = await upsertInBatches('collaborators', deferredCollaborators, 200, []);
        if (linkRes.errCount > 0) {
          console.warn(`⚠️  "collaborators" (vínculo venue_id): ${linkRes.okCount} atualizados, ${linkRes.errCount} ignorados (${linkRes.lastError?.message})`);
        } else {
          console.log(`✅ "collaborators" (vínculo venue_id): ${linkRes.okCount} registros vinculados com sucesso.`);
        }
      }
    } catch (err) {
      console.error(`❌ Erro ao processar arquivo "${table}.json":`, err.message);
    }
  }

  if (deferredContracts && deferredContracts.length > 0) {
    console.log(`⏳ Vinculando client_id em "contracts" (${deferredContracts.length} registros)...`);
    const { okCount, errCount, lastError } = await upsertInBatches('contracts', deferredContracts, 200, []);
    if (errCount > 0) {
      console.warn(`⚠️  "contracts" (vínculo client_id): ${okCount} atualizados, ${errCount} ignorados (${lastError?.message})`);
    } else {
      console.log(`✅ "contracts" (vínculo client_id): ${okCount} registros vinculados com sucesso.`);
    }
  }

  console.log('\n======================================================');
  console.log('🎉 Restauração dos dados no Supabase Local concluída!');
  console.log('======================================================\n');
}

restore();
