import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Comprovante de agendamento (visita/degustação) em imagem, gerado no servidor com o mesmo desenho do comprovante da tela
 * (AdminAppointmentReceiptModal): o agente de IA envia ao cliente pelo WhatsApp quando marca o compromisso.
 * Sem navegador: satori monta o SVG e resvg rasteriza em PNG (fonte Plus Jakarta Sans embutida em api/_assets/fonts).
 * As bibliotecas nativas (satori, resvg, sharp) são carregadas só quando um comprovante é gerado: se faltar alguma no ambiente,
 * só o comprovante falha (o agendamento e o resto do MCP continuam funcionando).
 */

export interface ReceiptData {
  type: 'visit' | 'tasting';
  code: string;
  leadName: string;
  leadPhone?: string | null;
  venueName: string;
  venueAddress?: string | null;
  venueLogoUrl?: string | null;
  dateStr: string; // AAAA-MM-DD
  timeStr: string; // HH:MM
  pax: number;
  closerName: string;
  closerRoleTitle?: string | null;
  closerPhotoUrl?: string | null;
  createdByName?: string | null;
  createdAtStr?: string | null;
}

const THEMES = {
  visit: { color: '#0EA5E9', soft: '#E7F5FD', border: '#9FD8F5', text: '#0369A1', full: 'Visita Comercial' },
  tasting: { color: '#D97706', soft: '#FBF1E3', border: '#EBC48F', text: '#B45309', full: 'Degustação Gastronômica' },
} as const;

const fontsDir = () => join(process.cwd(), 'api', '_assets', 'fonts');
let fonts: Array<{ name: string; data: Buffer; weight: 400 | 700 | 800; style: 'normal' }> | null = null;
const loadFonts = () => fonts ||= ([400, 700, 800] as const).map(weight => ({
  name: 'Plus Jakarta Sans', weight, style: 'normal' as const, data: readFileSync(join(fontsDir(), `plus-jakarta-sans-latin-${weight}-normal.woff`)),
}));

/** Imagem remota (https) vira PNG em data URI para o satori (que não lê webp): reduz a `size` px e aceita png/jpeg/webp/gif, até 5 MB, 5 s. Falhou: null (usa a alternativa sem imagem). */
async function dataUri(url: string | null | undefined, size: number): Promise<string | null> {
  try {
    const sharp = (await import('sharp')).default;
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return null;
    const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(5000) });
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !/^image\/(png|jpeg|jpg|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 5 * 1024 * 1024) return null;
    const png = await sharp(buf).resize(size, size, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch { return null; }
}

type Node = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node => ({ type, props: { style: { display: 'flex', ...style }, children, ...extra } });
const text = (t: string, style: Record<string, unknown>) => el('div', { flexDirection: 'column', ...style }, t);

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const formatPhone = (p?: string | null) => {
  const d = String(p || '').replace(/\D/g, '');
  const n = d.startsWith('55') && d.length > 11 ? d.slice(2) : d;
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return p || '';
};

const initialsOf = (name: string) => {
  const parts = name.replace(/\s*\([^)]*\)/g, '').replace(/\s*[-–—]\s*(closer|anfitrião|anfitriao|sdr|consultor|anfitriã|especialista).*/i, '').trim().split(/\s+/).filter(Boolean);
  return parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : (parts[0] ? parts[0].slice(0, 2).toUpperCase() : 'ES');
};

