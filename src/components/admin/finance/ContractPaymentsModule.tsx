import { createPortal } from 'react-dom';
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, HelpCircle, Pencil, SlidersHorizontal, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { DateField, Select } from '../../ui';
import { LinkField } from '../../ui/LinkField';
import { useAdminState } from '../../../context/AdminStateContext';
import { financeService } from '../../../services/financeService';
import { parseMoney } from '../../ui/MoneyField';
import { daysLate } from '../../../utils/lateFees';
import { planRebalance } from '../../../utils/installmentRebalance';
import { supabase } from '../../../lib/supabase';
import { FinanceContractModal } from './FinanceContractModal';
import type { FinReceivable } from '../../../types/finance';

const brl = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const fmtDate = (d?: string | null) => { if (!d) return 'Sem data'; const [y, m, day] = d.split('T')[0].split('-'); return `${day}/${m}/${y}`; };
const KIND_LABEL: Record<string, string> = { sinal: 'Sinal', entrada: 'Entrada', parcela: 'Parcela', saldo: 'Saldo', cartao: 'Cartão', pos_evento: 'Pós-evento' };
const today = () => new Date().toLocaleDateString('en-CA');

type Situation = 'paga' | 'atrasada' | 'a_vencer' | 'parcial' | 'indefinida' | 'outra';
const situationOf = (r: FinReceivable): Situation => {
  if (r.status === 'pago') return 'paga';
  if (r.status === 'a_avaliar') return 'indefinida';
  if (r.status !== 'pendente' && r.status !== 'parcial') return 'outra';
  if (r.dueDate && r.dueDate.split('T')[0] < today()) return 'atrasada';
  return r.status === 'parcial' ? 'parcial' : 'a_vencer';
};
const LOOK: Record<Situation, { label: string; color: string }> = {
  paga: { label: 'Paga', color: '#059669' },
  atrasada: { label: 'Atrasada', color: '#DC2626' },
  parcial: { label: 'Paga em parte', color: '#0284C7' },
  a_vencer: { label: 'Em breve', color: '#B45309' },
  indefinida: { label: 'Indefinido', color: '#7C3AED' },
  outra: { label: 'Fora do plano', color: '#64748B' },
};

/**
 * Plano de pagamento do contrato, para o pós-venda: lista as parcelas aprovadas pelo financeiro e permite dar baixa.
 * A baixa grava no mesmo lugar do módulo Financeiro (fin_receivables / fin_transactions), então o calendário financeiro
 * e a ficha financeira já enxergam. Atraso é calculado pela data de vencimento. Renegociar e cancelar continuam no Financeiro.
 */
