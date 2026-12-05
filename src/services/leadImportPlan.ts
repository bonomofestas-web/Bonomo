/** Regras puras da importação: sugestão de ligação das colunas e montagem de cada lead. */
import { phoneKey } from '../../api/_handlers/followup-rules';

export interface TargetOption { id: string; label: string }

export const BASE_TARGETS: TargetOption[] = [
  { id: '', label: 'Não importar' },
  { id: 'name', label: 'Nome do lead' },
  { id: 'phone', label: 'Telefone (o primeiro é o principal)' },
  { id: 'email', label: 'E-mail' },
  { id: 'cpf', label: 'CPF' },
  { id: 'birthday', label: 'Data de nascimento' },
  { id: 'neighborhood', label: 'Bairro' },
  { id: 'address', label: 'Endereço' },
  { id: 'eventType', label: 'Tipo de evento' },
  { id: 'eventDate', label: 'Data da festa' },
  { id: 'estimatedGuests', label: 'Quantidade de convidados' },
  { id: 'estimatedBudget', label: 'Orçamento estimado' },
  { id: 'tags', label: 'Tags' },
  { id: 'notes', label: 'Observações' },
  { id: 'extra', label: 'Guardar nas observações com o nome da coluna' },
  { id: 'stage', label: 'Etapa do funil' },
  { id: 'owner', label: 'Responsável (SDR)' },
  { id: 'sourceName', label: 'Origem' },
  { id: 'createdAt', label: 'Data de criação do lead' },
  ...[1, 2, 3].flatMap(n => [
    { id: `c${n}name`, label: `Agregado ${n}: nome` },
    { id: `c${n}phone`, label: `Agregado ${n}: telefone` },
    { id: `c${n}email`, label: `Agregado ${n}: e-mail` },
  ]),
];

/** Campos que aceitam mais de uma coluna. */
export const MULTI_TARGETS = ['', 'phone', 'notes', 'extra', 'tags'];

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const HINTS: [string, RegExp][] = [
  ['', /^(id|codigo|code|lead id)\b|\bid$/],
  ['phone', /telefone|celular|whats|phone|fone/],
  ['email', /e-?mail/],
  ['cpf', /\bcpf\b/],
  ['createdAt', /criad[oa] em|data de criacao|data da criacao|created/],
  ['birthday', /nascimento|aniversario/],
  ['eventDate', /data.*(festa|evento)|(festa|evento).*data/],
  ['eventType', /tipo.*(festa|evento)/],
  ['estimatedGuests', /convidados/],
  ['estimatedBudget', /orcamento|venda|valor/],
  ['neighborhood', /bairro/],
  ['address', /endereco/],
  ['tags', /\btags?\b|etiqueta/],
  ['notes', /observa|^nota|comentario/],
  ['stage', /etapa|estagio|fase|status/],
  ['owner', /responsavel|vendedor|\bsdr\b/],
  ['sourceName', /origem|fonte/],
  ['name', /^nome|contato principal|nome completo|lead titulo|titulo do lead|^cliente$/],
];

export function guessMapping(headers: string[]): string[] {
  const used = new Set<string>();
  return headers.map(h => {
    const id = HINTS.find(([, re]) => re.test(norm(h)))?.[0] || '';
    if (id && !MULTI_TARGETS.includes(id) && used.has(id)) return '';
    used.add(id);
    return id;
  });
}

/** "11 99999-0000, 11 98888-0000" vira dois números; o apóstrofo do Excel sai. */
export const splitPhones = (value: string): string[] => value.split(/[,;/|]| e /)
  .map(p => p.replace(/\D/g, '')).filter(d => d.length >= 8 && d.length <= 15);

/** dd/mm/aaaa, dd.mm.aaaa ou aaaa-mm-dd, com hora opcional. Devolve '' se não entender. */
export function parseDate(value: string, withTime = false): string {
  const v = value.trim();
  const br = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:\D+(\d{1,2}):(\d{2}))?/.exec(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:\D+(\d{1,2}):(\d{2}))?/.exec(v);
  if (!br && !iso) return '';
  const [y, m, d] = br ? [Number(br[3].length === 2 ? `20${br[3]}` : br[3]), Number(br[2]), Number(br[1])] : [Number(iso![1]), Number(iso![2]), Number(iso![3])];
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return '';
  const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (!withTime) return day;
  const match = br || iso!;
  return `${day}T${(match[4] || '12').padStart(2, '0')}:${match[5] || '00'}:00-03:00`;
}