export async function renderReceiptPng(r: ReceiptData): Promise<Buffer> {
  const satori = (await import('satori')).default;
  const { Resvg } = await import('@resvg/resvg-js');
  const th = THEMES[r.type] || THEMES.visit;
  const [y, m, d] = r.dateStr.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  const fullDate = `${d} de ${MONTHS[m - 1]} de ${y}`;
  const code = r.code.startsWith('#') ? r.code : `#${r.code}`;
  const [logo, photo] = await Promise.all([dataUri(r.venueLogoUrl, 240), dataUri(r.closerPhotoUrl, 220)]);
  const label = (t: string) => text(t, { fontSize: 14, fontWeight: 700, color: '#475569' });
  const line = { padding: '16px 0', borderBottom: '1px solid #E2E8F0', flexDirection: 'column' } as const;

  const tree = el('div', { width: 585, flexDirection: 'column', background: '#FFFFFF', color: '#0F172A', fontFamily: 'Plus Jakarta Sans' }, [
    el('div', { height: 8, background: th.color }),
    el('div', { flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '28px 32px 0' }, [
      el('div', { width: 76, height: 76, borderRadius: 18, border: '1px solid #E2E8F0', padding: 8, alignItems: 'center', justifyContent: 'center', background: '#FFFFFF' },
        logo ? el('img', { width: 58, height: 58, objectFit: 'contain' }, undefined, { src: logo }) : text(initialsOf(r.venueName), { fontSize: 24, fontWeight: 800 })),
      text(r.venueName, { fontSize: 19, fontWeight: 800, marginTop: 12, textAlign: 'center' }),
      text(th.full, { fontSize: 15, fontWeight: 700, color: th.text, marginTop: 14 }),
      text('Agendamento confirmado', { fontSize: 28, fontWeight: 800 }),
    ]),
    el('div', { margin: '20px 32px 0', borderRadius: 18, background: th.soft, border: `1px solid ${th.border}`, padding: '18px 16px', flexDirection: 'column', alignItems: 'center' }, [
      text(wd, { fontSize: 16, fontWeight: 700, color: '#334155' }),
      text(fullDate, { fontSize: 23, fontWeight: 800 }),
      text(r.timeStr, { fontSize: 42, fontWeight: 800, color: th.text }),
    ]),
    el('div', { padding: '8px 32px 0', flexDirection: 'column' }, [
      el('div', line, [
        label('Cliente'),
        text(r.leadName, { fontSize: 19, fontWeight: 800 }),
        text(`${r.pax} ${r.pax === 1 ? 'pessoa' : 'pessoas'}${r.leadPhone ? ` • ${formatPhone(r.leadPhone)}` : ''}`, { fontSize: 15, fontWeight: 400, color: '#334155' }),
      ]),
      el('div', { ...line, flexDirection: 'row', alignItems: 'center' }, [
        el('div', { width: 52, height: 52, borderRadius: 26, background: '#1E293B', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: 18, fontWeight: 800, marginRight: 14 },
          photo ? el('img', { width: 52, height: 52, objectFit: 'cover' }, undefined, { src: photo }) : text(initialsOf(r.closerName), { color: '#FFFFFF', fontSize: 18, fontWeight: 800 })),
        el('div', { flexDirection: 'column' }, [
          label('Seu especialista'),
          text(r.closerName, { fontSize: 18, fontWeight: 800 }),
          ...(r.closerRoleTitle ? [text(r.closerRoleTitle, { fontSize: 14, fontWeight: 400, color: '#334155' })] : []),
        ]),
      ]),
      ...(r.venueAddress ? [el('div', line, [label('Endereço'), text(r.venueAddress, { fontSize: 16, fontWeight: 700 })])] : []),
    ]),
    el('div', { padding: '18px 32px 24px', flexDirection: 'column', alignItems: 'center' }, [
      text('Código do agendamento', { fontSize: 14, fontWeight: 700, color: '#475569' }),
      text(code, { fontSize: 21, fontWeight: 800, color: th.text }),
      text(`Agendado por ${r.createdByName || 'Equipe Comercial'}${r.createdAtStr ? ` • ${r.createdAtStr}` : ''}`, { fontSize: 12, fontWeight: 400, color: '#64748B', marginTop: 8 }),
    ]),
  ]);

  const svg = await satori(tree as any, { width: 585, fonts: loadFonts() as any });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: 1170 } }).render().asPng());
}
