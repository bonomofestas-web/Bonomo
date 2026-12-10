import type { Lead } from '../types/admin';

/**
 * Retorna as chaves de campos que estão faltantes para destacar visualmente em vermelho na ficha.
 */
export function getMissingLeadFieldKeys(lead: Lead): Set<string> {
  const missing = new Set<string>();

  // 1. Contato / Telefone
  const validContacts = (lead.contacts || []).filter(c => c.name?.trim() && c.phone?.trim() && c.phone.replace(/\D/g, '').length >= 8);
  const mainPhoneClean = (lead.phone || '').replace(/\D/g, '');
  if (validContacts.length === 0 && mainPhoneClean.length < 8) {
    missing.add('phone');
    missing.add('contacts');
  }

  // 2. Tipo do Evento
  if (!lead.eventType?.trim()) {
    missing.add('eventType');
  }

  // 3. Nome do(a) Aniversariante
  const personName = (lead as any).birthdayPersonName?.trim() || lead.debutanteName?.trim() || lead.name?.trim();
  if (!personName) {
    missing.add('birthdayPersonName');
  }

  // 4. Data de Aniversário
  const birthDate = lead.debutanteBirthDate || lead.birthday;
  if (!birthDate) {
    missing.add('debutanteBirthDate');
    missing.add('birthday');
  }

  // 5. Convidados
  if (!lead.estimatedGuests || lead.estimatedGuests <= 0) {
    missing.add('estimatedGuests');
  }

  // 6. Período Desejado
  const hasPeriod = Boolean(lead.desiredPeriod?.trim() || lead.eventYear || lead.eventDate || lead.partyDate);
  if (!hasPeriod) {
    missing.add('desiredPeriod');
  }

  // 7. Valor da Venda / Orçamento
  const hasValue = (lead.dealValue && lead.dealValue > 0) || (lead.estimatedBudget && lead.estimatedBudget > 0);
  if (!hasValue) {
    missing.add('dealValue');
    missing.add('estimatedBudget');
  }

  // 8. Pacote
  const hasPackage = Boolean(lead.packageSold?.trim() || lead.interestService?.trim());
  if (!hasPackage) {
    missing.add('packageSold');
    missing.add('interestService');
  }

  // 9. Forma de Pagamento
  if (!lead.paymentMethod?.trim()) {
    missing.add('paymentMethod');
  }

  // 10. SDR
  if (!lead.sdrId?.trim() && !lead.assignedTo?.trim()) {
    missing.add('sdrId');
  }

  // 11. Closer
  if (!lead.closerId?.trim()) {
    missing.add('closerId');
  }

  // 12. Entrada
  if (lead.downPayment === undefined || lead.downPayment === null) {
    missing.add('downPayment');
  }

  // 13. Parcelas
  const hasInstallments = Boolean((lead.installments && lead.installments > 0) || (lead.installmentValue && lead.installmentValue > 0));
  if (!hasInstallments) {
    missing.add('installments');
  }

  // 14. Cartão de Crédito
  if (lead.hasCreditCard === undefined || lead.hasCreditCard === null) {
    missing.add('hasCreditCard');
  }

  // 15. E-mail
  const hasEmail = Boolean(lead.email?.trim() || lead.contacts?.some(c => c.email?.trim()));
  if (!hasEmail) {
    missing.add('email');
  }

  // 16. CPF
  const hasCpf = Boolean(lead.cpf?.trim() || lead.contacts?.some(c => c.cpf?.trim()));
  if (!hasCpf) {
    missing.add('cpf');
  }

  // 17. Bairro
  const hasNeighborhood = Boolean(lead.neighborhood?.trim() || lead.contacts?.some(c => c.neighborhood?.trim()));
  if (!hasNeighborhood) {
    missing.add('neighborhood');
  }

  // 18. Endereço
  const hasAddress = Boolean(lead.address?.trim() || lead.contacts?.some(c => c.address?.trim()));
  if (!hasAddress) {
    missing.add('address');
  }

  return missing;
}
