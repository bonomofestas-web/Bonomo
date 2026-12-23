// Teste de fumaça: gera um comprovante de exemplo. Falha se satori, sharp ou @resvg/resvg-js não estiverem instalados.
import { renderReceiptPng } from '../api/_handlers/agent-receipt';

const png = await renderReceiptPng({
  type: 'tasting', code: 'TESTE-0001', leadName: 'Cliente Teste', venueName: 'Unidade Teste',
  dateStr: '2026-12-30', timeStr: '15:00', pax: 2, closerName: 'Closer Teste',
});
if (!png || png.length < 2000) { console.error('Comprovante vazio'); process.exit(1); }
console.log(`Comprovante ok (${png.length} bytes)`);