export function parseMoney(value: string): number | undefined {
  let v = value.replace(/[^\d.,-]/g, '');
  if (/,\d{1,2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
  else v = v.replace(/,/g, '').replace(/\.(?=\d{3}\b)/g, '');
  const n = Number(v);
  return v && Number.isFinite(n) ? n : undefined;
}

export interface PlannedLead {
  line: number;
  name: string;
  phone: string;
  extraPhones: string[];
  email?: string; cpf?: string; birthday?: string; neighborhood?: string; address?: string;
  eventType?: string; eventDate?: string; estimatedGuests?: number; estimatedBudget?: number;
  tags: string[];
  notes: string;
  stageValue: string;
  ownerValue: string;
  sourceName?: string;
  createdAt?: string;
  linked: { name: string; phone: string; email?: string }[];
  custom: Record<string, string>;
}

export function planRows(headers: string[], rows: string[][], mapping: string[]): PlannedLead[] {
  return rows.map((row, index) => {
    const all = (id: string) => mapping.map((m, i) => (m === id ? row[i] : '')).filter(Boolean);
    const one = (id: string) => all(id)[0] || undefined;
    const phones = [...new Set(all('phone').flatMap(splitPhones))];
    const linked = [1, 2, 3].map(n => ({ name: one(`c${n}name`) || '', phone: splitPhones(one(`c${n}phone`) || '')[0] || '', email: one(`c${n}email`) }))
      .filter(c => c.name || c.phone || c.email);
    const guests = Number((one('estimatedGuests') || '').replace(/\D/g, ''));
    const notes = [
      ...all('notes'),
      ...mapping.map((m, i) => (m === 'extra' && row[i] ? `${headers[i]}: ${row[i]}` : '')).filter(Boolean),
      // data que não deu para entender não se perde
      ...(['birthday', 'eventDate'] as const).filter(id => one(id) && !parseDate(one(id)!)).map(id => `${id === 'birthday' ? 'Nascimento' : 'Data da festa'}: ${one(id)}`),
    ].join('\n');
    return {
      line: index + 2,
      name: one('name') || '',
      phone: phones[0] || '',
      extraPhones: phones.slice(1),
      email: one('email')?.split(/[,; ]/)[0],
      cpf: one('cpf'),
      birthday: parseDate(one('birthday') || '') || undefined,
      neighborhood: one('neighborhood'),
      address: one('address'),
      eventType: one('eventType'),
      eventDate: parseDate(one('eventDate') || '') || undefined,
      estimatedGuests: guests > 0 && guests < 100000 ? guests : undefined,
      estimatedBudget: parseMoney(one('estimatedBudget') || ''),
      tags: [...new Set(all('tags').flatMap(t => t.split(/[,;|]/)).map(t => t.trim()).filter(Boolean))],
      notes,
      stageValue: one('stage') || '',
      ownerValue: one('owner') || '',
      sourceName: one('sourceName'),
      createdAt: parseDate(one('createdAt') || '', true) || undefined,
      linked,
      custom: Object.fromEntries(mapping.map((m, i) => [m, row[i]] as const).filter(([m, v]) => m.startsWith('custom:') && v).map(([m, v]) => [m.slice(7), v])),
    };
  });
}

/** Separa o que entra do que fica de fora: sem telefone, repetido no arquivo ou já existente no funil. */
export function splitDuplicates(planned: PlannedLead[], existingPhones: string[]) {
  const inFunnel = new Set(existingPhones.map(phoneKey).filter(Boolean));
  const seen = new Set<string>();
  const ready: PlannedLead[] = [];
  const skipped: { line: number; name: string; reason: string }[] = [];
  for (const lead of planned) {
    const key = phoneKey(lead.phone);
    const reason = !key ? 'sem telefone válido' : inFunnel.has(key) ? 'já existe lead com este telefone no funil' : seen.has(key) ? 'telefone repetido no arquivo' : '';
    if (reason) skipped.push({ line: lead.line, name: lead.name || lead.phone, reason });
    else { seen.add(key!); ready.push(lead); }
  }
  return { ready, skipped };
}