export const ContractPaymentsModule: React.FC<{ contractId?: string | null; readOnly?: boolean }> = ({ contractId, readOnly }) => {
  const { currentUser, collaborators = [] } = useAdminState() as any;
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [rows, setRows] = useState<FinReceivable[] | null>(null);
  const [payId, setPayId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState('pix');
  const [busy, setBusy] = useState(false);
  const [txs, setTxs] = useState<Array<{ id: string; receivableId: string; date: string; amount: number; interest: number; createdBy: string | null }>>([]);
  const [interest, setInterest] = useState('');
  const [contractTotal, setContractTotal] = useState(0);
  const [editId, setEditId] = useState<string | null>(null);
  const [planEdit, setPlanEdit] = useState<any | null>(null);
  const openPlanEdit = async () => {
    const { data } = await supabase.from('contracts').select('*').eq('id', contractId as string).eq('master_id', masterId).maybeSingle();
    if (!data) { toast.error('Contrato não encontrado.'); return; }
    setPlanEdit({ id: '', status: 'aprovado', plan: (data as any).payment_terms, contract: data });
  };
  const [edit, setEdit] = useState({ amount: '', due: '', paidOn: '' });
  useEffect(() => { setEditId(null); setPayId(null); }, [contractId]);

  const load = useCallback(async () => {
    if (!contractId || !masterId) { setRows([]); return; }
    const [rs, ts, ct] = await Promise.all([financeService.getReceivables(masterId, contractId), financeService.getReceivableTransactions(masterId, contractId),
      supabase.from('contracts').select('total_amount').eq('id', contractId).eq('master_id', masterId).maybeSingle()]);
    setRows(rs); setTxs(ts); setContractTotal(Number((ct.data as any)?.total_amount || 0));
  }, [contractId, masterId]);
  useEffect(() => { void load(); }, [load]);

  if (!contractId) return <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', padding: 12 }}>Este cliente não tem contrato vinculado. Vincule um contrato na ficha para ver o plano de pagamento.</div>;
  if (rows === null) return <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', padding: 12 }}>Carregando plano de pagamento...</div>;
  if (rows.length === 0) return <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', padding: 12 }}>O plano de pagamento deste contrato ainda não foi aprovado pelo financeiro. Quando for, as parcelas aparecem aqui.</div>;

  const live = rows.filter(r => ['pendente', 'parcial', 'pago', 'a_avaliar'].includes(r.status));
  const paid = live.reduce((a, r) => a + Math.min(r.paidAmount, r.amount), 0);
  const total = live.reduce((a, r) => a + r.amount, 0);
  const late = live.filter(r => situationOf(r) === 'atrasada');
  const lateAmount = late.reduce((a, r) => a + (r.amount - r.paidAmount), 0);
  const toReview = live.filter(r => r.status === 'a_avaliar');
  const lastTx = (id: string) => [...txs].reverse().find(t => t.receivableId === id);
  const whoPaid = (id?: string | null) => (collaborators as any[]).find(c => c.id === id);
  // parcelas do contrato (sem venda adicional) contra o valor contratado
  const planTotal = live.filter(r => r.source !== 'upsell').reduce((a, r) => a + r.amount, 0);
  const gap = contractTotal > 0 ? Math.round((planTotal - contractTotal) * 100) / 100 : 0;
  const money = (v: string) => parseMoney(v) || 0;
  /** O que muda nas outras parcelas se esta passar a valer `value`. */
  const preview = (r: FinReceivable, value: number) => {
    const { changes, leftover } = planRebalance(rows, r.id, value);
    if (!changes.length && !leftover) return null;
    return (
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.72rem', fontWeight: 700, color: leftover ? '#DC2626' : '#B45309' }}>
        {changes.map(ch => <span key={ch.id} style={{ textTransform: 'capitalize' }}>{ch.label} (vence {fmtDate(ch.dueDate)}) passa a {ch.amount > 0 ? brl(ch.amount) : 'ser quitada pela diferença'}</span>)}
        {leftover > 0 && <span>Atenção: o contrato vai receber {brl(leftover)} a mais do que deveria.</span>}
        {leftover < 0 && <span>Atenção: o contrato vai cobrar {brl(-leftover)} a menos do que deveria.</span>}
      </div>
    );
  };
  const openEdit = (r: FinReceivable) => { setEditId(r.id); setPayId(null); setEdit({ amount: String(r.amount.toFixed(2)).replace('.', ','), due: (r.dueDate || '').split('T')[0], paidOn: lastTx(r.id)?.date || '' }); };
  const saveLink = async (r: FinReceivable, url: string) => {
    const res = await financeService.setPaymentUrl({ masterId, receivableId: r.id, url, by: { id: currentUser?.id, name: currentUser?.name } });
    if (!res.success) { toast.error(res.message || 'Não foi possível salvar o link.'); return; }
    toast.success(url ? 'Link de pagamento salvo.' : 'Link de pagamento removido.');
    await load();
  };
  const saveEdit = async (r: FinReceivable) => {
    const value = money(edit.amount);
    const tx = lastTx(r.id);
    setBusy(true);
    const res = await financeService.adjustInstallment({ masterId, contractId: contractId as string, receivableId: r.id, amount: value, dueDate: edit.due || null,
      paymentDate: tx && edit.paidOn && edit.paidOn !== tx.date ? edit.paidOn : null, transactionId: tx?.id || null, by: { id: currentUser?.id, name: currentUser?.name } });
    setBusy(false);
    if (!res.success) { toast.error(res.message || 'Não foi possível salvar.'); return; }
    toast.success('Parcela atualizada.');
    if (r.paymentUrl && (value !== r.amount || edit.due !== (r.dueDate || '').split('T')[0])) toast.warning('Esta parcela tem link de pagamento: confira se ele ainda vale para o novo valor ou vencimento.');
    setEditId(null);
    await load();
  };
  const markUnpaid = async (r: FinReceivable) => {
    setBusy(true);
    const res = await financeService.markReceivableUnpaid({ masterId, receivableId: r.id, by: { id: currentUser?.id, name: currentUser?.name } });
    setBusy(false);
    if (!res.success) { toast.error(res.message || 'Não foi possível atualizar.'); return; }
    toast.success('Marcada como não paga: entra na cobrança normal.');
    await load();
  };

  const openPay = (r: FinReceivable) => { setPayId(r.id); setEditId(null); setInterest(''); setAmount((r.amount - r.paidAmount).toFixed(2).replace('.', ',')); setDate(today()); setMethod(r.paymentMethod || 'pix'); };
  const confirm = async (r: FinReceivable) => {
    const value = money(amount);
    if (!(value > 0)) { toast.error('Informe o valor pago.'); return; }
    const isLate = daysLate(r.dueDate, date) > 0;
    if (isLate && !interest.trim()) { toast.error('Informe os juros e taxas do atraso (digite 0 se não houver).'); return; }
    setBusy(true);
    // pagou mais que a parcela: ela sobe para o que foi pago e a diferença sai do final do plano
    if (value > r.amount - r.paidAmount + 0.001) {
      const adj = await financeService.adjustInstallment({ masterId, contractId: contractId as string, receivableId: r.id, amount: Math.round((r.paidAmount + value) * 100) / 100, by: { id: currentUser?.id, name: currentUser?.name } });
      if (!adj.success) { setBusy(false); toast.error(adj.message || 'Não foi possível ajustar a parcela.'); return; }
    }
    const res = await financeService.registerPayment({ masterId, receivableId: r.id, amount: value, interest: isLate ? money(interest) : 0, date, method, installments: r.installments || 1, by: { id: currentUser?.id, name: currentUser?.name } });
    setBusy(false);
    if (!res.success) { toast.error(res.message || 'Não foi possível dar baixa.'); return; }
    toast.success('Baixa registrada. O calendário financeiro já foi atualizado.');
    setPayId(null);
    await load();
  };

  const box: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: '10px 12px' };
  const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, padding: '6px 12px', cursor: 'pointer' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* por cima da tela toda: dentro da coluna da ficha o contrato (lado direito) ficava cortado */}
      {planEdit && createPortal(<FinanceContractModal review={planEdit} mode="edit" onClose={() => setPlanEdit(null)} onChanged={() => void load()} />, document.body)}
      {!readOnly && (
        <button type="button" onClick={() => void openPlanEdit()} style={{ ...ghost, alignSelf: 'flex-end' }}>
          <SlidersHorizontal size={13} /> Configuração do plano de pagamento
        </button>
      )}
      <div style={{ ...box, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
        {[['Total do plano', brl(total), 'var(--adm-text-title)'], ['Pago', brl(paid), '#059669'], ['A receber', brl(Math.max(0, total - paid)), '#B45309'], ['Atrasado', brl(lateAmount), late.length ? '#DC2626' : 'var(--adm-text-muted)'], ['Juros e multa recebidos', brl(txs.reduce((a, t) => a + t.interest, 0)), 'var(--adm-text-title)']].map(([l, v, c]) => (
          <div key={l} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: '0.64rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>{l}</span>
            <strong style={{ fontSize: '0.92rem', color: c }}>{v}</strong>
          </div>
        ))}
      </div>
      {gap !== 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 10, background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.3)', color: '#DC2626', fontSize: '0.76rem', fontWeight: 700 }}>
          <AlertTriangle size={14} /> As parcelas somam {brl(planTotal)} e o contrato é de {brl(contractTotal)}: {gap > 0 ? `${brl(gap)} a mais` : `${brl(-gap)} a menos`}.
        </div>
      )}
      {toReview.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 10, background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.3)', color: '#7C3AED', fontSize: '0.76rem', fontWeight: 700 }}>
          <HelpCircle size={14} /> {toReview.length} parcela(s) sem informação de pagamento (indefinido): confira e dê baixa, ou marque Não pago.
        </div>
      )}
      {late.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 10, background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.3)', color: '#DC2626', fontSize: '0.76rem', fontWeight: 700 }}>
          <AlertTriangle size={14} /> {late.length} parcela(s) em atraso. O vencimento passou e ainda não há baixa.
        </div>
      )}
      {rows.map(r => {
        const sit = situationOf(r); const look = LOOK[sit];
        const canPay = !readOnly && (sit === 'atrasada' || sit === 'a_vencer' || sit === 'parcial' || sit === 'indefinida');
        const tx = lastTx(r.id);
        const payer = whoPaid(tx?.createdBy);
        const interestPaid = txs.filter(t => t.receivableId === r.id).reduce((a, t) => a + t.interest, 0);
        const daysOver = daysLate(r.dueDate, date);
        const typed = money(amount);
        const charge = daysOver ? money(interest) : 0;
        return (
          <div key={r.id} style={{ ...box, borderLeft: `3px solid ${look.color}`, display: 'flex', flexDirection: 'column', gap: 8, opacity: sit === 'outra' ? 0.6 : 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {sit === 'paga' ? <CheckCircle2 size={16} color={look.color} /> : sit === 'atrasada' ? <AlertTriangle size={16} color={look.color} /> : <Clock size={16} color={look.color} />}
              <div style={{ flex: 1, minWidth: 140 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{r.source === 'upsell' ? `${r.notes || 'Venda adicional'} · venda adicional` : KIND_LABEL[r.kind] || r.kind}{r.totalSeq > 1 ? ` ${r.seq}/${r.totalSeq}` : ''}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{sit === 'indefinida' ? 'Sem informação de pagamento · ' : ''}Vence em {fmtDate(r.dueDate)}{r.paidAmount > 0 && sit !== 'paga' ? ` · pago ${brl(r.paidAmount)}` : ''}</div>
              </div>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>{brl(r.amount)}</strong>
                {interestPaid > 0 && <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#059669' }}>recebido {brl(r.paidAmount + interestPaid)}, sendo {brl(interestPaid)} de juros e multa</span>}
              </span>
              <span style={{ fontSize: '0.66rem', fontWeight: 800, color: look.color, border: `1px solid ${look.color}`, borderRadius: 999, padding: '2px 8px' }}>{look.label}</span>
              {canPay && payId !== r.id && (
                <button type="button" onClick={() => openPay(r)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontSize: '0.72rem', fontWeight: 800, padding: '6px 10px', cursor: 'pointer' }}>
                  <Wallet size={13} /> Dar baixa
                </button>
              )}
              {!readOnly && sit !== 'outra' && editId !== r.id && (
                <button type="button" title="Editar valor, vencimento e data da baixa" aria-label="Editar parcela" onClick={() => openEdit(r)} style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', padding: '6px 8px', cursor: 'pointer' }}>
                  <Pencil size={13} />
                </button>
              )}
              {!readOnly && sit === 'indefinida' && payId !== r.id && (
                <button type="button" disabled={busy} onClick={() => void markUnpaid(r)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.72rem', fontWeight: 700, padding: '6px 10px', cursor: 'pointer' }}>
                  Não pago
                </button>
              )}
            </div>
            {sit !== 'outra' && sit !== 'paga' && (!readOnly || r.paymentUrl) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' }}>LINK DE PAGAMENTO</span>
                <LinkField key={r.id} aria-label="Link de pagamento da parcela" value={r.paymentUrl} disabled={readOnly} placeholder="Cole o link do boleto, PIX ou cartão"
                  onCommit={v => void saveLink(r, v)} style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '6px 8px', color: 'var(--adm-text-title)', fontSize: '0.76rem' }} />
              </div>
            )}
            {tx && (r.paidAmount > 0) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
                {payer?.avatar ? <img src={payer.avatar} alt="" style={{ width: 20, height: 20, borderRadius: '50%', objectFit: 'cover' }} />
                  : <span style={{ width: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--adm-border)', fontSize: '0.6rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{(payer?.name || '?').charAt(0).toUpperCase()}</span>}
                <span>Baixa por <b style={{ color: 'var(--adm-text-title)' }}>{payer?.name || 'Equipe'}</b> em {fmtDate(tx.date)}</span>
              </div>
            )}
            {editId === r.id && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>VALOR DA PARCELA</span>
                  <input value={edit.amount} inputMode="decimal" onChange={e => setEdit(s => ({ ...s, amount: e.target.value }))} style={{ width: 120, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '6px 8px', color: 'var(--adm-text-title)', fontSize: '0.78rem' }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>VENCIMENTO</span>
                  <DateField value={edit.due} onChange={(e: any) => setEdit(s => ({ ...s, due: e?.target?.value || '' }))} />
                </label>
                {tx && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>DATA DA BAIXA</span>
                    <DateField value={edit.paidOn} onChange={(e: any) => setEdit(s => ({ ...s, paidOn: e?.target?.value || '' }))} />
                  </label>
                )}
                {preview(r, money(edit.amount) || r.amount)}
                <button type="button" disabled={busy} onClick={() => void saveEdit(r)} style={{ border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontSize: '0.74rem', fontWeight: 800, padding: '8px 14px', cursor: 'pointer' }}>Salvar</button>
                <button type="button" onClick={() => setEditId(null)} style={{ border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, padding: '8px 12px', cursor: 'pointer' }}>Cancelar</button>
              </div>
            )}
            {payId === r.id && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>VALOR DA PARCELA</span>
                  <input value={amount} inputMode="decimal" onChange={e => setAmount(e.target.value)} style={{ width: 110, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '6px 8px', color: 'var(--adm-text-title)', fontSize: '0.8rem' }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>DATA DO PAGAMENTO</span>
                  <DateField value={date} onChange={(e: any) => setDate(e?.target?.value || today())} />
                </label>
                {daysOver > 0 && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: '0.62rem', fontWeight: 700, color: '#DC2626' }}>JUROS E TAXAS ({daysOver} {daysOver === 1 ? 'DIA' : 'DIAS'} DE ATRASO) *</span>
                    <input value={interest} inputMode="decimal" required placeholder="Digite, ou 0" onChange={e => setInterest(e.target.value)} style={{ width: 130, background: 'var(--adm-bg-input)', border: `1px solid ${interest.trim() ? 'var(--adm-border)' : '#DC2626'}`, borderRadius: 8, padding: '6px 8px', color: 'var(--adm-text-title)', fontSize: '0.8rem' }} />
                  </label>
                )}
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 2 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>TOTAL RECEBIDO</span>
                  <strong style={{ fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>{brl(typed + charge)}</strong>
                </span>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2, width: 170 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>MEIO</span>
                  <Select value={method} aria-label="Meio de pagamento" onChange={(e: any) => setMethod(e.target.value)}>
                    <option value="pix">PIX</option><option value="boleto">Boleto</option><option value="transferencia">Transferência</option>
                    <option value="dinheiro">Dinheiro</option><option value="cartao_credito">Cartão de crédito</option>
                  </Select>
                </label>
                {typed > r.amount - r.paidAmount + 0.001 && preview(r, Math.round((r.paidAmount + typed) * 100) / 100)}
                <button type="button" disabled={busy} onClick={() => void confirm(r)} style={{ border: 'none', borderRadius: 8, background: '#059669', color: '#fff', fontSize: '0.74rem', fontWeight: 800, padding: '8px 14px', cursor: 'pointer' }}>{busy ? 'Salvando...' : 'Confirmar baixa'}</button>
                <button type="button" onClick={() => setPayId(null)} style={{ border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, padding: '8px 12px', cursor: 'pointer' }}>Cancelar</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
