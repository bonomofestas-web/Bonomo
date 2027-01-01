// Onde o código foi enviado, sem mostrar o contato inteiro: 3 primeiras letras do e-mail, 4 últimos dígitos do telefone.
export const maskEmail = (email: string) => `${email.trim().slice(0, 3)}•••••`;
export const maskPhone = (phone: string) => `final ${phone.replace(/\D/g, '').slice(-4)}`;
