/** Regras puras da importação: sugestão de ligação das colunas e montagem de cada lead. */
import { phoneKey } from '../../api/_handlers/followup-rules';

export interface TargetOption { id: string; label: string }

export const BASE_TARGETS: TargetOption[] = [
  { id: '', label: 'Não importar' },
  // contato principal
  { id: 'name', label: 'Nome do lead' },
  { id: 'relation', label: 'Relação do contato principal' },
  { id: 'phone', label: 'Telefone (o primeiro é o principal)' },
  { id: 'email', label: 'E-mail' },
  { id: 'cpf', label: 'CPF' },
  { id: 'birthday', label: 'Data de nascimento' },
  { id: 'neighborhood', label: 'Bairro' },
  { id: 'address', label: 'Endereço' },
  { id: 'profession', label: 'Profissão' },
  { id: 'creditCard', label: 'Cartão de crédito (sim/não)' },
  // aniversariante e decisão
  { id: 'debName', label: 'Aniversariante: nome' },
  { id: 'debBirth', label: 'Aniversariante: data de nascimento' },
  { id: 'decisionMakers', label: 'Decisores' },
  // evento
  { id: 'eventType', label: 'Tipo de evento' },
  { id: 'eventDate', label: 'Data da festa' },
  { id: 'eventYear', label: 'Ano do evento' },
  { id: 'desiredPeriod', label: 'Período desejado' },
  { id: 'estimatedGuests', label: 'Número de pessoas (convidados)' },
  { id: 'interestService', label: 'Pacote de interesse' },
  { id: 'urgency', label: 'Nível de urgência' },
  { id: 'temperature', label: 'Temperatura' },
  // comercial
  { id: 'estimatedBudget', label: 'Orçamento estimado' },
  { id: 'paymentMethod', label: 'Forma de pagamento' },
  { id: 'downPayment', label: 'Valor da entrada' },
  { id: 'installments', label: 'Quantidade de parcelas' },
  { id: 'installmentValue', label: 'Valor da parcela' },
  { id: 'dealValue', label: 'Valor da venda' },
  { id: 'contractDate', label: 'Data do fechamento' },
  { id: 'rejectionReason', label: 'Motivo da perda' },
  // visita e degustação (entram na agenda)
  ...(['visit', 'tasting'] as const).flatMap(k => {
    const label = k === 'visit' ? 'Visita' : 'Degustação';
    return [
      { id: `${k}Date`, label: `${label}: data` },
      { id: `${k}Time`, label: `${label}: horário` },
      { id: `${k}Pax`, label: `${label}: número de pessoas` },
      { id: `${k}Status`, label: `${label}: situação` },
    ];
  }),
  // funil
  { id: 'stage', label: 'Etapa do funil' },
  { id: 'owner', label: 'Responsável (SDR)' },
  { id: 'closer', label: 'Especialista (Closer)' },
  { id: 'sourceName', label: 'Origem' },
  { id: 'subSource', label: 'Sub-origem' },
  { id: 'createdAt', label: 'Data de criação do lead' },
  { id: 'tags', label: 'Tags' },
  { id: 'notes', label: 'Observações' },
  { id: 'extra', label: 'Guardar nas observações com o nome da coluna' },
  ...[1, 2, 3].flatMap(n => [
    { id: `c${n}name`, label: `Agregado ${n}: nome` },
    { id: `c${n}phone`, label: `Agregado ${n}: telefone` },
    { id: `c${n}email`, label: `Agregado ${n}: e-mail` },
    { id: `c${n}role`, label: `Agregado ${n}: relação` },
    { id: `c${n}birth`, label: `Agregado ${n}: nascimento` },
    { id: `c${n}cpf`, label: `Agregado ${n}: CPF` },
  ]),
];

/** Campos que aceitam mais de uma coluna. */
export const MULTI_TARGETS = ['', 'phone', 'notes', 'extra', 'tags'];

