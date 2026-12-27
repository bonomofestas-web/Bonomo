/**
 * Leitura da conta por SQL (public.fiore_run_sql) e o tempo de resposta com a mesma conta do dashboard.
 * Isolamento: conta e unidades vêm do contexto da conversa, nunca do agente. O banco recusa o que estiver fora.
 */
import { db } from './mcp-scope.js';
import { DataError, type DataCtx } from './fiore-data.js';
import { buildResponsePairs, summarizeResponsePairs, type ActivityRow, type ResponsePair } from '../../src/utils/responseTime.js';

const BR = 3 * 3600_000;

export async function describeDatabase(ctx: DataCtx, args: any) {
  const table = String(args.table || '').trim() || null;
  const { data, error } = await db().rpc('fiore_describe', { p_table: table });
  if (error) throw new DataError('Não consegui ler a descrição das tabelas.');
  const tables = (data || []) as Array<{ table: string; about: string | null; columns: string[] }>;
  if (table) {
    if (!tables.length) throw new DataError(`Tabela "${table}" não existe. Chame describe_database sem parâmetros.`);
    return tables[0];
  }
  return {
    tables: tables.map(t => ({ table: t.table, about: t.about })),
    how_to: 'Chame describe_database com "table" para ver as colunas e depois run_sql (PostgreSQL, só SELECT/WITH). Datas com hora estão em UTC: use at time zone \'America/Sao_Paulo\'.',
    scope: ctx.venueIds ? 'unidades do usuário' : 'todas as unidades',
  };
}

export async function runSql(ctx: DataCtx, args: any) {
  const sql = String(args.sql || '').trim();
  if (!sql) throw new DataError('Informe a consulta em "sql".');
  const { data, error } = await db().rpc('fiore_run_sql', { p_master: ctx.masterId, p_venues: ctx.venueIds, p_sql: sql });
  if (error) {
    if (/statement timeout/i.test(error.message)) throw new DataError('A consulta passou do tempo limite (8 s). Filtre por um período menor, agregue ou busque por lead.');
    throw new DataError(`Consulta recusada: ${error.message}`);
  }
  const rows = (data || []) as unknown[];
  return {
    rows: rows.slice(0, 500), returned: Math.min(rows.length, 500),
    ...(rows.length > 500 ? { warning: 'Há mais de 500 linhas: agregue ou filtre para não tirar conclusão de uma amostra.' } : {}),
  };
}

/**
 * Atividades de conversa do período. Lê em fatias paralelas, um tipo por vez (usa o índice) e avança pelo horário
 * (paginar por posição fica caro demais). Dos metadados vêm só as três chaves que o cálculo usa.
 */
async function conversations(masterId: string, fromMs: number, toMs: number): Promise<{ rows: ActivityRow[]; truncated: boolean }> {
  const rows: ActivityRow[] = [];
  const seen = new Set<string>();
  let truncated = false;
  const slice = async (type: string, from: string, to: string) => {
    let cursor = from;
    for (let page = 0; ; page++) {
      if (page === 20) { truncated = true; break; }
      const { data, error } = await db().from('lead_activities')
        .select('id, lead_id, type, title, text, timestamp, author_id, author_name, view:metadata->isViewAudit, ended:metadata->isSessionEnd, mine:metadata->fromMe')
        .eq('master_id', masterId).eq('type', type).gte('timestamp', cursor).lte('timestamp', to)
        .order('timestamp', { ascending: true }).limit(1000);
      if (error) { console.error('[fiore] conversas', error.message); throw new DataError('Falha ao ler as conversas. Tente um período menor.'); }
      for (const r of (data || []) as any[]) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        rows.push({ ...r, metadata: { isViewAudit: r.view, isSessionEnd: r.ended, fromMe: r.mine } });
      }
      if (!data || data.length < 1000) break;
      const next = (data[data.length - 1] as any).timestamp as string;
      if (next === cursor) { truncated = true; break; }
      cursor = next;
    }
  };
  const step = Math.ceil((toMs - fromMs) / 6);
  const windows = Array.from({ length: 6 }, (_, i) => [new Date(fromMs + i * step).toISOString(), new Date(Math.min(toMs, fromMs + (i + 1) * step)).toISOString()]);
  for (const type of ['contact', 'whatsapp', 'creation']) await Promise.all(windows.map(([f, t]) => slice(type, f, t)));
  return { rows, truncated };
}

