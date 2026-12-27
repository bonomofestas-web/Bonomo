// Formatos de mensagem do WhatsApp (botões, lista, enquete, carrossel, PIX). Usado pela tela e pelos avatares. Sem imports.

export type ButtonType = 'reply' | 'url' | 'call' | 'copy';
export interface MessageButton { type: ButtonType; label: string; value?: string }
export interface CarouselCard { text: string; image: string; buttons: MessageButton[] }
export interface ListSection { title?: string; items: Array<{ title: string; description?: string }> }

export type InteractiveSpec =
  | { kind: 'buttons'; text: string; footer?: string; media?: { url: string; type: 'image' | 'video' | 'document'; name?: string }; buttons: MessageButton[] }
  | { kind: 'list'; text: string; footer?: string; listButton: string; sections: ListSection[] }
  | { kind: 'poll'; text: string; options: string[]; multiple?: boolean }
  | { kind: 'carousel'; text: string; cards: CarouselCard[] }
  | { kind: 'pix'; pixType: string; pixKey: string; pixName?: string };

export const INTERACTIVE_LIMITS = { buttons: 3, label: 25, listItems: 10, pollOptions: 12, cards: 10, text: 1024 };
export const PIX_TYPES = ['CPF', 'CNPJ', 'PHONE', 'EMAIL', 'EVP'];
export const KIND_NAME: Record<InteractiveSpec['kind'], string> = { buttons: 'Botões', list: 'Lista de opções', poll: 'Enquete', carousel: 'Carrossel', pix: 'Chave PIX' };

export class InteractiveError extends Error {}
const fail = (m: string): never => { throw new InteractiveError(m); };

// "|" e quebra de linha são os separadores da API: não podem entrar em rótulo ou valor
const line = (v: unknown, max: number, what: string): string => {
  const s = String(v ?? '').replace(/[|\r\n]+/g, ' ').trim();
  if (!s) fail(`Preencha ${what}.`);
  if (s.length > max) fail(`${what}: no máximo ${max} caracteres.`);
  return s;
};
const body = (v: unknown, what = 'o texto da mensagem'): string => {
  const s = String(v ?? '').trim();
  if (!s) fail(`Preencha ${what}.`);
  if (s.length > INTERACTIVE_LIMITS.text) fail(`Texto com no máximo ${INTERACTIVE_LIMITS.text} caracteres.`);
  return s;
};
const httpsUrl = (v: unknown, what: string): string => {
  const s = String(v ?? '').trim();
  const url = !s || /^https?:\/\//i.test(s) ? s : `https://${s}`;
  if (!/^https?:\/\/[^\s|]+\.[^\s|]+$/i.test(url)) fail(`Informe um link válido em ${what}.`);
  return url;
};

const buttonsOf = (raw: unknown, where: string): MessageButton[] => {
  const list = Array.isArray(raw) ? raw as any[] : [];
  if (!list.length) fail(`Adicione ao menos um botão${where}.`);
  if (list.length > INTERACTIVE_LIMITS.buttons) fail(`No máximo ${INTERACTIVE_LIMITS.buttons} botões${where}.`);
  return list.map(b => {
    const type: ButtonType = ['url', 'call', 'copy'].includes(b?.type) ? b.type : 'reply';
    const label = line(b?.label, INTERACTIVE_LIMITS.label, 'o nome do botão');
    if (type === 'reply') return { type, label };
    if (type === 'url') return { type, label, value: httpsUrl(b?.value, `"${label}"`) };
    if (type === 'call') {
      const d = String(b?.value ?? '').replace(/\D/g, '');
      if (d.length < 10) fail(`Informe o telefone com DDD em "${label}".`);
      return { type, label, value: `+${d.length <= 11 ? '55' : ''}${d}` };
    }
    return { type, label, value: line(b?.value, 500, `o código de "${label}"`) };
  });
};