export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// a ordem importa: o mais específico primeiro
const HINTS: [string, RegExp][] = [
  ['', /^(id|codigo|code|lead id)\b|\bid$/],
  ['visitTime', /(hora|horario).*visita|visita.*(hora|horario)/],
  ['visitPax', /(pessoas|pax|acompanhantes).*visita|visita.*(pessoas|pax|acompanhantes)/],
  ['visitStatus', /(status|situacao).*visita|visita.*(status|situacao)/],
  ['visitDate', /visita/],
  ['tastingTime', /(hora|horario).*degusta|degusta.*(hora|horario)/],
  ['tastingPax', /(pessoas|pax|acompanhantes).*degusta|degusta.*(pessoas|pax|acompanhantes)/],
  ['tastingStatus', /(status|situacao).*degusta|degusta.*(status|situacao)/],
  ['tastingDate', /degusta/],
  ['creditCard', /cartao/],
  ['debBirth', /(nascimento|data).*(aniversariante|debutante)|(aniversariante|debutante).*(nascimento|data)/],
  ['debName', /aniversariante|debutante/],
  ['decisionMakers', /decisor/],
  ['profession', /profissao/],
  ['relation', /relacao|parentesco/],
  ['phone', /telefone|celular|whats|phone|fone/],
  ['email', /e-?mail/],
  ['cpf', /\bcpf\b/],
  ['createdAt', /criad[oa] em|data de criacao|data da criacao|created/],
  ['contractDate', /data.*(fechamento|contrato|venda)/],
  ['birthday', /nascimento|aniversario/],
  ['eventYear', /ano.*(festa|evento)/],
  ['eventDate', /data.*(festa|evento)|(festa|evento).*data/],
  ['eventType', /tipo.*(festa|evento)/],
  ['desiredPeriod', /periodo|data desejada/],
  ['estimatedGuests', /convidados|pessoas/],
  ['interestService', /pacote|servico|interesse/],
  ['urgency', /urgencia/],
  ['temperature', /temperatura/],
  ['paymentMethod', /pagamento/],
  ['downPayment', /entrada.*(valor|r\$)|valor.*entrada|^entrada$|sinal/],
  ['installmentValue', /valor.*parcela/],
  ['installments', /parcelas/],
  ['rejectionReason', /motivo.*(perda|perdid)/],
  ['dealValue', /valor.*(venda|fechado|contrato)|^venda/],
  ['estimatedBudget', /orcamento|valor|investimento/],
  ['neighborhood', /bairro/],
  ['address', /endereco/],
  ['tags', /\btags?\b|etiqueta/],
  ['notes', /observa|^nota|comentario/],
  ['stage', /etapa|estagio|fase|status/],
  ['closer', /closer|especialista/],
  ['owner', /responsavel|vendedor|\bsdr\b/],
  ['subSource', /sub.?origem/],
  ['sourceName', /origem|fonte/],
  ['name', /^nome|contato principal|nome completo|lead titulo|titulo do lead|^cliente$/],
];

