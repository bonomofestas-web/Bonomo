import { bySegment } from '../../utils/segment';
import { eventFieldOn, eventFieldRequired, eventTypeOf, prefillExtra, useContractForm, type ContractExtraValues } from '../../utils/contractForm';
import { ContractExtraFields } from './contracts/ContractExtraFields';
import { PaymentPlanEditor, type CardTerminalOption } from './finance/PaymentPlanEditor';
import { EMPTY_PLAN, parsePlan, type PaymentPlan, type PlanValidation } from '../../utils/paymentPlan';
import { financeService } from '../../services/financeService';
import { marketplaceService, type MarketplaceItem } from '../../services/marketplaceService';
import { DateField, Select } from '../ui';
import { proposalService } from '../../services/proposalService';
import { cloudflareR2Service } from '../../lib/cloudflareR2';
import type { Proposal } from '../../types/admin';
import React, { useState, useMemo, useEffect } from 'react';
import { X, DollarSign, Package, FileText, UserCheck, User, ChevronDown, ChevronUp } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import type { Lead } from '../../types/admin';
import { toast } from 'sonner';
import { samePhone } from '../../utils/phoneDuplicates';
import { formatEventType } from '../../utils/roleLabels';
import { CatalogField, catalogValue } from './catalog/CatalogField';

interface CloseDealValueModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  targetStageId?: string;
  onConfirmSale: (
    leadId: string, 
    dealValue: number, 
    packageSold: string, 
    closerNotes: string,
    extraOptions?: {
      contractTitle?: string;
      productItemId?: string | null;
      productQty?: number | null;
      downPayment?: number;
      installmentsCount?: number;
      paymentPlan?: import('../../utils/paymentPlan').PaymentPlan;
      hasCreditCard?: boolean;
      contractSignedFileUrl?: string;
      contractSignedFileName?: string;
      paymentFileUrl?: string;
      paymentFileName?: string;
      guestCount?: number;
      eventYear?: number | string;
      updateExistingClient?: boolean;
      existingClientId?: string;
      createNewClient?: boolean;
      targetStageId?: string;
      birthdayPersonName?: string;
      birthdayPersonPhone?: string;
      birthdayPersonBirthdate?: string;
      payerName?: string;
      payerPhone?: string;
      payerEmail?: string;
      payerCpf?: string;
      payerAddress?: string;
      payerNeighborhood?: string;
      paymentTerms?: string;
      promises?: string;
      specialConditions?: { financeiro?: string; decoracao?: string; outros?: string };
      eventDate?: string;
      eventType?: string;
      proposalId?: string;
      proposalCode?: string;
      extraFields?: ContractExtraValues;
    }
  ) => void;
}

/** Data e ano da festa já preenchidos na ficha: campo do lead ou contato da aniversariante. */
const fichaDate = (lead?: Lead | null): string => {
  const contacts = [...(lead?.contacts || [])].sort((a, b) => Number(b.role === 'debutante' || (b.role as any) === 'aniversariante') - Number(a.role === 'debutante' || (a.role as any) === 'aniversariante'));
  return String(lead?.partyDate || lead?.eventDate || contacts.find(c => c.eventDate)?.eventDate || '').slice(0, 10);
};
const fichaYear = (lead?: Lead | null): string => String(fichaDate(lead).slice(0, 4) || lead?.eventYear || '');
const fichaGuests = (lead?: Lead | null): number => Number(lead?.estimatedGuests || (lead as any)?.guestCount || 0);
const fichaCard = (lead?: Lead | null): boolean | undefined => (lead?.hasCreditCard ?? (lead as any)?.customFieldValues?.hasCreditCard) ?? undefined;


const proposalNotes = (p: Proposal): string => [
  `Proposta aceita: ${p.proposalCode}`,
  [p.packageName, p.guestCount ? `${p.guestCount} convidados` : ''].filter(Boolean).join(' • '),
  p.paymentSummary ? `Pagamento: ${p.paymentSummary}` : '',
  p.notes || '',
].filter(Boolean).join('\n');