/** Tempo de resposta comercial (mediana; pessoas 8h às 20h; avatar em tempo real), igual ao dashboard. */
export async function responseTime(ctx: DataCtx, args: any) {
  const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const to = day(args.to) || new Date(Date.now() - BR).toISOString().slice(0, 10);
  const from = day(args.from) || new Date(Date.parse(`${to}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const startMs = Date.parse(`${from}T00:00:00Z`) + BR;
  const endMs = Date.parse(`${to}T00:00:00Z`) + BR + 86_400_000 - 1;
  if (!(endMs > startMs) || endMs - startMs > 31 * 86_400_000) throw new DataError('Período inválido: use from e to (AAAA-MM-DD), no máximo 1 mês. Para comparar, chame uma vez por mês.');

  const { data: venues } = await db().from('venues').select('id, name').eq('master_id', ctx.masterId);
  const wanted = String(args.unit || '').trim().toLowerCase();
  let venueIds = ctx.venueIds;
  if (wanted) {
    const match = (venues || []).filter((v: any) => String(v.name).toLowerCase().includes(wanted) && (!ctx.venueIds || ctx.venueIds.includes(v.id))).map((v: any) => v.id as string);
    if (!match.length) throw new DataError('Unidade não encontrada no seu acesso.');
    venueIds = match;
  }

  const [{ data: funnels }, { data: team }] = await Promise.all([
    db().from('commercial_funnels').select('id, is_post_sale').eq('master_id', ctx.masterId),
    db().from('collaborators').select('id, name, is_agent').or(`master_id.eq.${ctx.masterId},id.eq.${ctx.masterId}`),
  ]);
  const postSale = new Set((funnels || []).filter((f: any) => f.is_post_sale).map((f: any) => f.id));
  const names = new Map<string, string>((team || []).map((c: any) => [c.id, c.name]));
  const agents = new Set<string>((team || []).filter((c: any) => c.is_agent).map((c: any) => c.id));
  const known = new Set<string>(names.keys());

  const acts = await conversations(ctx.masterId, startMs - 7 * 86_400_000, endMs);
  const byLead = new Map<string, ActivityRow[]>();
  for (const r of acts.rows) { const list = byLead.get(r.lead_id); if (list) list.push(r); else byLead.set(r.lead_id, [r]); }

  const created = new Map<string, number>();
  const pairs: ResponsePair[] = [];
  const ids = [...byLead.keys()];
  const batches = Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200));
  for (let i = 0; i < batches.length; i += 8) {
    await Promise.all(batches.slice(i, i + 8).map(async batch => {
      let q = db().from('leads').select('id, funnel_id, sdr_id, closer_id, created_at, removed:custom_field_values->is_removed_from_funnel').eq('master_id', ctx.masterId).in('id', batch);
      if (venueIds) q = q.in('venue_id', venueIds);
      const { data: leads, error } = await q;
      if (error) throw new DataError('Falha ao ler os leads.');
      for (const l of (leads || []) as any[]) {
        if (l.removed || (l.funnel_id && postSale.has(l.funnel_id))) continue;
        created.set(l.id, Date.parse(l.created_at));
        pairs.push(...buildResponsePairs(l.id, byLead.get(l.id)!, known, l.sdr_id || l.closer_id || undefined, agents));
      }
    }));
  }

  const { total, byResponder } = summarizeResponsePairs(pairs, { start: startMs, end: endMs }, created);
  const round = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);
  return {
    from, to, unit: wanted ? args.unit : ctx.venueIds ? 'unidades do usuário' : 'todas as unidades',
    rule: 'Mediana em minutos, só funis comerciais. Pessoas contam das 8h às 20h; avatares em tempo real.',
    first_reply_minutes: round(total.avgFirst), first_replies: total.firstCount,
    reply_minutes: round(total.avgAll), replies: total.pairs,
    by_person: [...byResponder].map(([id, s]) => ({ name: names.get(id) || 'Sem responsável', avatar: agents.has(id), first_reply_minutes: round(s.avgFirst), reply_minutes: round(s.avgAll), replies: s.pairs }))
      .sort((a, b) => b.replies - a.replies),
    ...(acts.truncated ? { warning: 'Período com conversas demais: resultado parcial. Peça um período menor.' } : {}),
  };
}
