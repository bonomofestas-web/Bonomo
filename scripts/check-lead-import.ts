/** Checagem das regras puras da importação de leads (não acessa o banco).  npx tsx scripts/check-lead-import.ts */
import { decodeCsv, parseCsv } from '../src/utils/csv';
import { guessMapping, parseDate, parseMoney, planRows, splitDuplicates } from '../src/services/leadImportPlan';

let failures = 0;
const check = (label: string, ok: boolean, info: unknown = '') => { if (!ok) failures++; console.log(`${ok ? 'OK  ' : 'FALHA'} ${label}${ok ? '' : ` → ${JSON.stringify(info)}`}`); };

const text = 'ID;Nome;Telefone comercial;Celular;Data da festa;Orçamento;Observações\n9;"Ana; Maria";\'+55 (21) 99999-0000;21 98888-0000, 21 97777-0000;05/03/2027;R$ 12.500,50;"linha 1\nlinha ""2"""\n10;Bia;21999990000;;;;\n11;Cris;;;;;\n';
const csv = parseCsv(decodeCsv(new TextEncoder().encode(`﻿${text}`).buffer as ArrayBuffer));
check('lê aspas, separador e quebra de linha no campo', csv.rows.length === 3 && csv.rows[0][1] === 'Ana; Maria' && csv.rows[0][6] === 'linha 1\nlinha "2"', csv);
const map = guessMapping(csv.headers);
check('ignora o código do arquivo e reconhece colunas', map[0] === '' && map[1] === 'name' && map[2] === 'phone' && map[3] === 'phone', map);
const planned = planRows(csv.headers, csv.rows, map);
check('vários telefones: um principal e os demais agregados', planned[0].phone === '5521999990000' && planned[0].extraPhones.length === 2, planned[0]);
check('data e valor em formato brasileiro', planned[0].fields.eventDate === '2027-03-05' && planned[0].fields.estimatedBudget === 12500.5, planned[0]);
check('data inválida é recusada', parseDate('31/02/2027') === '' && parseMoney('1,500.00') === 1500);
const split = splitDuplicates(planned, []);
check('repetido no arquivo e sem telefone ficam de fora', split.ready.length === 1 && split.skipped.length === 2, split);
check('já existente no funil fica de fora', splitDuplicates(planned, ['5521999990000']).ready.length === 0);
const ficha = parseCsv('Nome;Telefone;Cartão de crédito;Número de pessoas;Aniversariante;Data da degustação;Horário da degustação;Data da visita;Situação da visita\nAna;21999990000;Sim;120;Lia;10/01/2025;14h30;20/12/2030 10:00;\n');
const m2 = guessMapping(ficha.headers);
const [p] = planRows(ficha.headers, ficha.rows, m2, '2026-12-04');
check('cartão, convidados e aniversariante reconhecidos', p.fields.hasCreditCard === true && p.fields.estimatedGuests === 120 && p.linked[0]?.role === 'aniversariante', { m2, p });
const [visit, tasting] = p.commitments;
check('degustação passada entra realizada com data e hora', tasting?.type === 'tasting' && tasting.date === '2025-01-10' && tasting.time === '14:30' && tasting.status === 'completed', p.commitments);
check('visita futura entra agendada, hora junto da data', visit?.date === '2030-12-20' && visit.time === '10:00' && visit.status === 'scheduled', p.commitments);
console.log(failures ? `\n${failures} falha(s).` : '\nImportação OK.');
process.exit(failures ? 1 : 0);
