/** Uma definição só de "mensagem enviada" para o dashboard e a Produtividade. */
export const isSentMessage = (type?: string | null, title?: string | null): boolean => type === 'contact' && /enviad|^documento:/i.test(title || ''); // documento enviado sai como "Documento: nome"
