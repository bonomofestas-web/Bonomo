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
check('data e valor em formato brasileiro', planned[0].eventDate === '2027-03-05' && planned[0].estimatedBudget === 12500.5, planned[0]);
check('data inválida é recusada', parseDate('31/02/2027') === '' && parseMoney('1,500.00') === 1500);
const split = splitDuplicates(planned, []);
check('repetido no arquivo e sem telefone ficam de fora', split.ready.length === 1 && split.skipped.length === 2, split);
check('já existente no funil fica de fora', splitDuplicates(planned, ['5521999990000']).ready.length === 0);
console.log(failures ? `\n${failures} falha(s).` : '\nImportação OK.');
process.exit(failures ? 1 : 0);
