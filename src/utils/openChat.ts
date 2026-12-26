/** Conversa aberta na tela agora: resposta nela faz o toque discreto, para quem estiver nela (responsável ou não). */
let openId: string | null = null;
let openPhones = new Set<string>();
const tail = (p?: string | null) => String(p || '').replace(/\D/g, '').slice(-8);

export const setOpenChat = (leadId: string | null, phones: Array<string | null | undefined> = []) => {
  openId = leadId;
  openPhones = new Set(phones.map(tail).filter(t => t.length === 8));
};
/** A mensagem é da conversa aberta? No pós-venda a tela usa o cliente, então o telefone também vale. */
export const isChatOpen = (leadId?: string | null, phone?: string | null) => Boolean(openId && (leadId === openId || openPhones.has(tail(phone))));
export const isAppOnScreen = () => typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();
