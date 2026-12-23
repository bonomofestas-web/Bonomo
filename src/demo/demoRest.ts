/**
 * Banco de mentira da conta de demonstração: responde às chamadas do Supabase (PostgREST) com tabelas em memória.
 * Só existe na demonstração (nada vai a servidor nenhum); atualizar a página zera tudo.
 */
type Row = Record<string, any>;
export const DEMO_TABLES: Record<string, Row[]> = {};
export const DEMO_RPC: Record<string, (args: Row) => unknown> = {};

const uuid = () => (crypto as Crypto).randomUUID();
const ok = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const unq = (v: string) => v.replace(/^"(.*)"$/, '$1');
const coerce = (cell: any, raw: string) => {
  if (cell === null || cell === undefined) return raw;
  if (typeof cell === 'number') return Number(raw);
  if (typeof cell === 'boolean') return raw === 'true';
  return raw;
};

function test(row: Row, col: string, expr: string): boolean {
  let negate = false;
  let e = expr;
  if (e.startsWith('not.')) { negate = true; e = e.slice(4); }
  const dot = e.indexOf('.');
  const op = e.slice(0, dot);
  const val = e.slice(dot + 1);
  const cell = row[col];
  let r: boolean;
  switch (op) {
    case 'eq': r = String(cell) === unq(val); break;
    case 'neq': r = String(cell) !== unq(val); break;
    case 'gt': r = cell > coerce(cell, val); break;
    case 'gte': r = cell >= coerce(cell, val); break;
    case 'lt': r = cell < coerce(cell, val); break;
    case 'lte': r = cell <= coerce(cell, val); break;
    case 'is': r = val === 'null' ? cell === null || cell === undefined : String(cell) === val; break;
    case 'in': r = val.replace(/^\(|\)$/g, '').split(',').map(x => unq(x.trim())).includes(String(cell)); break;
    case 'like': case 'ilike': {
      const rx = new RegExp('^' + val.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', op === 'ilike' ? 'i' : '');
      r = rx.test(String(cell ?? ''));
      break;
    }
    case 'cs': r = Array.isArray(cell) && val.replace(/^[{[]|[}\]]$/g, '').split(',').every(x => cell.map(String).includes(unq(x))); break;
    default: r = true;
  }
  return negate ? !r : r;
}

/** or=(a.eq.1,b.eq.2) */
function testOr(row: Row, inner: string): boolean {
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of inner) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.some(p => { const i = p.indexOf('.'); return test(row, p.slice(0, i), p.slice(i + 1)); });
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function filterRows(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows;
  params.forEach((value, key) => {
    if (RESERVED.has(key)) return;
    if (key === 'or') { const inner = value.replace(/^\(|\)$/g, ''); out = out.filter(r => testOr(r, inner)); return; }
    if (key === 'and') return;
    out = out.filter(r => test(r, key, value));
  });
  return out;
}

function sortRows(rows: Row[], order: string | null): Row[] {
  if (!order) return rows;
  const keys = order.split(',').map(s => { const [col, ...f] = s.split('.'); return { col, desc: f.includes('desc'), nullsFirst: f.includes('nullsfirst') }; });
  return [...rows].sort((a, b) => {
    for (const k of keys) {
      const x = a[k.col], y = b[k.col];
      if (x === y) continue;
      if (x === null || x === undefined) return k.nullsFirst ? -1 : 1;
      if (y === null || y === undefined) return k.nullsFirst ? 1 : -1;
      if (x < y) return k.desc ? 1 : -1;
      if (x > y) return k.desc ? -1 : 1;
    }
    return 0;
  });
}

export function handleRest(urlStr: string, init?: RequestInit): Response | null {
  let url: URL;
  try { url = new URL(urlStr); } catch { return null; }
  const m = url.pathname.match(/\/rest\/v1\/(.+)$/);
  if (!m) return null;
  const name = decodeURIComponent(m[1]);
  const method = String(init?.method || 'GET').toUpperCase();
  const headers = new Headers(init?.headers as HeadersInit | undefined);
  const prefer = headers.get('Prefer') || '';
  let body: any = undefined;
  try { body = init?.body ? JSON.parse(String(init.body)) : undefined; } catch { body = undefined; }

  if (name.startsWith('rpc/')) {
    const fn = DEMO_RPC[name.slice(4)];
    if (!fn) return ok(null);
    try { return ok(fn(body || {}) ?? null); } catch (e: any) { return ok({ message: e?.message || 'Erro', code: 'P0001' }, 400); }
  }

  const table = (DEMO_TABLES[name] ||= []);
  const wantsObject = (headers.get('Accept') || '').includes('vnd.pgrst.object');
  const rep = prefer.includes('return=representation');

  if (method === 'GET' || method === 'HEAD') {
    let rows = sortRows(filterRows(table, url.searchParams), url.searchParams.get('order'));
    const total = rows.length;
    const range = headers.get('Range');
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = url.searchParams.get('limit');
    if (range && /^\d+-\d+$/.test(range)) { const [a, b] = range.split('-').map(Number); rows = rows.slice(a, b + 1); }
    else rows = rows.slice(offset, limit ? offset + Number(limit) : undefined);
    const h: Record<string, string> = prefer.includes('count=') ? { 'Content-Range': `0-${Math.max(0, rows.length - 1)}/${total}` } : {};
    if (method === 'HEAD') return new Response(null, { status: 200, headers: h });
    if (wantsObject) return rows.length === 1 ? ok(rows[0], 200, h) : ok({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null }, 406);
    return ok(rows, 200, h);
  }

  if (method === 'POST') {
    const list: Row[] = Array.isArray(body) ? body : body ? [body] : [];
    const conflict = (url.searchParams.get('on_conflict') || 'id').split(',');
    const merge = prefer.includes('resolution=merge-duplicates');
    const done: Row[] = [];
    for (const r of list) {
      const row: Row = { id: uuid(), created_at: new Date().toISOString(), ...r };
      const idx = (merge || prefer.includes('resolution=ignore-duplicates')) ? table.findIndex(t => conflict.every(c => t[c] !== undefined && String(t[c]) === String(row[c]))) : -1;
      if (idx >= 0) { if (merge) table[idx] = { ...table[idx], ...r }; done.push(table[idx]); } else { table.push(row); done.push(row); }
    }
    return rep ? ok(wantsObject ? done[0] : done, 201) : new Response(null, { status: 201 });
  }

  if (method === 'PATCH') {
    const hit = filterRows(table, url.searchParams);
    hit.forEach(r => Object.assign(r, body || {}));
    return rep ? ok(wantsObject ? hit[0] : hit) : new Response(null, { status: 204 });
  }

  if (method === 'DELETE') {
    const hit = new Set(filterRows(table, url.searchParams));
    DEMO_TABLES[name] = table.filter(r => !hit.has(r));
    return rep ? ok([...hit]) : new Response(null, { status: 204 });
  }
  return ok([]);
}
