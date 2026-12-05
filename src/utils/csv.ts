/** Leitura de CSV (aspas, quebras de linha dentro do campo, separador ; , ou tab). */

/** UTF-8; se o arquivo veio do Excel em Latin-1, usa windows-1252. */
export function decodeCsv(buffer: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}

function detectDelimiter(text: string): string {
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length).replace(/"[^"]*"/g, '');
  return [';', ',', '\t'].map(d => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
}

export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const delimiter = detectDelimiter(text);
  const all: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); all.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); all.push(row); }
  const [head = [], ...rest] = all.filter(r => r.some(v => v.trim()));
  return {
    headers: head.map((h, i) => h.trim() || `Coluna ${i + 1}`),
    rows: rest.map(r => head.map((_, i) => (r[i] || '').trim())),
  };
}