export const CloseDealValueModal: React.FC<CloseDealValueModalProps> = ({
  isOpen,
  onClose,
  lead,
  targetStageId,
  onConfirmSale,
}) => {
  const { currentUser, clients, funnels, scopedMasterId, isF5Space } = useAdminState();
  // Conta da Gestão: o serviço Plus pode ser escolhido entre os avatares do Marketplace
  const [plusItems, setPlusItems] = useState<MarketplaceItem[]>([]);
  useEffect(() => { if (isF5Space && isOpen) void marketplaceService.items().then(setPlusItems).catch(() => setPlusItems([])); else setPlusItems([]); }, [isF5Space, isOpen]);
  const birthdayContact = (lead?.contacts || []).find(c => c.role === 'debutante' || (c.role as any) === 'aniversariante');
  const birthdayName = birthdayContact?.name?.trim() || (lead as any)?.birthdayPersonName?.trim() || (lead?.primaryContactRole === 'debutante' || lead?.primaryContactRole === 'aniversariante' ? lead?.name?.trim() : (lead?.debutanteName && lead.debutanteName !== 'Indicação Externa' ? lead.debutanteName.trim() : lead?.name?.trim())) || 'Aniversariante';

  const primaryDecisor = (lead?.contacts || []).find(c => c.isPrimaryDecisionMaker) || 
    (lead?.primaryContactRole !== 'debutante' ? {
      name: lead?.name,
      phone: lead?.phone,
      role: lead?.primaryContactRole || 'responsavel',
    } : (lead?.contacts || []).find(c => c.role !== 'debutante' && !c.phoneOf)) || (lead?.contacts || []).find(c => !c.phoneOf);

  // ── DETECÇÃO DE SEGURANÇA EM TODOS OS FUNIS DE PÓS-VENDA ──
  // Verifica se este lead já possui cliente cadastrado no pós-venda para evitar duplicidades
  const existingClient = useMemo(() => {
    if (!lead) return null;
    const cleanLeadPhone = (lead.phone || '').replace(/\D/g, '');
    const cleanDecisorPhone = (primaryDecisor?.phone || '').replace(/\D/g, '');
    const leadNameClean = (lead.name || '').trim().toLowerCase();
    const bdayNameClean = birthdayName.trim().toLowerCase();

    return clients.find(c => {
      // 1. Por ID do lead comercial
      if (c.commercialLeadId && c.commercialLeadId === lead.id) return true;
      // 2. Por código comercial
      if (c.commercialLeadCode && lead.code && c.commercialLeadCode === lead.code) return true;
      // 3. Por telefone do pagador ou aniversariante
      const cPayerPhone = (c.payerPhone || '').replace(/\D/g, '');
      const cBdayPhone = ((c as any).birthdayPersonPhone || '').replace(/\D/g, '');
      if (cleanLeadPhone && (cleanLeadPhone === cPayerPhone || cleanLeadPhone === cBdayPhone)) return true;
      if (cleanDecisorPhone && (cleanDecisorPhone === cPayerPhone || cleanDecisorPhone === cBdayPhone)) return true;
      // 4. Por nome idêntico da aniversariante ou contratante na mesma unidade
      const cNameClean = (c.name || '').trim().toLowerCase();
      const cBdayClean = (c.birthdayPersonName || '').trim().toLowerCase();
      const cPayerClean = (c.payerName || '').trim().toLowerCase();
      if ((c.venueId === lead.venueId || !c.venueId) && (
        (bdayNameClean && (bdayNameClean === cNameClean || bdayNameClean === cBdayClean)) ||
        (leadNameClean && (leadNameClean === cNameClean || leadNameClean === cPayerClean))
      )) {
        return true;
      }
      return false;
    }) || null;
  }, [clients, lead, primaryDecisor, birthdayName]);

  const existingClientFunnel = useMemo(() => {
    if (!existingClient) return null;
    return funnels.find(f => f.id === existingClient.funnelId) || null;
  }, [funnels, existingClient]);

  // Cliente que já tem contrato aprovado de outra venda: o padrão é um NOVO contrato, nunca sobrescrever o existente
  useEffect(() => {
    if (!existingClient) return;
    const hasOwnContract = Boolean((existingClient as any).contractId) && existingClient.commercialLeadId !== lead?.id;
    setUpdateExistingMode(hasOwnContract ? 'new_contract' : 'update');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingClient?.id]);

  const existingClientStage = useMemo(() => {
    if (!existingClient || !existingClientFunnel) return null;
    return existingClientFunnel.stages?.find(s => s.id === existingClient.stage) || null;
  }, [existingClientFunnel, existingClient]);

  const [updateExistingMode, setUpdateExistingMode] = useState<'update' | 'keep_as_is' | 'new_contract'>('update');

  const [dealValueStr, setDealValueStr] = useState(() => {
    if (!lead) return '';
    const val = lead.dealValue || lead.estimatedBudget || 0;
    return val > 0 ? String(val) : '';
  });
  const [downStr, setDownStr] = useState(() => (lead?.downPayment ? String(lead.downPayment).replace('.', ',') : ''));
  const [hasCreditCard, setHasCreditCard] = useState<boolean | undefined>(() => fichaCard(lead));
  // Plano de pagamento estruturado: chega pronto ao financeiro (docs/PLANO_FINANCEIRO.md)
  const [plan, setPlan] = useState<PaymentPlan>(() => parsePlan((lead as any)?.customFieldValues?.paymentPlan) || EMPTY_PLAN);
  const [planValidation, setPlanValidation] = useState<PlanValidation | null>(null);
  const [terminals, setTerminals] = useState<CardTerminalOption[]>([]);
  useEffect(() => {
    const mid = (lead as any)?.masterId;
    if (!mid) return;
    financeService.getCardTerminals(mid).then(setTerminals);
  }, [lead]);
  const form = useContractForm();
  const noContract = useAdminState().postSaleMode === 'client_only';
  // o que o contrato puxa da ficha aparece preenchido para conferir; só o que for mexido aqui vale por cima
  const [extraEdit, setExtraEdit] = useState<{ leadId: string; values: ContractExtraValues } | null>(null);
  const extraValues = extraEdit && extraEdit.leadId === lead?.id ? extraEdit.values : prefillExtra(form, { lead: lead as any });
  const [guestCount, setGuestCount] = useState<number>(() => fichaGuests(lead));
  const [eventYear, setEventYear] = useState<string>(() => fichaYear(lead));
  const [productItemId, setProductItemId] = useState<string | null>(lead?.productItemId || null);
  const [productQty, setProductQty] = useState(lead?.productQty || 1);
  const [packageSold, setPackageSold] = useState(() => {
    if (!lead) return '';
    return lead.packageSold || lead.interestService || '';
  });
  const [contractTitle, setContractTitle] = useState('');
  const [closerNotes, setCloserNotes] = useState('');
  const [promises, setPromises] = useState('');
  const [condFinance, setCondFinance] = useState('');
  const [condDecor, setCondDecor] = useState('');
  const [condOther, setCondOther] = useState('');
  const [contractSignedFileUrl, setContractSignedFileUrl] = useState<string>('');
  const [contractSignedFileName, setContractSignedFileName] = useState<string>('');
  const [paymentFileUrl, setPaymentFileUrl] = useState<string>('');
  const [paymentFileName, setPaymentFileName] = useState<string>('');
  const [error, setError] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventType, setEventType] = useState('');
  // Propostas em aberto do lead: se houver, é obrigatório dizer qual foi aceita
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [proposalsLoading, setProposalsLoading] = useState(false);
  const [proposalId, setProposalId] = useState('');
  const [uploading, setUploading] = useState(false);

  // Dados do Contratante e da Homenageada para Passagem de Bastão completa
  const [payerName, setPayerName] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  const [payerEmail, setPayerEmail] = useState('');
  const [payerCpf, setPayerCpf] = useState('');
  const [payerAddress, setPayerAddress] = useState('');
  const [payerNeighborhood, setPayerNeighborhood] = useState('');
  const [birthdayPersonName, setBirthdayPersonName] = useState('');
  const [birthdayPersonPhone, setBirthdayPersonPhone] = useState('');
  const [birthdayPersonBirthdate, setBirthdayPersonBirthdate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [showTransferDetails, setShowTransferDetails] = useState(true);

  // Sync state strictly from lead data when modal opens or lead changes
  React.useEffect(() => {
    if (lead && isOpen) {
      const val = lead.dealValue || lead.estimatedBudget || 0;
      setDealValueStr(val > 0 ? String(val) : '');
      setPlan(parsePlan((lead as any)?.customFieldValues?.paymentPlan) || EMPTY_PLAN);
      setDownStr(lead.downPayment ? String(lead.downPayment).replace('.', ',') : '');
      setPackageSold(lead.packageSold || lead.interestService || '');
      setProductItemId(lead.productItemId || null);
      setProductQty(lead.productQty || 1);
      setHasCreditCard(fichaCard(lead));
      setGuestCount(fichaGuests(lead));
      setEventYear(fichaYear(lead));
      setCloserNotes('');
      setContractSignedFileUrl('');
      setContractSignedFileName('');
      setPaymentFileUrl('');
      setPaymentFileName('');
      setError('');
      setUpdateExistingMode('update');
      setEventDate(fichaDate(lead));
      setEventType(lead.eventType || '');
      setProposalId('');

      const bContact = (lead.contacts || []).find(c => c.role === 'debutante' || (c.role as any) === 'aniversariante');
      const bName = bContact?.name?.trim() || (lead as any)?.birthdayPersonName?.trim() || (lead.primaryContactRole === 'debutante' || lead.primaryContactRole === 'aniversariante' ? lead.name?.trim() : (lead.debutanteName && lead.debutanteName !== 'Indicação Externa' ? lead.debutanteName.trim() : lead.name?.trim())) || '';
      const bPhone = bContact?.phone?.trim() || (lead as any)?.birthdayPersonPhone?.trim() || (lead.primaryContactRole === 'debutante' ? lead.phone?.trim() : '') || '';
      const bDate = bContact?.birthday || (lead as any)?.debutanteBirthDate || (lead as any)?.birthday || '';
      setBirthdayPersonName(bName);
      setBirthdayPersonPhone(bPhone);
      setBirthdayPersonBirthdate(bDate);

      const pDecisor = (lead.contacts || []).find(c => c.isPrimaryDecisionMaker) || 
        (lead.primaryContactRole !== 'debutante' ? {
          name: lead.name,
          phone: lead.phone,
          role: lead.primaryContactRole || 'responsavel',
          email: lead.email,
          cpf: lead.cpf,
          address: lead.address,
          neighborhood: lead.neighborhood,
        } : (lead.contacts || []).find(c => c.role !== 'debutante' && !c.phoneOf)) || (lead.contacts || []).find(c => !c.phoneOf);

      const pName = pDecisor?.name?.trim() || (lead as any).decisionMakerName?.trim() || (lead as any).payerName?.trim() || (lead.primaryContactRole !== 'debutante' ? lead.name?.trim() : '') || '';
      const payer = pName || 'Contratante';
      const eventType = formatEventType(lead.eventType, '15 Anos');
      const defaultContractTitle = bName && bName.toLowerCase() !== payer.toLowerCase()
        ? `${payer} – ${bName} ${eventType}`
        : `${payer} – ${eventType}`;
      setContractTitle((lead as any).contractTitle || (lead as any).eventTitle || eventFieldOn(form, 'eventType') ? bySegment(defaultContractTitle, payer) : payer);

      setPayerName(pName);
      setPayerPhone(pDecisor?.phone?.trim() || (lead.primaryContactRole !== 'debutante' ? lead.phone?.trim() : '') || '');
      setPayerEmail(pDecisor?.email?.trim() || lead.email?.trim() || (lead as any).payerEmail?.trim() || '');
      setPayerCpf(pDecisor?.cpf?.trim() || lead.cpf?.trim() || (lead as any).payerCpf?.trim() || '');
      setPayerAddress(pDecisor?.address?.trim() || lead.address?.trim() || (lead as any).address?.trim() || '');
      setPayerNeighborhood((pDecisor as any)?.neighborhood?.trim() || lead.neighborhood?.trim() || (lead as any).neighborhood?.trim() || '');

      setPaymentTerms(lead.paymentMethod || (lead as any).paymentTerms || '');
    }
  }, [lead?.id, isOpen]);

  useEffect(() => {
    setProposals([]);
    const masterId = lead?.masterId || scopedMasterId;
    if (!isOpen || !lead?.id || !masterId) return;
    let alive = true;
    setProposalsLoading(true);
    proposalService.list({ masterId, leadId: lead.id, status: 'active' })
      .then(list => { if (alive) setProposals(list); })
      .finally(() => { if (alive) setProposalsLoading(false); });
    return () => { alive = false; };
  }, [lead?.id, isOpen, scopedMasterId]);

  // Com uma única proposta em aberto, ela já vem escolhida e completa os campos
  useEffect(() => {
    if (proposals.length === 1 && !proposalId) applyProposal(proposals[0].id);
  }, [proposals]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen || !lead) return null;

  function applyProposal(id: string) {
    setProposalId(id);
    setError('');
    const p = proposals.find(x => x.id === id);
    if (!p) return;
    if (p.totalAmount > 0) setDealValueStr(String(p.totalAmount).replace('.', ','));
    if (p.packageName) setPackageSold(p.packageName);
    if (p.productItemId) setProductItemId(p.productItemId);
    if (p.guestCount) setGuestCount(p.guestCount);
    if (p.eventDate) { setEventDate(p.eventDate.slice(0, 10)); setEventYear(p.eventDate.slice(0, 4)); }
    if (p.eventType) setEventType(p.eventType);
    if (p.paymentSummary) setPaymentTerms(p.paymentSummary);
    if (p.paymentPlan?.items.length) setPlan(p.paymentPlan);
    setCloserNotes(proposalNotes(p));
  }

  const uploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>, setName: (v: string) => void, setUrl: (v: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setName(file.name);
    setUrl('');
    try {
      setUrl(await cloudflareR2Service.uploadFile(file, 'contratos'));
    } catch (err) {
      console.error('Erro ao enviar anexo do fechamento:', err);
      setName('');
      setError('Não foi possível enviar o arquivo. Tente novamente.');
    } finally {
      setUploading(false);
    }
  };
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => uploadAttachment(e, setContractSignedFileName, setContractSignedFileUrl);
  const handlePaymentFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => uploadAttachment(e, setPaymentFileName, setPaymentFileUrl);

  const fail = (message: string) => {
    setError(message);
    toast.error(message, { id: 'ganho' });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (proposalsLoading || uploading) {
      fail(uploading ? 'Aguarde o envio do arquivo terminar.' : 'Aguarde: carregando as propostas deste lead.');
      return;
    }
    if (proposals.length > 0 && !proposalId) {
      fail('Selecione qual proposta foi aceita.');
      return;
    }
    const valueNum = parseFloat(dealValueStr.replace(/\./g, '').replace(',', '.'));
    if (isNaN(valueNum) || valueNum <= 0) {
      fail('Por favor, informe o valor real do contrato fechado em R$ (maior que zero).');
      return;
    }

    // Obrigatórios para o Ganho: contratante (nome e telefone), data, tipo e valor. O resto fica para a etapa contratual.
    if (!payerName.trim() || payerPhone.replace(/\D/g, '').length < 10) {
      setShowTransferDetails(true);
      fail('Informe o nome e o telefone (com DDD) do contratante.');
      return;
    }
    if (eventFieldRequired(form, 'eventDate') && !eventDate) {
      fail(`Informe: ${form.eventBlock.fields.eventDate.label}.`);
      return;
    }
    if (eventFieldRequired(form, 'eventType') && !eventType) {
      fail(`Escolha: ${form.eventBlock.fields.eventType.label}.`);
      return;
    }

    // Cada pessoa precisa de um numero proprio: contratante e debutante nao podem repetir o telefone
    if (samePhone(payerPhone, birthdayPersonPhone)) {
      fail(`O telefone do contratante e o de ${form.eventBlock.fields.honoree.label.toLowerCase()} são iguais. Cada pessoa precisa de um número próprio.`);
      return;
    }

    // Plano é opcional e não trava o ganho: se estiver incompleto, o financeiro ajusta antes de aprovar
    const hasPlan = plan.items.length > 0;
    const typedDown = parseFloat(downStr.replace(/\./g, '').replace(',', '.')) || 0;
    if (!hasPlan && typedDown > valueNum) {
      fail('O valor de entrada não pode ser maior que o valor do contrato.');
      return;
    }
    const downNum = hasPlan ? plan.items.filter(it => it.type === 'entrada' || it.type === 'sinal').reduce((a, it) => a + Number((it as any).amount || 0), 0) : typedDown;
    const plannedInstallments = (plan.items.find(it => it.type === 'parcelas') as any)?.count || (plan.items.find(it => it.type === 'cartao') as any)?.installments || 1;
    const computedTerms = paymentTerms.trim() || (!hasPlan ? (downNum > 0 ? `Entrada de R$ ${downNum.toLocaleString('pt-BR')}; restante a definir no contrato` : 'A definir no fechamento do contrato') : `${downNum > 0 ? `Sinal de R$ ${downNum.toLocaleString('pt-BR')} + ` : ''}${plannedInstallments}x parcelado`);

    onConfirmSale(lead.id, valueNum, packageSold.trim(), closerNotes.trim(), {
      contractTitle: contractTitle.trim() || undefined,
      productItemId,
      productQty: productItemId ? productQty : null,
      downPayment: downNum > 0 ? downNum : undefined,
      installmentsCount: hasPlan ? Number(plannedInstallments) || 1 : undefined,
      paymentPlan: hasPlan ? { ...plan, source: 'venda' } : undefined,
      hasCreditCard,
      contractSignedFileUrl: contractSignedFileUrl || undefined,
      contractSignedFileName: contractSignedFileName || undefined,
      paymentFileUrl: paymentFileUrl || undefined,
      paymentFileName: paymentFileName || undefined,
      guestCount: Number(guestCount) || undefined,
      eventYear: eventDate.slice(0, 4) || eventYear || undefined,
      eventDate: eventDate || undefined,
      eventType: eventType || undefined,
      proposalId: proposalId || undefined,
      extraFields: !noContract && form.fields.length ? extraValues : undefined,
      proposalCode: proposals.find(p => p.id === proposalId)?.proposalCode,
      updateExistingClient: Boolean(existingClient ? updateExistingMode === 'update' : true),
      existingClientId: updateExistingMode === 'new_contract' ? undefined : existingClient?.id,
      createNewClient: Boolean(existingClient && updateExistingMode === 'new_contract'),
      targetStageId: targetStageId || undefined,
      birthdayPersonName: birthdayPersonName.trim() || undefined,
      birthdayPersonPhone: birthdayPersonPhone.trim() || undefined,
      birthdayPersonBirthdate: birthdayPersonBirthdate.trim() || undefined,
      payerName: payerName.trim() || undefined,
      payerPhone: payerPhone.trim() || undefined,
      payerEmail: payerEmail.trim() || undefined,
      payerCpf: payerCpf.trim() || undefined,
      payerAddress: payerAddress.trim() || undefined,
      payerNeighborhood: payerNeighborhood.trim() || undefined,
      paymentTerms: computedTerms,
      promises: promises.trim() || undefined,
      specialConditions: {
        financeiro: condFinance.trim() || undefined,
        decoracao: condDecor.trim() || undefined,
        outros: condOther.trim() || undefined,
      },
    });
    onClose();
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--adm-bg-input)',
    border: '1px solid var(--adm-border)',
    borderRadius: '10px',
    padding: '9px 12px',
    color: 'var(--adm-text-title)',
    fontSize: '0.82rem',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: "'Inter', sans-serif",
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.70rem',
    color: 'var(--adm-text-title)',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    marginBottom: '5px',
    fontFamily: "'Inter', sans-serif",
  };

  const valueNum = parseFloat(dealValueStr.replace(/\./g, '').replace(',', '.')) || 0;

  return (
    <div className="f5-sale f5-no-sheet" style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.85)',
      backdropFilter: 'blur(8px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      padding: '16px',
      animation: 'fadeIn 0.2s ease-out',
      fontFamily: "'Inter', sans-serif",
    }}>
      <div className="f5-sale-panel f5-modal-fullscreen" style={{
        background: 'var(--adm-bg-card)',
        border: '1.5px solid var(--adm-accent)',
        borderRadius: '20px',
        maxWidth: '580px',
        width: '100%',
        boxShadow: '0 24px 64px rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
        overflow: 'hidden',
        maxHeight: '94vh',
        display: 'flex',
        flexDirection: 'column',
      }}>
        {/* Header */}
        <div className="f5-sale-head" style={{
          padding: '16px 20px',
          borderBottom: '1px solid var(--adm-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '12px',
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.18)',
              border: '1px solid var(--adm-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--adm-accent)',
            }}>
              <DollarSign size={18} />
            </div>
            <div>
              <h2 style={{
                fontSize: '1.08rem',
                fontWeight: 800,
                color: 'var(--adm-text-title)',
                margin: 0,
                letterSpacing: '-0.3px',
              }}>
                Fechamento de Venda & Passagem de Bastão
              </h2>
              <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: '2px 0 0 0' }}>
                {bySegment('Aniversariante', 'Cliente')}: <strong style={{ color: 'var(--adm-text-title)' }}>{birthdayName}</strong> • Decisor: <strong style={{ color: 'var(--adm-accent)' }}>{primaryDecisor?.name || 'Decisor'}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'var(--adm-bg-elevated)',
              border: '1px solid var(--adm-border)',
              borderRadius: '50%',
              width: '30px',
              height: '30px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--adm-text-muted)',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Form Body */}
        <form className="f5-sale-form" onSubmit={handleSubmit} style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto' }}>
          {/* ── BANNER DE DETECÇÃO DE CLIENTE EXISTENTE (SEGURANÇA ANTI-DUPLICIDADE) ── */}
          {existingClient && (
            <div style={{
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)',
              border: '1.5px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <UserCheck size={16} color="var(--adm-accent)" />
                <span style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  Cliente Já Cadastrado no Pós-Venda
                </span>
                <span style={{ fontSize: '0.64rem', padding: '2px 6px', borderRadius: '4px', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontWeight: 700, marginLeft: 'auto' }}>
                  {existingClient.code}
                </span>
              </div>

              <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-body)', lineHeight: 1.4 }}>
                Este lead já possui vínculo com o cliente <strong>"{existingClient.name}"</strong> no funil <strong>"{existingClientFunnel?.name || 'Pós-Venda'}"</strong> na etapa <strong>"{existingClientStage?.name || (existingClient.stage as string)}"</strong>.
              </div>

              <div className="f5-sale-radios" style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <label style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: updateExistingMode === 'update' ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
                  border: updateExistingMode === 'update' ? '1.5px solid var(--adm-accent)' : '1px solid var(--adm-border)',
                  cursor: 'pointer',
                  fontSize: '0.72rem',
                  fontWeight: updateExistingMode === 'update' ? 800 : 500,
                  color: updateExistingMode === 'update' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                }}>
                  <input
                    type="radio"
                    name="updateExistingMode"
                    checked={updateExistingMode === 'update'}
                    onChange={() => setUpdateExistingMode('update')}
                    style={{ accentColor: 'var(--adm-accent)' }}
                  />
                  <span>Atualizar dados do cliente existente</span>
                </label>

                <label style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: updateExistingMode === 'keep_as_is' ? 'var(--adm-bg-hover)' : 'var(--adm-bg-input)',
                  border: updateExistingMode === 'keep_as_is' ? '1.5px solid var(--adm-border)' : '1px solid var(--adm-border)',
                  cursor: 'pointer',
                  fontSize: '0.72rem',
                  fontWeight: updateExistingMode === 'keep_as_is' ? 800 : 500,
                  color: updateExistingMode === 'keep_as_is' ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                }}>
                  <input
                    type="radio"
                    name="updateExistingMode"
                    checked={updateExistingMode === 'keep_as_is'}
                    onChange={() => setUpdateExistingMode('keep_as_is')}
                    style={{ accentColor: 'var(--adm-accent)' }}
                  />
                  <span>Não atualizar pós-venda (manter como está)</span>
                </label>

                <label style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: updateExistingMode === 'new_contract' ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
                  border: updateExistingMode === 'new_contract' ? '1.5px solid var(--adm-accent)' : '1px solid var(--adm-border)',
                  cursor: 'pointer',
                  fontSize: '0.72rem',
                  fontWeight: updateExistingMode === 'new_contract' ? 800 : 500,
                  color: updateExistingMode === 'new_contract' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                }}>
                  <input
                    type="radio"
                    name="updateExistingMode"
                    checked={updateExistingMode === 'new_contract'}
                    onChange={() => setUpdateExistingMode('new_contract')}
                    style={{ accentColor: 'var(--adm-accent)' }}
                  />
                  <span>Novo contrato (não mexe no existente)</span>
                </label>
              </div>
            </div>
          )}

          {proposals.length > 0 && (
            <div>
              <label style={labelStyle}>Proposta aceita *</label>
              <Select value={proposalId} onChange={(e) => applyProposal(e.target.value)}>
                <option value="">Selecione a proposta que o cliente aceitou</option>
                {proposals.map(p => (
                  <option key={p.id} value={p.id}>{`${p.proposalCode} • ${p.title} • ${p.totalAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`}</option>
                ))}
              </Select>
              <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginTop: 4 }}>
                Valor, pacote, convidados, data e observações são preenchidos pela proposta e podem ser editados.
              </div>
            </div>
          )}

          <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
            Campos com * são obrigatórios. Os demais podem ficar para o fechamento do contrato.
          </div>

          {form.eventBlock.on && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
            {eventFieldOn(form, 'eventDate') && <div>
              <label style={labelStyle}>{form.eventBlock.fields.eventDate.label}{eventFieldRequired(form, 'eventDate') ? ' *' : ''}</label>
              <DateField value={eventDate} onChange={(e) => { setEventDate(e.target.value); if (e.target.value) setEventYear(e.target.value.slice(0, 4)); setError(''); }} style={inputStyle} />
            </div>}
            {eventFieldOn(form, 'eventType') && <div>
              <label style={labelStyle}>{form.eventBlock.fields.eventType.label}{eventFieldRequired(form, 'eventType') ? ' *' : ''}</label>
              <Select value={eventType} onChange={(e) => { setEventType(e.target.value); setError(''); }}>
                <option value="">Selecione</option>
                {[...form.eventTypes.map(t => t.value), ...(eventType && !eventTypeOf(form, eventType) ? [eventType] : [])].map(v => (
                  <option key={v} value={v}>{eventTypeOf(form, v)?.label || formatEventType(v)}</option>
                ))}
              </Select>
            </div>}
          </div>
          )}

          {!noContract && form.fields.length > 0 && (
            <div>
              <ContractExtraFields form={form} values={extraValues} inputStyle={inputStyle} onChange={values => setExtraEdit({ leadId: lead.id, values })} />
              <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginTop: 6 }}>Dados do contrato. O que já está na ficha vem preenchido: confira. O que faltar é cobrado ao finalizar o contrato.</div>
            </div>
          )}

          {/* Título Oficial do Contrato */}
          <div>
            <label style={labelStyle}>
              {noContract ? 'Nome da venda *' : 'Título Oficial do Contrato *'}
            </label>
            <input
              type="text"
              required
              value={contractTitle}
              onChange={(e) => {
                setContractTitle(e.target.value);
                setError('');
              }}
              placeholder={bySegment('Ex: 15 Anos Manuella Albuquerque', 'Ex: Nome do cliente ou da empresa')}
              style={{
                ...inputStyle,
                fontWeight: 600,
              }}
            />
          </div>

          {/* Grid: Valor do Contrato & Entrada */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px' }}>
            <div>
              <label style={labelStyle}>
                {noContract ? 'Valor da venda (R$) *' : 'Valor Total do Contrato (R$) *'}
              </label>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: '12px', top: '9px', color: 'var(--adm-accent)', fontWeight: 800, fontSize: '0.85rem' }}>
                  R$
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={dealValueStr}
                  onChange={(e) => {
                    setDealValueStr(e.target.value);
                    setError('');
                  }}
                  placeholder="Ex: 58000"
                  style={{
                    ...inputStyle,
                    paddingLeft: '38px',
                    fontSize: '0.98rem',
                    fontWeight: 800,
                    color: 'var(--adm-accent)',
                  }}
                />
              </div>
            </div>

          </div>

          {plan.items.length === 0 && (
            <div>
              <label style={labelStyle}>Valor de Entrada (R$) (opcional)</label>
              <input type="text" inputMode="decimal" value={downStr} onChange={(e) => { setDownStr(e.target.value); setError(''); }} placeholder="Ex: 5000" style={inputStyle} />
            </div>
          )}

          {/* Plano de pagamento: o financeiro aprova com base nisso */}
          <div>
            <label style={labelStyle}>Plano de pagamento (opcional)</label>
            <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginBottom: 6 }}>
              Sinal, entrada e parcelas podem ficar para depois: o Closer completa no fechamento do contrato e o financeiro monta o plano final. O saldo é calculado sozinho e {bySegment('vence 30 dias antes da festa.', 'segue o plano combinado.')}
            </div>
            <PaymentPlanEditor
              value={plan}
              onChange={(p) => { setPlan(p); setError(''); }}
              total={valueNum}
              terminals={terminals}
              hasEventDate={Boolean(eventDate)}
              eventDate={eventDate || null}
              onValidation={setPlanValidation}
            />
            {plan.items.length > 0 && planValidation && !planValidation.ok && (
              <div style={{ fontSize: '0.7rem', color: '#B45309', marginTop: 6 }}>Plano incompleto: dá para concluir assim e ajustar no contrato.</div>
            )}
          </div>

          <div>
            <label style={labelStyle}>Cliente possui cartão de crédito?</label>
            <div style={{ display: 'flex', gap: '6px', height: '38px', maxWidth: 320 }}>
              {([true, false] as const).map(v => (
                <button key={String(v)} type="button" onClick={() => setHasCreditCard(v)}
                  style={{ flex: 1, borderRadius: '8px', border: `1.5px solid ${hasCreditCard === v ? (v ? '#10B981' : '#64748B') : 'var(--adm-border)'}`, background: hasCreditCard === v ? (v ? 'rgba(16, 185, 129, 0.15)' : 'rgba(100, 116, 139, 0.15)') : 'var(--adm-bg-input)', color: hasCreditCard === v ? (v ? '#10B981' : 'var(--adm-text-title)') : 'var(--adm-text-muted)', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer' }}>
                  {v ? 'Sim' : 'Não'}
                </button>
              ))}
            </div>
          </div>

          {/* Grid: Convidados & Ano do Evento */}
          {form.eventBlock.on && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            {eventFieldOn(form, 'guestCount') && <div>
              <label style={labelStyle}>{form.eventBlock.fields.guestCount.label === 'Convidados' ? 'Nº de Convidados' : form.eventBlock.fields.guestCount.label}</label>
              <input
                type="number"
                value={guestCount || ''}
                onChange={(e) => setGuestCount(Number(e.target.value))}
                placeholder="Ex: 150"
                style={inputStyle}
              />
            </div>}
            <div>
              <label style={labelStyle}>Ano Previsto</label>
              <input
                type="text"
                value={eventYear}
                onChange={(e) => setEventYear(e.target.value)}
                placeholder="Ex: 2026 / 2027"
                style={inputStyle}
              />
            </div>
          </div>
          )}

          {/* Pacote / Descrição */}
          <div style={{ display: form.packageField.on ? undefined : 'none' }}>
            <label style={labelStyle}>
              {form.packageField.label === 'Pacote' ? 'Pacote / Serviços Contratados' : form.packageField.label}
            </label>
            <div style={{ position: 'relative' }}>
              <Package size={14} color="var(--adm-accent)" style={{ position: 'absolute', left: '12px', top: '11px' }} />
              <CatalogField
                live area="comercial" venueId={lead.venueId} funnelId={lead.funnelId} value={packageSold} itemId={productItemId} qty={productQty}
                placeholder={bySegment('Ex: Pacote Ouro Real 200 Convidados', 'Ex: Plano de gestão de tráfego')}
                style={{ ...inputStyle, paddingLeft: '34px' }}
                onText={text => { setPackageSold(text); setProductItemId(null); setError(''); }}
                onPick={(item, qty) => { setPackageSold(item.name); setProductItemId(item.id); setProductQty(qty); const v = catalogValue(item, qty); setDealValueStr(v ? String(v).replace('.', ',') : ''); setError(''); }}
              />
            </div>
            {isF5Space && plusItems.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, alignItems: 'center' }}>
                <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>Serviço Plus (Marketplace):</span>
                {plusItems.map(it => {
                  const on = packageSold.toLowerCase().includes(it.name.toLowerCase());
                  return (
                    <button key={it.id} type="button"
                      onClick={() => { setError(''); setPackageSold(prev => on ? prev.replace(new RegExp(`\\s*\\+?\\s*${it.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '').replace(/^\s*\+\s*/, '').trim() : (prev.trim() ? `${prev.trim()} + ${it.name}` : it.name)); }}
                      style={{ padding: '4px 10px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'transparent', color: on ? 'var(--adm-accent)' : 'var(--adm-text-title)' }}>
                      {it.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dados do Contratante Pagante & Homenageada (Transferência ao Pós-Venda) */}
          <div style={{
            background: 'var(--adm-bg-elevated)',
            border: '1px solid var(--adm-border)',
            borderRadius: '12px',
            overflow: 'hidden',
          }}>
            <button
              type="button"
              onClick={() => setShowTransferDetails(!showTransferDetails)}
              style={{
                width: '100%',
                padding: '10px 14px',
                background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.05)',
                border: 'none',
                borderBottom: showTransferDetails ? '1px solid var(--adm-border)' : 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <User size={14} color="var(--adm-accent)" />
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {eventFieldOn(form, 'honoree') ? `Dados do Contratante & ${form.eventBlock.fields.honoree.label} (Pós-Venda)` : 'Dados do Contratante (Pós-Venda)'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.68rem', color: 'var(--adm-accent)', fontWeight: 600 }}>
                  {showTransferDetails ? 'Ocultar campos' : 'Ver / Editar campos'}
                </span>
                {showTransferDetails ? <ChevronUp size={14} color="var(--adm-accent)" /> : <ChevronDown size={14} color="var(--adm-accent)" />}
              </div>
            </button>

            {showTransferDetails && (
              <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Contratante Pagante */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={labelStyle}>Nome do Contratante (Pagante) *</label>
                    <input
                      type="text"
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="Nome completo do responsável"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>WhatsApp / Telefone Pagante *</label>
                    <input
                      type="text"
                      value={payerPhone}
                      onChange={(e) => setPayerPhone(e.target.value)}
                      placeholder="(21) 99999-9999"
                      style={inputStyle}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={labelStyle}>E-mail do Pagante</label>
                    <input
                      type="email"
                      value={payerEmail}
                      onChange={(e) => setPayerEmail(e.target.value)}
                      placeholder="email@exemplo.com"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>CPF do Pagante</label>
                    <input
                      type="text"
                      value={payerCpf}
                      onChange={(e) => setPayerCpf(e.target.value)}
                      placeholder="000.000.000-00"
                      style={inputStyle}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={labelStyle}>Endereço Completo</label>
                    <input
                      type="text"
                      value={payerAddress}
                      onChange={(e) => setPayerAddress(e.target.value)}
                      placeholder="Rua, número, complemento"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Bairro</label>
                    <input
                      type="text"
                      value={payerNeighborhood}
                      onChange={(e) => setPayerNeighborhood(e.target.value)}
                      placeholder="Bairro"
                      style={inputStyle}
                    />
                  </div>
                </div>

                {/* Homenageada / Debutante */}
                {eventFieldOn(form, 'honoree') && (
                <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: '10px', display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={labelStyle}>{form.eventBlock.label === 'Festa' ? 'Aniversariante / Debutante' : form.eventBlock.fields.honoree.label}</label>
                    <input
                      type="text"
                      value={birthdayPersonName}
                      onChange={(e) => setBirthdayPersonName(e.target.value)}
                      placeholder={form.eventBlock.label === 'Festa' ? 'Nome da debutante' : form.eventBlock.fields.honoree.label}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>{form.eventBlock.label === 'Festa' ? 'Tel. Debutante' : 'Telefone'}</label>
                    <input
                      type="text"
                      value={birthdayPersonPhone}
                      onChange={(e) => setBirthdayPersonPhone(e.target.value)}
                      placeholder="(21) 99999-9999"
                      style={{ ...inputStyle, ...(samePhone(payerPhone, birthdayPersonPhone) ? { borderColor: '#EF4444' } : {}) }}
                    />
                    {samePhone(payerPhone, birthdayPersonPhone) && (
                      <div style={{ fontSize: '0.70rem', fontWeight: 600, color: '#EF4444', marginTop: '4px' }}>
                        Este número é igual ao do contratante. Cada pessoa precisa de um número próprio.
                      </div>
                    )}
                  </div>
                  <div>
                    <label style={labelStyle}>{form.eventBlock.label === 'Festa' ? 'Data de Nasc. Debutante' : 'Data de nascimento'}</label>
                    <DateField
                      value={birthdayPersonBirthdate}
                      onChange={(e) => setBirthdayPersonBirthdate(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>
                )}

                {/* Condições de Pagamento */}
                <div>
                  <label style={labelStyle}>Forma & Condições de Pagamento Acordadas</label>
                  <input
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="Ex: Sinal R$ 5.000 no Pix + 10x sem juros no boleto"
                    style={inputStyle}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Upload do Contrato Assinado */}
          {!noContract && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
              <label style={{ ...labelStyle, margin: 0 }}>Anexar Contrato Assinado (PDF/Foto)</label>
              <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>Cai direto na aba Documentos do Cliente</span>
            </div>
            <div style={{
              border: '1.5px dashed var(--adm-border)',
              borderRadius: '10px',
              padding: '10px 14px',
              background: 'var(--adm-bg-input)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}>
              <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={16} color="var(--adm-accent)" />
                <span style={{ fontSize: '0.74rem', color: contractSignedFileName ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', fontWeight: contractSignedFileName ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {contractSignedFileName || 'Nenhum contrato anexado ainda (opcional)'}
                </span>
              </div>
              <label style={{
                padding: '5px 10px',
                borderRadius: '6px',
                background: 'var(--adm-accent)',
                color: 'var(--brand-on, #fff)',
                fontSize: '0.70rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                flexShrink: 0,
              }}>
                <span>{contractSignedFileName ? 'Substituir' : 'Escolher Arquivo'}</span>
                <input type="file" accept=".pdf,.doc,.docx,image/*" style={{ display: 'none' }} onChange={handleFileUpload} />
              </label>
            </div>
          </div>
          )}

          {/* Upload do Comprovante de Pagamento / Sinal */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
              <label style={{ ...labelStyle, margin: 0 }}>Anexar Comprovante de Sinal / Entrada (PDF/Foto)</label>
              <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>Comprovante Pix, recibo ou transferência</span>
            </div>
            <div style={{
              border: '1.5px dashed var(--adm-border)',
              borderRadius: '10px',
              padding: '10px 14px',
              background: 'var(--adm-bg-input)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}>
              <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <DollarSign size={16} color="#10B981" />
                <span style={{ fontSize: '0.74rem', color: paymentFileName ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', fontWeight: paymentFileName ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {paymentFileName || 'Nenhum comprovante anexado ainda (opcional)'}
                </span>
              </div>
              <label style={{
                padding: '5px 10px',
                borderRadius: '6px',
                background: '#10B981',
                color: '#fff',
                fontSize: '0.70rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                flexShrink: 0,
              }}>
                <span>{paymentFileName ? 'Substituir' : 'Escolher Arquivo'}</span>
                <input type="file" accept=".pdf,.doc,.docx,image/*" style={{ display: 'none' }} onChange={handlePaymentFileUpload} />
              </label>
            </div>
          </div>

          {/* Relatório do Closer (Passagem de Bastão) */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
              <label style={{ ...labelStyle, margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileText size={13} color="var(--adm-accent)" />
                <span>
                  {existingClient ? 'Relatório do Closer & Motivo da Retomada (Passagem de Bastão)' : 'Relatório do Closer / Passagem de Bastão (opcional)'}
                </span>
              </label>
              <span style={{ fontSize: '0.68rem', color: 'var(--adm-accent)', fontWeight: 700 }}>
                Especialista: {lead.closerName || currentUser?.name}
              </span>
            </div>
            <textarea
              rows={2}
              value={closerNotes}
              onChange={(e) => {
                setCloserNotes(e.target.value);
                setError('');
              }}
              placeholder={existingClient ? "Explique por que este lead voltou para negociação, quais condições foram renegociadas e instruções para a equipe de Pós-Venda..." : "Descreva o fechamento, particularidades da família, promessas, cortesias acordadas, com quem tratar novos upsells..."}
              style={{
                ...inputStyle,
                resize: 'vertical',
                minHeight: '65px',
                lineHeight: 1.4,
              }}
            />
          </div>

          {/* Combinados e condicoes especiais: visiveis para todo o time na ficha do contrato */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div>
              <label style={labelStyle}>Combinados e promessas feitas ao cliente</label>
              <textarea
                rows={2}
                value={promises}
                onChange={(e) => setPromises(e.target.value)}
                placeholder="O que foi prometido, cortesias, particularidades da família..."
                style={{ ...inputStyle, resize: 'vertical', minHeight: '55px', lineHeight: 1.4 }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' }}>
              <div>
                <label style={labelStyle}>Condição especial: Financeiro</label>
                <textarea
                  rows={2}
                  value={condFinance}
                  onChange={(e) => setCondFinance(e.target.value)}
                  placeholder="Desconto, prazo, forma de pagamento diferenciada..."
                  style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.4 }}
                />
              </div>
              {form.eventBlock.label === 'Festa' && (
              <div>
                <label style={labelStyle}>Condição especial: Decoração</label>
                <textarea
                  rows={2}
                  value={condDecor}
                  onChange={(e) => setCondDecor(e.target.value)}
                  placeholder="Tema, itens incluídos, restrições..."
                  style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.4 }}
                />
              </div>
              )}
              <div>
                <label style={labelStyle}>Outras condições especiais</label>
                <textarea
                  rows={2}
                  value={condOther}
                  onChange={(e) => setCondOther(e.target.value)}
                  placeholder="Cerimonial, buffet, coreografia, outros..."
                  style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.4 }}
                />
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          {error && (
            <div style={{
              background: 'var(--adm-red-bg)',
              border: '1px solid var(--adm-red)',
              color: 'var(--adm-red)',
              borderRadius: '10px',
              padding: '8px 12px',
              fontSize: '0.78rem',
              fontWeight: 700,
            }}>
              {error}
            </div>
          )}

          <div className="f5-sale-foot" style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={onClose}
              className="adm-btn-secondary"
              style={{
                flex: 1,
                padding: '9px',
                borderRadius: '10px',
                fontWeight: 700,
                fontSize: '0.82rem',
              }}
            >
              Cancelar
            </button>

            <button
              type="submit" disabled={uploading || proposalsLoading}
              className="adm-btn-primary"
              style={{
                flex: 2,
                padding: '9px',
                borderRadius: '10px',
                fontWeight: 800,
                fontSize: '0.84rem',
                background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
              }}
            >
              {uploading ? 'Enviando arquivo...' : 'Concretizar Venda e Criar Cliente'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