/** Confere e limpa o que veio da tela ou do avatar. Lança InteractiveError com a mensagem para quem montou. */
export const parseInteractive = (raw: any): InteractiveSpec => {
  const L = INTERACTIVE_LIMITS;
  const footer = String(raw?.footer ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60) || undefined;
  if (raw?.kind === 'buttons') {
    const buttons = buttonsOf(raw.buttons, '');
    // misturar resposta com link/ligar/copiar faz o WhatsApp Web não mostrar a mensagem
    if (buttons.some(b => b.type === 'reply') && buttons.some(b => b.type !== 'reply')) fail('Use só botões de resposta, ou só botões de link, ligar e copiar. Misturados não aparecem no WhatsApp Web.');
    const media = raw.media?.url ? { url: httpsUrl(raw.media.url, 'arquivo'), type: ['video', 'document'].includes(raw.media.type) ? raw.media.type : 'image', name: raw.media.name ? String(raw.media.name).slice(0, 120) : undefined } : undefined;
    return { kind: 'buttons', text: body(raw.text), footer, media, buttons };
  }
  if (raw?.kind === 'list') {
    const sections = (Array.isArray(raw.sections) ? raw.sections as any[] : []).map(s => ({
      title: String(s?.title ?? '').replace(/[|\r\n[\]]+/g, ' ').trim().slice(0, 24) || undefined,
      items: (Array.isArray(s?.items) ? s.items as any[] : []).filter(i => String(i?.title ?? '').trim()).map(i => ({
        title: line(String(i.title).replace(/[[\]]/g, ''), 24, 'o nome da opção'),
        description: String(i?.description ?? '').replace(/[|\r\n]+/g, ' ').trim().slice(0, 72) || undefined,
      })),
    })).filter(s => s.items.length);
    const total = sections.reduce((a, s) => a + s.items.length, 0);
    if (!total) fail('Adicione ao menos uma opção na lista.');
    if (total > L.listItems) fail(`No máximo ${L.listItems} opções na lista.`);
    return { kind: 'list', text: body(raw.text), footer, listButton: line(raw.listButton || 'Ver opções', 20, 'o botão da lista'), sections };
  }
  if (raw?.kind === 'poll') {
    const options = [...new Set((Array.isArray(raw.options) ? raw.options as unknown[] : []).filter(o => String(o ?? '').trim()).map(o => line(o, 100, 'a opção')))];
    if (options.length < 2 || options.length > L.pollOptions) fail(`A enquete precisa de 2 a ${L.pollOptions} opções diferentes.`);
    return { kind: 'poll', text: body(raw.text, 'a pergunta'), options, multiple: Boolean(raw.multiple) };
  }
  if (raw?.kind === 'carousel') {
    const cards = Array.isArray(raw.cards) ? raw.cards as any[] : [];
    if (cards.length < 2 || cards.length > L.cards) fail(`O carrossel precisa de 2 a ${L.cards} cartões.`);
    return {
      kind: 'carousel', text: body(raw.text),
      cards: cards.map((c, i) => {
        if (!String(c?.image ?? '').trim()) fail(`Envie a imagem do cartão ${i + 1}.`);
        return { text: body(c?.text, `o texto do cartão ${i + 1}`), image: httpsUrl(c.image, `imagem do cartão ${i + 1}`), buttons: buttonsOf(c?.buttons, ` no cartão ${i + 1}`) };
      }),
    };
  }
  if (raw?.kind === 'pix') {
    const pixType = String(raw.pixType || 'EVP').toUpperCase();
    if (!PIX_TYPES.includes(pixType)) fail(`Tipo de chave PIX: ${PIX_TYPES.join(', ')}.`);
    return { kind: 'pix', pixType, pixKey: line(raw.pixKey, 100, 'a chave PIX'), pixName: String(raw.pixName ?? '').trim().slice(0, 60) || undefined };
  }
  return fail('Formato deve ser um de: buttons, list, poll, carousel, pix.');
};

const choice = (b: MessageButton) => (b.type === 'reply' ? `${b.label}|${b.label}` : `${b.label}|${b.type === 'url' ? '' : `${b.type}:`}${b.value}`);

/** Rota e corpo da UAZAPI (sem o número). */
export const buildInteractiveRequest = (spec: InteractiveSpec): { path: string; body: Record<string, unknown> } => {
  switch (spec.kind) {
    case 'buttons':
      return { path: '/send/menu', body: { type: 'button', text: spec.text, footerText: spec.footer, choices: spec.buttons.map(choice), ...(spec.media ? { file: spec.media.url, ...(spec.media.name ? { docName: spec.media.name } : {}) } : {}) } };
    case 'list':
      return { path: '/send/menu', body: { type: 'list', text: spec.text, footerText: spec.footer, listButton: spec.listButton, choices: spec.sections.flatMap(s => [`[${s.title || 'Opções'}]`, ...s.items.map(i => `${i.title}|${i.title}${i.description ? `|${i.description}` : ''}`)]) } };
    case 'poll':
      return { path: '/send/menu', body: { type: 'poll', text: spec.text, choices: spec.options, selectableCount: spec.multiple ? spec.options.length : 1 } };
    case 'carousel':
      return { path: '/send/carousel', body: { text: spec.text, carousel: spec.cards.map(c => ({ text: c.text, image: c.image, buttons: c.buttons.map(b => ({ id: b.type === 'reply' ? b.label : b.value, text: b.label, type: b.type.toUpperCase() })) })) } };
    case 'pix':
      return { path: '/send/pix-button', body: { pixType: spec.pixType, pixKey: spec.pixKey, pixName: spec.pixName } };
  }
};

const buttonText = (b: MessageButton) => (b.type === 'reply' ? `[Botão] ${b.label}` : `[Botão] ${b.label}: ${b.value}`);

/** O que fica escrito na conversa: é o que a equipe, a busca e os avatares leem depois. */
export const interactiveSummary = (spec: InteractiveSpec): string => {
  switch (spec.kind) {
    case 'buttons': return [spec.text, spec.footer, ...spec.buttons.map(buttonText)].filter(Boolean).join('\n');
    case 'list': return [spec.text, spec.footer, `[Lista] ${spec.listButton}`, ...spec.sections.flatMap(s => s.items.map(i => `- ${i.title}`))].filter(Boolean).join('\n');
    case 'poll': return [`[Enquete] ${spec.text}`, ...spec.options.map(o => `- ${o}`)].join('\n');
    case 'carousel': return [spec.text, ...spec.cards.map((c, i) => `[Cartão ${i + 1}] ${c.text}\n${c.buttons.map(buttonText).join('\n')}`)].join('\n');
    case 'pix': return `[Chave PIX] ${spec.pixName ? `${spec.pixName}: ` : ''}${spec.pixKey}`;
  }
};
