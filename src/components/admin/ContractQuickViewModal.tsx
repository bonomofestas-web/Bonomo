import React, { useState } from 'react';
import { eventFieldOn, eventTypeOf, formatExtraValue, getContractForm } from '../../utils/contractForm';
import { X, Clock, FileText, Calendar, Building2, Users, ShieldCheck, ExternalLink, ChevronDown, ChevronRight } from 'lucide-react';
import type { Contract } from '../../types/admin';
import { getContractDocuments } from '../../utils/contractDocuments';
import { EVENT_KIND_LABEL, normalizeEventKind } from '../../utils/contractTitle';
import { useAdminState } from '../../context/AdminStateContext';
import { canViewContractDocument, canViewSensitiveClientData } from '../../utils/accessPermissions';
import { paymentTextLines } from '../../utils/paymentPlan';
import { PaymentTextList } from './contracts/PaymentTextList';
import { SafeAvatar } from './SafeAvatar';
import { DateField, Linkify, LongTextField } from '../ui';
import { eventTimeService } from '../../services/eventTimeService';
import { canAdjustEventTime } from '../../utils/accessPermissions';
import { ContractHistory } from './contracts/ContractHistory';
import { PlanReviewNote } from './finance/PlanReviewNote';

interface Props {
  /** Capa no topo (a Agenda mostra a ilustração da festa). */
  banner?: React.ReactNode;
  contract: Contract | null;
  onClose: () => void;
  /** Dados do evento na agenda (horario) quando aberto pela Agenda de Eventos */
  eventStart?: string;
  eventEnd?: string;
  /** Botao 'Acessar contrato' (so passe quando o usuario tem permissao) */
  onAccessContract?: () => void;
  /** Botao 'Editar evento' (so quem administra a agenda) */
  onEditEvent?: () => void;
}

const money = (v?: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));
const fmtDate = (d?: string) => {
  if (!d) return 'Data a definir';
  const [y, m, day] = d.split('T')[0].split('-');
  return y && m && day ? `${day}/${m}/${y}` : d;
};

const Row: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0', borderBottom: '1px dashed var(--adm-border)', fontSize: '0.78rem' }}>
    <span style={{ color: 'var(--adm-text-muted)' }}>{label}</span>
    <strong style={{ color: 'var(--adm-text-title)', textAlign: 'right' }}>{value}</strong>
  </div>
);

