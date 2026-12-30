/** Regras puras de acesso do Fiore: confirmação de identidade, o que é sensível e o que vai para o registro de uso. */

export const VERIFY_DAYS = 30;
export type FioreLevel = 'analista' | 'construtor';

export const isVerified = (until: string | null | undefined, now = Date.now()) => !!until && Date.parse(until) > now;

/** Ferramentas que expõem dados de uma pessoa específica ou abrem caminho até eles. */
const ALWAYS_SENSITIVE = new Set(['find_person', 'read_rows', 'run_sql', 'connect_agent', 'ask_agent', 'get_agent_answer', 'list_records', 'create_alert', 'update_alert', 'propose_changes', 'request_undo', 'list_changes']);

/** Campos que identificam alguém: agrupar ou filtrar por eles é o mesmo que listar pessoas. */
const IDENTIFYING = new Set(['name', 'lead_name', 'client_name', 'title', 'event_title', 'description', 'supplier_name', 'code', 'contract_code', 'proposal_code']);

const list = (v: unknown): any[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

export function isSensitive(tool: string, args: any, financeDatasets: ReadonlySet<string>): boolean {
  if (ALWAYS_SENSITIVE.has(tool)) return true;
  if (tool !== 'query_data') return false;
  if (financeDatasets.has(String(args?.dataset || ''))) return true;
  const metrics = list(args?.metrics);
  const fields = [
    ...list(args?.group_by), args?.field, args?.order_by,
    ...list(args?.filters).map(f => f?.field),
    ...metrics.map(m => m?.field),
    ...metrics.flatMap(m => list(m?.where).map(w => w?.field)),
  ];
  return fields.some(f => IDENTIFYING.has(String(f || '')));
}

/** Relatório do dia sem confirmação: os totais ficam, os nomes de clientes saem. */
export function redactReport(report: any): any {
  if (!report || typeof report !== 'object') return report;
  const hide = (rows: any, key: 'name' | 'title') => (Array.isArray(rows) ? rows.map(r => ({ ...r, [key]: null })) : rows);
  const block = (b: any, k: 'list' | 'oldest') => (b ? { ...b, [k]: hide(b[k], 'name') } : b);
  return {
    ...report,
    ...(report.tastings_today ? { tastings_today: block(report.tastings_today, 'list') } : {}),
    ...(report.visits_today ? { visits_today: block(report.visits_today, 'list') } : {}),
    ...(report.no_show_today ? { no_show_today: hide(report.no_show_today, 'name') } : {}),
    ...(report.waiting_reply ? { waiting_reply: block(report.waiting_reply, 'oldest') } : {}),
    ...(report.parties_today ? { parties_today: hide(report.parties_today, 'title') } : {}),
    ...(report.parties_next_7_days ? { parties_next_7_days: hide(report.parties_next_7_days, 'title') } : {}),
    names_hidden: 'Nomes ocultos: a pessoa precisa confirmar a identidade (send_identity_code).',
  };
}

/** Parâmetros guardados no registro de uso: sem sessão, textos enviados nem conteúdo de arquivos. */
export function auditDetail(args: any): Record<string, unknown> | null {
  const skip = new Set(['session', 'code', 'text', 'message', 'caption', 'summary', 'base64', 'url']);
  const out = Object.fromEntries(Object.entries(args || {}).filter(([k]) => !skip.has(k)));
  if (!Object.keys(out).length) return null;
  if (JSON.stringify(out).length <= 2000) return out;
  return typeof args.sql === 'string' ? { truncated: true, sql: args.sql.slice(0, 2000) } : { truncated: true, keys: Object.keys(out) };
}
