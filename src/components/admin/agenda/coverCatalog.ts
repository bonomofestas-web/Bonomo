// Acervo de capas da Agenda: as ilustrações do sistema e como escolher a que cada item usa quando ninguém escolheu.

/** O que fica gravado: uma capa do acervo ou uma imagem enviada pela conta. */
export type CoverValue = { id: string } | { url: string; focus: number; bg: string; ink: string; x?: number; zoom?: number };

/** Texto claro em fundo escuro, e o contrário. */
export const isDarkColor = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) <= 140; };
export const inkFor = (bg: string) => (isDarkColor(bg) ? '#FFFFFF' : '#1F2937');

/** `focus` é a altura do desenho que o corte preserva (0 = topo) e `x` o lado, quando a capa fica estreita. */
/** `zoom` aproxima o desenho (ancorado à direita, na altura `oy`). */
export interface CoverArt { src: string; bg: string; ink: string; focus: number; x: number; zoom?: number; oy?: number; zx?: number }
export interface CoverEntry extends CoverArt { id: string; label: string; word?: string }

const party = (id: string, label: string, file: string, bg: string, ink: string, focus: number): CoverEntry => ({ id, label, src: `/capas-festa/${file}.webp`, bg, ink, focus, x: 50 });
// as ilustrações de agendamento vêm com bastante fundo em volta, por isso o zoom
const mark = (id: string, label: string, bg: string, ink: string, word?: string, zoom = 1.4, oy = 65): CoverEntry => ({ id, label, word, src: `/capas-marco/${id}.webp`, bg, ink, focus: 50, x: 85, zoom, oy });

export const COVERS: CoverEntry[] = [
  party('quinze', '15 anos (rosa)', 'quinze', '#F9D5D5', '#8E1F4B', 12),
  party('quinze-2', '15 anos (verde)', 'quinze-2', '#D8EBE5', '#135E55', 66),
  party('quinze-3', '15 anos (azul)', 'quinze-3', '#1E2D4E', '#FFFFFF', 54),
  party('casamento', 'Casamento', 'casamento', '#F5EBDF', '#6B4A23', 66),
  party('aniversario', 'Aniversário', 'aniversario', '#F2E4F1', '#6B1F73', 74),
  party('crianca', 'Infantil', 'crianca', '#FCF5D8', '#9A4A0B', 58),
  party('bebe', 'Chá e bebê', 'bebe', '#E9F4EE', '#14606B', 65),
  party('formatura', 'Formatura', 'formatura', '#EDF4EC', '#14532D', 46),
  party('corporativo', 'Corporativo', 'corporativo', '#1E4861', '#FFFFFF', 62),
  party('festa', 'Festa', 'festa', '#FAE2D6', '#8A2D3B', 40),
  mark('visita', 'Visita', '#E9F4FA', '#1E4E73', 'Visita'),
  mark('degustacao', 'Degustação', '#F5E5E6', '#7A2B3A', 'Degustação', 1.5, 72),
  mark('reuniao', 'Reunião', '#F6F1EC', '#6B4E33', 'Reunião', 1.18, 30),
  mark('online', 'Reunião online', '#F0EEF9', '#4B2E83', 'Online'),
  mark('atendimento', 'Atendimento', '#EBF6ED', '#1F5B3A', 'Atendimento'),
  mark('entrega', 'Entrega', '#FFF1E8', '#8A4B14', 'Entrega'),
  mark('execucao', 'Execução de serviço', '#FEF7E5', '#8A5A0B', 'Execução'),
  mark('foto-video', 'Foto e vídeo', '#10232A', '#FFFFFF', 'Gravação'),
  mark('aula', 'Aula e treinamento', '#E7F5F5', '#14606B', 'Aula'),
  mark('padrao', 'Padrão', '#EAEDF2', '#33445C'),
];
export const coverById = (id: string): CoverEntry | undefined => COVERS.find(c => c.id === id);

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export type PartyTheme = 'quinze' | 'wedding' | 'baby' | 'kids' | 'birthday' | 'graduation' | 'corporate' | 'party';
export const themeOf = (text: string): PartyTheme => {
  const t = plain(text);
  if (/cha de (bebe|fralda|revelacao)|revelacao|fralda|\bbebe\b|mesversario/.test(t)) return 'baby';
  if (/casament|wedding|noiv|bodas/.test(t)) return 'wedding';
  if (/\b15\b|quinze|debut/.test(t)) return 'quinze';
  if (/formatur/.test(t)) return 'graduation';
  if (/corporat|empresa|confratern/.test(t)) return 'corporate';
  // aniversário até 14 anos é festa de criança
  const years = /(\d{1,3})\s*an(o|inho)/.exec(t)?.[1];
  if (/infantil|kids|crianca|aninho/.test(t) || (years && Number(years) <= 14)) return 'kids';
  if (/anivers|\banos\b|\bcha\b/.test(t)) return 'birthday';
  return 'party';
};

const PARTY_ART: Record<PartyTheme, string> = { quinze: 'quinze', wedding: 'casamento', baby: 'bebe', kids: 'crianca', birthday: 'aniversario', graduation: 'formatura', corporate: 'corporativo', party: 'festa' };

/** 15 anos tem três versões: sorteada quando a Agenda abre, e a mesma enquanto ela está aberta. */
let seed = Math.floor(Math.random() * 1000);
export const shuffleCovers = () => { seed = Math.floor(Math.random() * 1000); };
export const partyCover = (title: string, type?: string): CoverEntry => {
  const theme = themeOf(`${type || ''} ${title}`);
  if (theme !== 'quinze') return coverById(PARTY_ART[theme])!;
  const hash = [...title].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return coverById(['quinze', 'quinze-2', 'quinze-3'][(hash + seed) % 3])!;
};

/** Capa automática de um agendamento ou prazo, pelo nome do tipo. */
export const markCoverId = (label: string): string => {
  const t = plain(label);
  if (/degusta/.test(t)) return 'degustacao';
  if (/visita/.test(t)) return 'visita';
  if (/online|video ?chamada|call\b|remot|meet|zoom/.test(t)) return 'online';
  if (/foto|video|filmag|grava|ensaio/.test(t)) return 'foto-video';
  if (/aula|treina|curso|mentoria/.test(t)) return 'aula';
  if (/entrega|delivery|retirada/.test(t)) return 'entrega';
  if (/execu|instala|manuten|montagem|reparo|obra|servico/.test(t)) return 'execucao';
  if (/reuni|alinhamento|orcamento/.test(t)) return 'reuniao';
  if (/atend|consulta|sessao|avaliac/.test(t)) return 'atendimento';
  return 'padrao';
};

export const zoomStyle = (art: CoverArt): { transform?: string; transformOrigin?: string } =>
  (art.zoom ? { transform: `scale(${art.zoom})`, transformOrigin: `${art.zx ?? 100}% ${art.oy ?? 50}%` } : {});

/** Imagem a desenhar: a escolhida (acervo ou enviada) ou a automática. */
export const artOf = (cover: CoverValue | null | undefined, fallback: CoverEntry): CoverArt & { word?: string; id?: string } => {
  if (cover && 'url' in cover) return { src: cover.url, bg: cover.bg, ink: cover.ink, focus: cover.focus, x: cover.x ?? 80, zoom: cover.zoom && cover.zoom > 1 ? cover.zoom : undefined, oy: cover.focus, zx: cover.x ?? 80 };
  return (cover && coverById(cover.id)) || fallback;
};
