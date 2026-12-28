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
  /** Capa escolhida no tipo de agendamento; vazio usa a do sistema. */
  cover?: { id?: string; url?: string; focus?: number; bg?: string; ink?: string; x?: number; zoom?: number } | null;
  /** Visual da confirmação do tipo (settings.receipt). */
  look?: { theme?: 'light' | 'dark'; logoBox?: boolean; layout?: 'classic' | 'center'; dim?: number; color?: string; accent?: string; font?: 'simple' | 'elegant' | 'script' } | null;
  /** Fundo da logo escolhido no negócio; vazio decide pela cor dela. */
  venueLogoBackground?: string | null;
}

const TONES = {
  light: { bg: '#FFFFFF', ink: '#0F172A', soft: '#334155', muted: '#64748B', line: '#E2E8F0' },
  dark: { bg: '#101114', ink: '#F8FAFC', soft: '#D5D9E0', muted: '#9AA1AD', line: '#2A2D34' },
};

/** Claro, escuro ou a cor escolhida (mesma regra de toneOf no navegador). */
function toneOf(look: ReceiptData['look']) {
  const color = /^#[0-9a-fA-F]{6}$/.test(look?.color || '') ? look!.color! : '';
  const n = parseInt(color.slice(1) || '0', 16);
  const dark = color ? 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) <= 140 : look?.theme === 'dark';
  const base = TONES[dark ? 'dark' : 'light'];
  return { ...base, bg: color || base.bg, dark, custom: Boolean(color) };
}

/** Com imagem própria na capa, a cor de fundo é a escolhida nela. */
const colorOf = (r: ReceiptData): ReceiptData['look'] => (r.cover?.url ? { ...r.look, color: r.cover.bg } : r.look);

