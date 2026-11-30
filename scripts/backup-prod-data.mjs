import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read .env file directly to get credentials
const envPath = path.resolve(__dirname, '../.env');
if (!fs.existsSync(envPath)) {
  console.error('❌ Arquivo .env não encontrado na raiz do projeto.');
  process.exit(1);
}

const envContent = fs.readFileSync(envPath, 'utf8');
const envVars = {};
for (const line of envContent.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('#')) {
    const idx = trimmed.indexOf('=');
    if (idx !== -1) {
      const key = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim();
      envVars[key] = value;
    }
  }
}

const supabaseUrl = envVars.VITE_SUPABASE_URL;
const supabaseKey = envVars.SUPABASE_SERVICE_ROLE_KEY || envVars.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ VITE_SUPABASE_URL ou Chave não configuradas no .env');
  process.exit(1);
}

console.log('🔄 Conectando ao Supabase para gerar backup...');
console.log(`📍 URL: ${supabaseUrl}`);

const supabase = createClient(supabaseUrl, supabaseKey);

const TABLES_TO_BACKUP = [
  'system_feature_flags',
  'system_broadcast_announcements',
  'system_goals',
  'job_sectors',
  'job_roles',
  'job_role_labels',
  'job_role_order',
  'collaborators',
  'venues',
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

async function fetchAllFromTable(table) {
  const pageSize = 1000;
  let from = 0;
  const rows = [];

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .range(from, from + pageSize - 1);

    if (error) return { data: null, error };
    if (!data || data.length === 0) break;

    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { data: rows, error: null };
}

async function runBackup() {
  const backupDir = path.resolve(__dirname, '../supabase/backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sessionBackupFolder = path.join(backupDir, `backup_${timestamp}`);
  fs.mkdirSync(sessionBackupFolder, { recursive: true });

  const summary = {
    timestamp: new Date().toISOString(),
    sourceUrl: supabaseUrl,
    tables: {}
  };

  for (const table of TABLES_TO_BACKUP) {
    try {
      const { data, error } = await fetchAllFromTable(table);
      if (error) {
        console.warn(`⚠️  Tabela "${table}": ${error.message}`);
        summary.tables[table] = { status: 'error', error: error.message };
        continue;
      }

      const filePath = path.join(sessionBackupFolder, `${table}.json`);
      fs.writeFileSync(filePath, JSON.stringify(data || [], null, 2), 'utf8');
      console.log(`✅ Tabela "${table}": ${(data || []).length} registros salvos.`);
      summary.tables[table] = { status: 'success', count: (data || []).length };
    } catch (err) {
      console.error(`❌ Erro ao exportar "${table}":`, err.message);
      summary.tables[table] = { status: 'error', error: err.message };
    }
  }

  const summaryPath = path.join(sessionBackupFolder, 'summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');

  console.log('\n======================================================');
  console.log(`🎉 Backup de Produção concluído com sucesso!`);
  console.log(`📁 Pasta: ${sessionBackupFolder}`);
  console.log('======================================================\n');
}

runBackup();
