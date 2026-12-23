/**
 * Utilitário Universal de Formatação e Máscara de Telefone
 * Formata números brasileiros no padrão (XX) 9XXXX-XXXX ou (XX) XXXX-XXXX
 */

/**
 * Verifica se um identificador é um LID multi-dispositivo do WhatsApp: marcado com @lid ou com 14+ dígitos.
 * Regra ÚNICA do app (o serviço SSE reexporta esta; api/whatsapp-webhook.ts tem cópia idêntica, pois roda no servidor).
 * Número estrangeiro de 11 a 13 dígitos (ex.: Portugal 351 + 9) NÃO é LID: antes "12+ dígitos sem 55" virava LID.
 */
export const isLidIdentifier = (id?: string | null): boolean => {
  if (!id) return false;
  if (typeof id === 'string' && id.includes('@lid')) return true;
  const digits = String(id).replace(/\D/g, '');
  if (!digits) return false;
  return digits.length >= 14;
};

/**
 * Número de fora do Brasil (ex.: +1 EUA, +351 Portugal). Brasileiro nunca cai aqui:
 * - 12 ou 13 dígitos com 55 na frente = brasileiro com DDI;
 * - 10 ou 11 dígitos = brasileiro, EXCETO 11 dígitos em que o 3º dígito não é 9 (celular brasileiro sempre tem o 9 depois do DDD);
 * - "+" com outro país, ou 12 a 13 dígitos que não começam com 55 = estrangeiro.
 * Sem esse reconhecimento o envio ganhava um 55 na frente e o WhatsApp respondia "não está no WhatsApp".
 */
export const isInternationalPhone = (value?: string | null): boolean => {
  if (!value) return false;
  const raw = String(value).trim();
  if (raw.includes('@lid')) return false;
  const digits = raw.replace(/\D/g, '');
  if (!digits || digits.length >= 14) return false;
  if (raw.startsWith('+')) return !raw.startsWith('+55') && digits.length >= 8;
  if (digits.length === 11) return digits[2] !== '9';
  if (digits.length === 12 || digits.length === 13) return !digits.startsWith('55');
  return false;
};

/**
 * Sanitiza entrada de telefone brasileiro removendo DDI 55 redundante, espaços, parênteses e caracteres extras.
 * Retorna os dígitos nacionais limpos (DDD + número, até 11 dígitos, ex: 21996803826).
 */
export const sanitizeBrazilianPhone = (value?: string | null): string => {
  if (!value) return '';
  const raw = String(value).trim();
  if (isLidIdentifier(raw)) return raw;

  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';

  // Estrangeiro: guarda inteiro (sem tirar 55 nem cortar em 11 dígitos)
  if (isInternationalPhone(raw)) return digits;

  // Se o número começa com +55 ou foi colado com 55 no início e tem mais de 11 dígitos (+55 XX 9XXXX-XXXX ou 55XXXXXXXXXXX)
  if (digits.startsWith('55') && digits.length > 11) {
    digits = digits.slice(2);
  } else if (raw.startsWith('+55') && digits.startsWith('55')) {
    digits = digits.slice(2);
  }

  // Limita ao tamanho máximo nacional de 11 dígitos (DDD + 9 dígitos)
  return digits.slice(0, 11);
};

/** Privacidade do telefone: ligado para colaboradores com "ocultar telefone" (só os 4 últimos dígitos aparecem). */
let phoneHidden = false;
export const setPhoneHidden = (on: boolean) => { phoneHidden = on; };
export const isPhoneHidden = () => phoneHidden;
export const MASK_CHAR = '\u2022';
const maskDigits = (clean: string): string => {
  if (!clean) return '';
  const tail = clean.slice(-4);
  const hidden = Math.max(clean.length - 4, 0);
  return `${MASK_CHAR.repeat(Math.min(hidden, 7))}${hidden ? '-' : ''}${tail}`;
};
/** Texto do telefone já gravado, para mostrar em campo ou lista: completo, ou só os 4 últimos dígitos quando oculto. */
export const phoneView = (phone?: string | null): string => (phone ? (phoneHidden ? maskDigits(sanitizeBrazilianPhone(phone)) : maskPhoneInput(phone)) : '');

export const formatPhone = (phone?: string | null): string => {
  if (!phone) return '';
  
  // Se for LID do WhatsApp, não exibe string crua de dispositivo na interface
  if (isLidIdentifier(phone)) return '';

  const cleanDigits = sanitizeBrazilianPhone(phone);
  if (!cleanDigits) return '';
  if (phoneHidden) return maskDigits(cleanDigits);

  if (isInternationalPhone(phone)) {
    // EUA e Canadá: +1 (917) 832-4404; demais países: +DDI número
    return cleanDigits.length === 11 && cleanDigits[0] === '1'
      ? `+1 (${cleanDigits.slice(1, 4)}) ${cleanDigits.slice(4, 7)}-${cleanDigits.slice(7)}`
      : `+${cleanDigits}`;
  }

  // 1. Celular nacional com 11 dígitos: (XX) 9XXXX-XXXX
  if (cleanDigits.length === 11) {
    const ddd = cleanDigits.slice(0, 2);
    const part1 = cleanDigits.slice(2, 7);
    const part2 = cleanDigits.slice(7);
    return `(${ddd}) ${part1}-${part2}`;
  }
  
  // 2. Fixo nacional com 10 dígitos: (XX) XXXX-XXXX
  if (cleanDigits.length === 10) {
    const ddd = cleanDigits.slice(0, 2);
    const part1 = cleanDigits.slice(2, 6);
    const part2 = cleanDigits.slice(6);
    return `(${ddd}) ${part1}-${part2}`;
  }

  // 3. Menor que 10 dígitos: formatação progressiva
  if (cleanDigits.length > 6) {
    return `(${cleanDigits.slice(0, 2)}) ${cleanDigits.slice(2, cleanDigits.length - 4)}-${cleanDigits.slice(cleanDigits.length - 4)}`;
  }
  if (cleanDigits.length > 2) {
    return `(${cleanDigits.slice(0, 2)}) ${cleanDigits.slice(2)}`;
  }

  return cleanDigits;
};

export const maskPhoneInput = (value: string): string => {
  if (!value) return '';
  const digits = sanitizeBrazilianPhone(value);
  if (!digits) return '';

  if (isInternationalPhone(value)) return formatPhone(value);
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  // 11 dígitos (celular moderno com 9)
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};

/**
 * Normaliza número para envio oficial via WhatsApp / UAZAPI
 * Garante o DDI 55 em números nacionais com 10 ou 11 dígitos, preservando @lid e números internacionais.
 */
export const normalizeWhatsAppNumber = (phone?: string | null): string => {
  if (!phone) return '';
  const trimmed = phone.trim();
  if (trimmed.includes('@lid')) return trimmed;
  
  const clean = trimmed.replace(/@.*$/, '').replace(/\D/g, '');
  if (!clean) return '';
  
  // LID numérico longo (ex: 155555555555555)
  if (clean.length >= 14 && clean.startsWith('15')) {
    return `${clean}@lid`;
  }
  
  // Número brasileiro com 10 ou 11 dígitos (DDD + número, sem 55) -> adiciona 55.
  // Inclui o DDD 55 (RS): com o código do país teria no mínimo 12 dígitos, então 10/11 dígitos nunca já trazem o 55.
  if (isInternationalPhone(trimmed)) return clean;
  if (clean.length === 10 || clean.length === 11) {
    return `55${clean}`;
  }
  
  return clean;
};