async function looseLogo(uri: string, bg: string, ink: string): Promise<string | null> {
  try {
    const sharp = (await import('sharp')).default;
    const { data, info } = await sharp(Buffer.from(uri.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let sum = 0, seen = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) { sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; seen++; }
    if (!seen || 1 - seen / (info.width * info.height) <= 0.05) return null;
    const n = parseInt(bg.slice(1, 7), 16), card = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
    if (Math.abs(sum / seen - card) >= 80) return uri;
    const c = parseInt(ink.slice(1, 7), 16);
    for (let i = 0; i < data.length; i += 4) { data[i] = c >> 16; data[i + 1] = (c >> 8) & 255; data[i + 2] = c & 255; }
    const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch { return null; }
}

/** Logo clara ou dourada pede fundo escuro (mesma regra do SmartVenueLogo). */
async function logoIsLight(uri: string): Promise<boolean> {
  try {
    const sharp = (await import('sharp')).default;
    const data = await sharp(Buffer.from(uri.split(',')[1], 'base64')).resize(24, 24, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
    let sum = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) { sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; n++; }
    return !n || sum / n > 115;
  } catch { return true; }
}

type Art = { file: string; bg: string; ink: string; focus: number; zoom?: number; oy?: number };
const party = (file: string, bg: string, ink: string, focus: number): Art => ({ file, bg, ink, focus });
const mark = (file: string, bg: string, ink: string, zoom = 1.4, oy = 65): Art => ({ file, bg, ink, focus: 50, zoom, oy });
// espelho de src/components/admin/agenda/coverCatalog.ts
const ART: Record<string, Art> = Object.fromEntries([
  party('quinze', '#F9D5D5', '#8E1F4B', 12), party('quinze-2', '#D8EBE5', '#135E55', 66), party('quinze-3', '#1E2D4E', '#FFFFFF', 54),
  party('casamento', '#F5EBDF', '#6B4A23', 66), party('aniversario', '#F2E4F1', '#6B1F73', 74), party('crianca', '#FCF5D8', '#9A4A0B', 58),
  party('bebe', '#E9F4EE', '#14606B', 65), party('formatura', '#EDF4EC', '#14532D', 46), party('corporativo', '#1E4861', '#FFFFFF', 62), party('festa', '#FAE2D6', '#8A2D3B', 40),
  mark('visita', '#E9F4FA', '#1E4E73'), mark('degustacao', '#F5E5E6', '#7A2B3A', 1.5, 72), mark('reuniao', '#F6F1EC', '#6B4E33', 1.18, 30), mark('online', '#F0EEF9', '#4B2E83'),
  mark('atendimento', '#EBF6ED', '#1F5B3A'), mark('entrega', '#FFF1E8', '#8A4B14'), mark('execucao', '#FEF7E5', '#8A5A0B'), mark('foto-video', '#10232A', '#FFFFFF'),
  mark('aula', '#E7F5F5', '#14606B'), mark('padrao', '#EAEDF2', '#33445C'),
].map(a => [a.file, a]));

const THEMES = {
  visit: { color: '#0EA5E9', soft: '#E7F5FD', border: '#9FD8F5', text: '#0369A1', full: 'Visita Comercial' },
  tasting: { color: '#D97706', soft: '#FBF1E3', border: '#EBC48F', text: '#B45309', full: 'Degustação Gastronômica' },
} as const;

const fontsDir = () => join(process.cwd(), 'api', '_assets', 'fonts');
let fonts: Array<{ name: string; data: Buffer; weight: 400 | 700 | 800; style: 'normal' | 'italic' }> | null = null;
const loadFonts = () => fonts ||= [...([400, 700, 800] as const).map(weight => ({
  name: 'Plus Jakarta Sans', weight, style: 'normal' as const, data: readFileSync(join(fontsDir(), `plus-jakarta-sans-latin-${weight}-normal.woff`)),
})),
  // as mesmas fontes opcionais de src/components/admin/agenda/cardFonts.ts
  { name: 'F5 Elegante', weight: 700 as const, style: 'italic' as const, data: readFileSync(join(fontsDir(), 'playfair-display-latin-700-italic.woff')) },
  { name: 'F5 Manuscrita', weight: 700 as const, style: 'normal' as const, data: readFileSync(join(fontsDir(), 'dancing-script-latin-700-normal.woff')) }];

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

/** Topo dissolvendo na cor do cartão, na mesma conta de src/utils/receiptBanner.ts. Falhou: fica a cor lisa. */
async function banner(r: ReceiptData, card: string): Promise<{ src: string | null; base: string; ink: string; h: number }> {
  const classic = r.look?.layout !== 'center';
  const tone = toneOf(colorOf(r));
  const W = 1170, H = classic ? 520 : 600;
  const photo = r.cover?.url || null;
  const focus = r.cover?.focus ?? 50;
  const dim = r.look?.dim ?? (r.look?.logoBox === false ? 35 : 0);
  const x = r.cover?.x ?? 50;
  const zoom = Math.min(3, Math.max(1, r.cover?.zoom || 1));
  const art = photo ? null : ART[r.cover?.id || ''] || ART[r.type === 'tasting' ? 'degustacao' : 'visita'];
  const own = classic && !tone.dark && !tone.custom && art;
  const base = own ? art.bg : card;
  const ink = own ? art.ink : tone.ink;
  const stop = (offset: number, color: string, opacity: number) => `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`;
  const svg = (body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${body}</svg>`);
  const gradient = (vertical: boolean, x: number, width: number, stops: string) =>
    svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops}</linearGradient></defs><rect x="${x}" width="${width}" height="${H}" fill="url(#f)"/>`);
  try {
    const sharp = (await import('sharp')).default;
    const layers: Array<{ input: Buffer; left?: number; top?: number }> = [];
    let edge = 0;
    if (art) {
      const file = readFileSync(join(process.cwd(), 'api', '_assets', 'capas', `${art.file}.webp`));
      const meta = await sharp(file).metadata();
      const h = Math.round(440 * (art.zoom || 1)), w = Math.round(meta.width! * (h / meta.height!));
      const top = Math.round((h - 440) * ((art.zoom ? art.oy ?? 50 : art.focus) / 100));
      const width = Math.min(w, W), height = Math.min(h - top, H);
      edge = Math.max(0, W - w);
      layers.push({ input: await sharp(await sharp(file).resize(w, h).toBuffer()).extract({ left: w - width, top, width, height }).png().toBuffer(), left: W - width, top: 0 });
    } else {
      const uri = await dataUri(photo, 2000);
      if (!uri) return { src: null, base, ink, h: H };
      const file = Buffer.from(uri.split(',')[1], 'base64');
      const meta = await sharp(file).metadata();
      edge = classic ? 351 : 0;
      const boxW = W - edge;
      const scale = Math.max(boxW / meta.width!, H / meta.height!) * zoom;
      const w = Math.max(boxW, Math.round(meta.width! * scale)), h = Math.max(H, Math.round(meta.height! * scale));
      layers.push({ input: await sharp(await sharp(file).resize(w, h).toBuffer()).extract({ left: Math.round((w - boxW) * (x / 100)), top: Math.round((h - H) * (focus / 100)), width: boxW, height: H }).png().toBuffer(), left: edge, top: 0 });
    }
    if (dim > 0) layers.push({ input: svg(`<rect width="${W}" height="${H}" fill="${card}" fill-opacity="${dim / 100}"/>`) });
    if (classic || art) {
      const color = classic ? base : art!.bg;
      const start = classic ? 420 : edge;
      const end = classic ? 780 : edge + 260;
      layers.push({ input: svg(`<defs><linearGradient id="s" gradientUnits="userSpaceOnUse" x1="${start}" y1="0" x2="${end}" y2="0">${stop(0, color, 1)}${stop(1, color, 0)}</linearGradient></defs><rect width="${end}" height="${H}" fill="url(#s)"/>`) });
    }
    layers.push({ input: gradient(true, 0, W, classic ? stop(0.78, card, 0) + stop(1, card, 1) : stop(0.38, card, 0) + stop(0.66, card, 0.85) + stop(0.82, card, 1)) });
    const png = await sharp({ create: { width: W, height: H, channels: 4, background: classic ? base : art?.bg || card } }).composite(layers).png().toBuffer();
    return { src: `data:image/png;base64,${png.toString('base64')}`, base, ink, h: H };
  } catch { return { src: null, base, ink, h: H }; }
}

export async function renderReceiptPng(r: ReceiptData): Promise<Buffer> {
  const satori = (await import('satori')).default;
  const { Resvg } = await import('@resvg/resvg-js');
  const system = THEMES[r.type] || THEMES.visit;
  const accent = /^#[0-9a-fA-F]{6}$/.test(r.look?.accent || '') ? r.look!.accent! : '';
  const th = accent ? { ...system, color: accent, text: accent, soft: `${accent}1A`, border: `${accent}66` } : system;
  const [y, m, d] = r.dateStr.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  const fullDate = `${d} de ${MONTHS[m - 1]} de ${y}`;
  const code = r.code.startsWith('#') ? r.code : `#${r.code}`;
  const tone = toneOf(colorOf(r));
  const dark = tone.dark;
  const [logo, photo, top] = await Promise.all([dataUri(r.venueLogoUrl, 240), dataUri(r.closerPhotoUrl, 220), banner(r, tone.bg)]);
  const darkLogo = r.venueLogoBackground ? r.venueLogoBackground === 'dark' : logo ? await logoIsLight(logo) : true;
  const label = (t: string) => text(t, { fontSize: 14, fontWeight: 700, color: tone.muted });
  const line = { padding: '16px 0', borderBottom: `1px solid ${tone.line}`, flexDirection: 'column' } as const;

  const center = r.look?.layout === 'center';
  // logo solta: pintada quando some no fundo; sem transparência, volta para o quadrado (igual AdaptiveLogo.tsx)
  const loose = r.look?.logoBox === false && logo ? await looseLogo(logo, top.base, top.ink) : null;
  const plain = Boolean(loose);
  const height = top.h / 2;
  const title = r.type === 'tasting' ? 'Degustação' : 'Visita';
  const font = r.look?.font;
  const titleStyle = { fontSize: 31, fontWeight: font === 'elegant' || font === 'script' ? 700 : 800, lineHeight: 1.25,
    ...(font === 'elegant' ? { fontFamily: 'F5 Elegante', fontStyle: 'italic' } : font === 'script' ? { fontFamily: 'F5 Manuscrita' } : {}) };
  const logoMark = (size: number, plainW: number, plainH: number) => plain
    ? el('img', { width: plainW, height: plainH, objectFit: 'contain' }, undefined, { src: loose })
    : el('div', { width: size, height: size, borderRadius: Math.round(size * 0.22), alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: darkLogo ? '#111116' : '#FFFFFF' },
      logo ? el('img', { width: Math.round(size * 0.77), height: Math.round(size * 0.77), objectFit: 'contain' }, undefined, { src: logo }) : text(initialsOf(r.venueName), { fontSize: Math.round(size * 0.31), fontWeight: 800, color: darkLogo ? '#FFFFFF' : '#0F172A' }));
  const topBlock = el('div', { width: 585, height, position: 'relative', background: top.base, color: top.ink }, [
    ...(top.src ? [el('img', { position: 'absolute', top: 0, left: 0, width: 585, height }, undefined, { src: top.src, width: 585, height })] : []),
    ...(center ? [
      el('div', { position: 'absolute', left: 0, top: 0, width: 585, height: 204, alignItems: 'center', justifyContent: 'center' }, [logoMark(104, 220, 130)]),
      el('div', { position: 'absolute', left: 32, bottom: 0, width: 521, flexDirection: 'column', alignItems: 'center', textAlign: 'center' }, [
        text(r.venueName, { fontSize: 15, fontWeight: 800 }),
        text(title, titleStyle),
        text('Agendamento confirmado', { fontSize: 14, fontWeight: 700, color: th.color }),
      ]),
    ] : [
      el('div', { position: 'absolute', left: 28, top: 22, alignItems: 'center' }, [
        logoMark(60, 130, 60),
        text(r.venueName, { fontSize: 15, fontWeight: 800, marginLeft: 12, maxWidth: 240 }),
      ]),
      el('div', { position: 'absolute', left: 28, bottom: 38, width: 340, flexDirection: 'column' }, [
        text(title, titleStyle),
        text('Agendamento confirmado', { fontSize: 14, fontWeight: 700 }),
      ]),
    ]),
  ]);

  const tree = el('div', { width: 585, flexDirection: 'column', background: tone.bg, color: tone.ink, fontFamily: 'Plus Jakarta Sans' }, [
    topBlock,
    el('div', { margin: '20px 32px 0', borderRadius: 18, background: dark ? `${th.color}22` : th.soft, border: `1px solid ${dark ? `${th.color}55` : th.border}`, padding: '16px 20px', alignItems: 'center', justifyContent: 'space-between' }, [
      el('div', { flexDirection: 'column' }, [
        text(wd, { fontSize: 15, fontWeight: 700, color: tone.soft }),
        text(fullDate, { fontSize: 21, fontWeight: 800 }),
      ]),
      text(r.timeStr, { fontSize: 37, fontWeight: 800, color: dark ? th.color : th.text }),
    ]),
    el('div', { padding: '8px 32px 0', flexDirection: 'column' }, [
      el('div', line, [
        label('Cliente'),
        text(r.leadName, { fontSize: 19, fontWeight: 800 }),
        text(`${r.pax} ${r.pax === 1 ? 'pessoa' : 'pessoas'}${r.leadPhone ? ` • ${formatPhone(r.leadPhone)}` : ''}`, { fontSize: 15, fontWeight: 400, color: tone.soft }),
      ]),
      el('div', { ...line, flexDirection: 'row', alignItems: 'center' }, [
        el('div', { width: 52, height: 52, borderRadius: 26, background: '#1E293B', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: 18, fontWeight: 800, marginRight: 14 },
          photo ? el('img', { width: 52, height: 52, objectFit: 'cover' }, undefined, { src: photo }) : text(initialsOf(r.closerName), { color: '#FFFFFF', fontSize: 18, fontWeight: 800 })),
        el('div', { flexDirection: 'column' }, [
          label('Seu especialista'),
          text(r.closerName, { fontSize: 18, fontWeight: 800 }),
          ...(r.closerRoleTitle ? [text(r.closerRoleTitle, { fontSize: 14, fontWeight: 400, color: tone.soft })] : []),
        ]),
      ]),
      ...(r.venueAddress ? [el('div', line, [label('Endereço'), text(r.venueAddress, { fontSize: 16, fontWeight: 700 })])] : []),
    ]),
    el('div', { padding: '18px 32px 24px', flexDirection: 'column', alignItems: 'center' }, [
      text('Código do agendamento', { fontSize: 14, fontWeight: 700, color: tone.muted }),
      text(code, { fontSize: 21, fontWeight: 800, color: dark ? th.color : th.text }),
      text(`Agendado por ${r.createdByName || 'Equipe Comercial'}${r.createdAtStr ? ` • ${r.createdAtStr}` : ''}`, { fontSize: 12, fontWeight: 400, color: tone.muted, marginTop: 8 }),
    ]),
  ]);

  const svg = await satori(tree as any, { width: 585, fonts: loadFonts() as any });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: 1170 } }).render().asPng());
}