/** Visualizacao rapida do CONTRATO DO SISTEMA (dados e snapshot), nao o PDF. */
export const ContractQuickViewModal: React.FC<Props> = ({ contract, onClose, eventStart, eventEnd, onAccessContract, onEditEvent, banner }) => {
  const { currentUser, collaborators, scopedMasterId } = useAdminState();
  const [showPayment, setShowPayment] = useState(true);
  const [adjusting, setAdjusting] = useState(false);
  const [fDate, setFDate] = useState('');
  const [fStart, setFStart] = useState('');
  const [fEnd, setFEnd] = useState('');
  const [fReason, setFReason] = useState('');
  const [fError, setFError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ date: string; start: string; end: string } | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  if (!contract) return null;
  const shownDate = saved?.date ?? contract.eventDate;
  const shownStart = saved ? saved.start : eventStart;
  const shownEnd = saved ? saved.end : eventEnd;
  // Pos-venda, gerencia, diretoria, Master e quem esta no contrato (o banco confere de novo)
  const canAdjust = canAdjustEventTime(currentUser) || (!!currentUser?.id && [contract.sdrId, contract.closerId].includes(currentUser.id));
  const startAdjust = () => { setFDate((shownDate || '').split('T')[0]); setFStart(shownStart || ''); setFEnd(shownEnd || ''); setFReason(''); setFError(''); setAdjusting(true); };
  const saveAdjust = async () => {
    if (!fDate) { setFError('Informe a data.'); return; }
    if (!fStart) { setFError('Informe o horário de início.'); return; }
    if (!fReason.trim()) { setFError('Informe o motivo do ajuste.'); return; }
    setSaving(true); setFError('');
    const err = await eventTimeService.setSchedule(contract.id, fDate, fStart, fEnd, fReason.trim());
    setSaving(false);
    if (err) { setFError(err); return; }
    setSaved({ date: fDate, start: fStart, end: fEnd });
    setAdjusting(false); setHistoryKey(k => k + 1);
  };
  const fieldStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.82rem' };
  const canSeeDocs = canViewContractDocument(currentUser);
  const canSeeSensitive = canViewSensitiveClientData(currentUser);
  const snap = contract.clientSnapshot || ({} as Contract['clientSnapshot']);
  // O documento assinado so abre para financeiro, pos-venda e gerencia (comercial, SDR e closer nao)
  const files = canSeeDocs ? getContractDocuments(contract) : [];
  const paymentLines = paymentTextLines(contract.paymentSummary);
  const person = (id?: string | null, name?: string | null) => {
    const found = (id ? collaborators.find(x => x.id === id) : undefined) || (name ? collaborators.find(x => x.name === name) : undefined);
    return { name: found?.name || name || '', avatar: found?.avatarUrl || undefined };
  };
  const team: Array<[string, { name: string; avatar?: string }]> = [['SDR', person(contract.sdrId, contract.sdrName)], ['Closer', person(contract.closerId, contract.closerName)]];

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(2,6,23,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {banner}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: 'var(--adm-text-title)' }}>
              <FileText size={16} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{contract.contractTitle || contract.title || contract.eventTitle}</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>{contract.contractCode} · Aprovado e imutável</div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 4 }}><Calendar size={13} color="#06B6D4" /> Evento</div>
          <Row label="Data" value={fmtDate(shownDate)} />
          {shownStart && <Row label="Horário" value={shownEnd ? shownStart + ' às ' + shownEnd : 'a partir das ' + shownStart} />}
          {canAdjust && !adjusting && contract.approvalStatus !== 'canceled' && (
            <button type="button" onClick={startAdjust} style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer' }}>
              <Clock size={13} /> Ajustar data e horário
            </button>
          )}
          {adjusting && (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 10, border: '1px solid var(--adm-border)' }}>
              <DateField value={fDate} onChange={(e: any) => setFDate(e.target?.value ?? e)} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input type="time" aria-label="Início" style={fieldStyle} value={fStart} onChange={e => setFStart(e.target.value)} />
                <input type="time" aria-label="Término (opcional)" style={fieldStyle} value={fEnd} onChange={e => setFEnd(e.target.value)} />
              </div>
              <input style={fieldStyle} value={fReason} maxLength={500} onChange={e => setFReason(e.target.value)} placeholder="Motivo do ajuste (ex.: pedido do cliente)" />
              {fError && <div style={{ color: '#EF4444', fontSize: '0.78rem' }}>{fError}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" disabled={saving} onClick={() => void saveAdjust()} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Salvar'}</button>
                <button type="button" disabled={saving} onClick={() => setAdjusting(false)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer' }}>Cancelar</button>
              </div>
            </div>
          )}
          {(contract.eventType || '') !== '' && eventFieldOn(getContractForm(), 'eventType') && <Row label="Tipo" value={eventTypeOf(getContractForm(), contract.eventType)?.label || EVENT_KIND_LABEL[normalizeEventKind(contract.eventType)]} />}
          {(snap as any).birthdayPersonName && <Row label="Homenageado" value={(snap as any).birthdayPersonName} />}
          {eventFieldOn(getContractForm(), 'guestCount') && <Row label={getContractForm().eventBlock.fields.guestCount.label} value={contract.guestCount || 0} />}
          {getContractForm().packageField.on && <Row label={getContractForm().packageField.label} value={contract.packageName || '—'} />}
          {Object.entries(contract.extraFields || {}).map(([id, v]) => v.type === 'long_text'
            ? <div key={id} style={{ padding: '5px 0', borderBottom: '1px dashed var(--adm-border)', fontSize: '0.78rem' }}><div style={{ color: 'var(--adm-text-muted)', marginBottom: 4 }}>{v.label}</div><LongTextField label={v.label} value={v.value} /></div>
            : <Row key={id} label={v.label} value={<Linkify text={formatExtraValue(v)} />} />)}
          <Row label="Negócio" value={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Building2 size={12} />{contract.venueName || '—'}</span>} />
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 4 }}><Users size={13} color="#8B5CF6" /> Contratante</div>
          <Row label="Nome" value={(snap as any).payerName || snap.name || contract.contact?.name || '—'} />
          <Row label="Telefone" value={snap.phone || contract.contact?.primaryPhone || '—'} />
          {snap.email && <Row label="E-mail" value={snap.email} />}
          {canSeeSensitive ? (
            <>
              <Row label="CPF" value={(snap as any).payerCpf || snap.cpf || '—'} />
              {(snap as any).rg && <Row label="RG" value={(snap as any).rg} />}
              <Row label="Endereço" value={[(snap as any).payerAddress || snap.address, snap.neighborhood, snap.city].filter(Boolean).join(', ') || '—'} />
            </>
          ) : <Row label="CPF e endereço" value="Restrito" />}
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 4 }}><ShieldCheck size={13} color="#10B981" /> Valores e responsáveis</div>
          <Row label="Valor total" value={<span style={{ fontSize: '0.95rem' }}>{money(contract.totalAmount)}</span>} />
          <PlanReviewNote terms={contract.paymentTerms} />
          <button type="button" onClick={() => setShowPayment(v => !v)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '8px 0', background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 800, color: 'var(--brand, #0284C7)', textAlign: 'left' }}>
            {showPayment ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {showPayment ? 'Ocultar plano de pagamento' : 'Ver plano de pagamento'}
          </button>
          {showPayment && (
            <div style={{ padding: '4px 0 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Row label="Sinal" value={money(contract.signalAmount)} />
              <Row label="Entrada" value={money(contract.entryAmount)} />
              <Row label="Saldo restante" value={money(contract.balanceAmount)} />
              {paymentLines.length > 0 && (
                <div style={{ paddingTop: 6 }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)', marginBottom: 4 }}>Como o cliente vai pagar</div>
                  <PaymentTextList lines={paymentLines} fontSize="0.76rem" />
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 6 }}>
            {team.map(([role, pe]) => (
              <div key={role} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)' }}>
                {pe.name ? <SafeAvatar src={pe.avatar} name={pe.name} size={38} /> : <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--adm-border)' }} />}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.6rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>{role}</div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 800, color: pe.name ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pe.name || 'Não atribuído'}</div>
                </div>
              </div>
            ))}
          </div>
          <Row label="Aprovado por" value={contract.approvedByName || '—'} />
        </div>

        {canAdjust && <ContractHistory key={historyKey} contractId={contract.id} masterId={scopedMasterId || ''} onlyFields={['event_time', 'event_end_time', 'event_date', 'card_event_date', 'event_schedule']} />}

        {files.length > 0 && (
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 4 }}>Arquivos</div>
            {files.map((f, i) => (
              <a key={`${f.url}-${i}`} href={f.url} target="_blank" rel="noopener noreferrer"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', fontSize: '0.76rem', color: 'var(--brand, #0284C7)', textDecoration: 'none' }}>
                <span>{f.name}</span><ExternalLink size={12} />
              </a>
            ))}
          </div>
        )}
        {(onAccessContract || onEditEvent) && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
            {onEditEvent && (
              <button type="button" onClick={onEditEvent} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Editar evento</button>
            )}
            {onAccessContract && (
              <button type="button" onClick={onAccessContract} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: 'var(--brand, #0284C7)', color: 'var(--brand-on, #fff)', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 800 }}>Acessar contrato</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