export function guessMapping(headers: string[]): string[] {
  const used = new Set<string>();
  return headers.map(h => {
    // "Agregado 2 telefone" e afins ficam para a pessoa ligar
    if (/agregado/.test(norm(h))) return '';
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

/** "14:30", "14h", "14h30"; também aceita a hora junto da data. */
export function parseTime(value: string): string {
  const m = /(?:^|\s)(\d{1,2})\s*(?::|h)\s*(\d{2})?/i.exec(value.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return '';
  return `${m[1].padStart(2, '0')}:${m[2] || '00'}`;
}

export const parseYesNo = (value: string): boolean | undefined => {
  const v = norm(value);
  if (/^(sim|s|yes|true|1|x|possui|tem)$/.test(v)) return true;
  if (/^(nao|n|no|false|0|nao possui|nao tem)$/.test(v)) return false;
  return undefined;
};

const pick = <T,>(value: string, table: [RegExp, T][]): T | undefined => (value ? table.find(([re]) => re.test(norm(value)))?.[1] : undefined);
const EVENTS: [RegExp, string][] = [[/15|quinze|debut/, '15 Anos'], [/casamento|bodas|noiv/, 'Casamento'], [/infantil|crianca/, 'Infantil'], [/formatura/, 'Formatura'], [/corporativ|empresa/, 'Corporativo'], [/outro/, 'Outro']];
const URGENCY: [RegExp, string][] = [[/imediat|urgent|critic/, 'imediata'], [/alta/, 'alta'], [/medi/, 'media'], [/baixa/, 'baixa']];
const TEMPERATURE: [RegExp, string][] = [[/quente|hot/, 'hot'], [/morn|warm/, 'warm'], [/fri|cold/, 'cold']];
const ROLES: [RegExp, string][] = [[/mae|mother/, 'mother'], [/pai|father/, 'father'], [/noiv/, 'noivo'], [/tio|tia/, 'tio'], [/debutante/, 'debutante'], [/aniversariante/, 'aniversariante'], [/responsavel/, 'responsavel']];
export const parseRole = (value?: string) => pick(value || '', ROLES) || 'outro';

export interface PlannedCommitment { type: 'visit' | 'tasting'; date: string; time: string; pax: number; status: 'scheduled' | 'completed' | 'cancelled' | 'no_show' }

/** Sem situação no arquivo: data passada = realizada; hoje em diante = agendada. */
export function planCommitment(type: 'visit' | 'tasting', date: string, time: string, pax: string, status: string, today: string): PlannedCommitment | undefined {
  const day = parseDate(date);
  if (!day) return undefined;
  const told = pick(status, [[/cancel/, 'cancelled'], [/nao compareceu|faltou|no.?show/, 'no_show'], [/realiz|conclu|compareceu|feit/, 'completed'], [/agendad|marcad|confirmad/, 'scheduled']] as [RegExp, PlannedCommitment['status']][]);
  return {
    type, date: day, time: parseTime(time) || parseTime(date) || '12:00',
    pax: Number(pax.replace(/\D/g, '')) || 2,
    status: told || (day < today ? 'completed' : 'scheduled'),
  };
}

export interface PlannedContact { name: string; phone: string; email?: string; cpf?: string; birthday?: string; role: string }

export interface PlannedLead {
  line: number;
  name: string;
  phone: string;
  extraPhones: string[];
  /** campos da ficha já convertidos, prontos para gravar */
  fields: Record<string, string | number | boolean | undefined>;
  tags: string[];
  notes: string;
  stageValue: string;
  ownerValue: string;
  closerValue: string;
  createdAt?: string;
  linked: PlannedContact[];
  commitments: PlannedCommitment[];
  custom: Record<string, string>;
}

const TEXT_FIELDS = ['email', 'cpf', 'neighborhood', 'address', 'profession', 'decisionMakers', 'eventYear', 'desiredPeriod', 'interestService', 'paymentMethod', 'rejectionReason', 'sourceName', 'subSource'];
const DATE_FIELDS: Record<string, string> = { birthday: 'Nascimento', eventDate: 'Data da festa', contractDate: 'Data do fechamento', debBirth: 'Nascimento do aniversariante' };
const MONEY_FIELDS = ['estimatedBudget', 'downPayment', 'installmentValue', 'dealValue'];

export function planRows(headers: string[], rows: string[][], mapping: string[], today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })): PlannedLead[] {
  return rows.map((row, index) => {
    const all = (id: string) => mapping.map((m, i) => (m === id ? row[i] : '')).filter(Boolean);
    const one = (id: string) => all(id)[0] || '';
    const phones = [...new Set(all('phone').flatMap(splitPhones))];
    // o que não der para converter vai para as observações: nada se perde
    const unread: string[] = [];
    const convert = <T,>(id: string, label: string, to: (v: string) => T | undefined): T | undefined => {
      if (!one(id)) return undefined;
      const out = to(one(id));
      if (out === undefined || out === '') { unread.push(`${label}: ${one(id)}`); return undefined; }
      return out;
    };

    const fields: PlannedLead['fields'] = {};
    for (const id of TEXT_FIELDS) fields[id] = one(id) || undefined;
    fields.email = one('email').split(/[,; ]/)[0] || undefined;
    for (const [id, label] of Object.entries(DATE_FIELDS)) fields[id] = convert(id, label, parseDate);
    for (const id of MONEY_FIELDS) fields[id] = parseMoney(one(id));
    const count = (id: string) => { const n = Number(one(id).replace(/\D/g, '')); return n > 0 && n < 100000 ? n : undefined; };
    fields.estimatedGuests = count('estimatedGuests');
    fields.installments = count('installments');
    fields.hasCreditCard = convert('creditCard', 'Cartão de crédito', parseYesNo);
    fields.eventType = one('eventType') ? pick(one('eventType'), EVENTS) || 'Outro' : undefined;
    fields.urgencyLevel = convert('urgency', 'Urgência', v => pick(v, URGENCY));
    fields.temperature = convert('temperature', 'Temperatura', v => pick(v, TEMPERATURE));
    fields.primaryContactRole = one('relation') ? parseRole(one('relation')) : undefined;

    const linked: PlannedContact[] = [1, 2, 3].map(n => ({
      name: one(`c${n}name`), phone: splitPhones(one(`c${n}phone`))[0] || '', email: one(`c${n}email`) || undefined,
      cpf: one(`c${n}cpf`) || undefined, birthday: parseDate(one(`c${n}birth`)) || undefined, role: parseRole(one(`c${n}role`)),
    })).filter(c => c.name || c.phone || c.email);
    if (one('debName')) linked.unshift({ name: one('debName'), phone: '', birthday: fields.debBirth as string | undefined, role: 'aniversariante' });

    const commitments = (['visit', 'tasting'] as const).map(k => {
      const c = planCommitment(k, one(`${k}Date`), one(`${k}Time`), one(`${k}Pax`), one(`${k}Status`), today);
      if (!c && one(`${k}Date`)) unread.push(`${k === 'visit' ? 'Visita' : 'Degustação'}: ${one(`${k}Date`)} ${one(`${k}Time`)}`.trim());
      return c;
    }).filter((c): c is PlannedCommitment => Boolean(c));

    const notes = [
      ...all('notes'),
      ...mapping.map((m, i) => (m === 'extra' && row[i] ? `${headers[i]}: ${row[i]}` : '')).filter(Boolean),
      ...unread,
    ].join('\n');
    return {
      line: index + 2,
      name: one('name'),
      phone: phones[0] || '',
      extraPhones: phones.slice(1),
      fields,
      tags: [...new Set(all('tags').flatMap(t => t.split(/[,;|]/)).map(t => t.trim()).filter(Boolean))],
      notes,
      stageValue: one('stage'),
      ownerValue: one('owner'),
      closerValue: one('closer'),
      createdAt: parseDate(one('createdAt'), true) || undefined,
      linked,
      commitments,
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
