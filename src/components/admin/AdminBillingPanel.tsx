// Assinatura do dono da conta: plano, vencimento, último pagamento, histórico e cancelamento em duas etapas.
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Download, LifeBuoy, Loader2, Receipt, Undo2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { billingService, contactSupport, type BillingOverview } from '../../services/billingService';
import { privacyService, EXPORT_ENABLED, EXPORT_LOCKED_NOTE, type DeletionStatus } from '../../services/privacyService';
import { openUpgrade } from '../../utils/upgrade';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 24, boxShadow: 'var(--adm-shadow)' };
const input: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.88rem', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const danger: React.CSSProperties = { ...btn, background: '#DC2626', borderColor: '#DC2626', color: '#fff' };
const muted: React.CSSProperties = { color: 'var(--adm-text-muted)', fontSize: '0.82rem', lineHeight: 1.55 };
const h3: React.CSSProperties = { margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' };

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR') : '-');
const METHOD: Record<string, string> = { pix: 'Pix', card: 'Cartão', boleto: 'Boleto', transfer: 'Transferência', cash: 'Dinheiro' };
const STATUS: Record<string, string> = { trial: 'Em teste', active: 'Ativa', overdue: 'Vencida', suspended: 'Suspensa', canceled: 'Cancelada' };

export const AdminBillingPanel: React.FC = () => {
  const [data, setData] = useState<BillingOverview | null>(null);
  const [del, setDel] = useState<DeletionStatus | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');

  const load = useCallback(() => {
    void billingService.overview().then(setData).catch(e => setError(e instanceof Error ? e.message : 'Não foi possível carregar.'));
    void privacyService.deletionStatus().then(setDel).catch(() => setDel(null));
  }, []);
  useEffect(load, [load]);

  const support = async () => { if (!(await contactSupport())) { openUpgrade(); } };
  const exportData = async () => {
    setBusy('export');
    try { await privacyService.exportAll(setProgress); toast.success('Arquivo gerado.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível exportar.'); }
    finally { setBusy(null); setProgress(''); }
  };
  const cancel = async () => {
    setBusy('cancel');
    try { await privacyService.requestDeletion(confirm); toast.success('Cancelamento agendado.'); window.location.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível cancelar.'); setBusy(null); }
  };
  const undo = async () => {
    setBusy('undo');
    try { await privacyService.cancelDeletion(); toast.success('Cancelamento desfeito.'); window.location.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível desfazer.'); setBusy(null); }
  };

  if (error) return <div style={card}><p style={{ ...muted, margin: 0 }}>Só o responsável principal da empresa vê a assinatura. {error}</p></div>;
  if (!data) return <div style={card}><Loader2 size={18} className="animate-spin" /></div>;

  const acc = data.account;
  const pending = del?.pending;
  const until = pending ? new Date(pending.access_until || pending.requested_at) : null;
  const dueRef = acc ? (acc.test_until && (!acc.next_due_date || acc.test_until > acc.next_due_date) ? acc.test_until : acc.next_due_date) : null;
  const accessEnds = dueRef && new Date(`${dueRef}T23:59:59`) > new Date() ? day(dueRef) : null;
  const overdue = data.billing.state === 'blocked' || data.billing.state === 'warning';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={card}>
        <h3 style={h3}>Minha assinatura</h3>
        <p style={{ ...muted, margin: '0 0 16px' }}>Seu plano, o próximo vencimento e o que já foi pago.</p>
        {!acc ? <p style={muted}>Esta conta ainda não tem uma assinatura registrada.</p> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
            {[
              ['Plano', acc.plan_name || 'Sem plano'],
              ['Situação', STATUS[acc.status] || acc.status],
              ['Valor', acc.amount > 0 ? money(acc.amount) : '-'],
              [acc.status === 'trial' ? 'Teste até' : 'Próximo vencimento', day(acc.status === 'trial' ? acc.test_until : acc.next_due_date)],
              ['Último pagamento', data.last_payment ? `${money(data.last_payment.amount)} em ${day(data.last_payment.paid_at)}` : 'Nenhum ainda'],
            ].map(([k, v]) => (
              <div key={k} style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: '12px 14px' }}>
                <div style={{ ...muted, fontSize: '0.74rem' }}>{k}</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-title)', marginTop: 2 }}>{v}</div>
              </div>
            ))}
          </div>
        )}
        {overdue && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 14, padding: '10px 14px', borderRadius: 12, background: 'rgba(220,38,38,0.1)', color: '#DC2626', fontSize: '0.84rem', fontWeight: 700 }}>
            <AlertTriangle size={16} /> Existe pagamento em atraso. Fale com o suporte para renovar.
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
          <button type="button" style={{ ...btn, background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' }} onClick={() => void support()}><LifeBuoy size={14} /> Renovar / falar com o suporte</button>
          <button type="button" style={btn} onClick={openUpgrade}><CreditCard size={14} /> Ver planos e upgrade</button>
        </div>
      </div>

      <div style={card}>
        <h3 style={h3}>Histórico de pagamentos</h3>
        <p style={{ ...muted, margin: '0 0 12px' }}>Pagamentos recebidos e cobranças da sua assinatura.</p>
        {data.payments.length === 0 && data.charges.length === 0 && <p style={muted}>Nada registrado ainda.</p>}
        {data.charges.map(c => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--adm-border)', fontSize: '0.86rem' }}>
            {c.status === 'paid' ? <CheckCircle2 size={16} color="#16A34A" /> : <XCircle size={16} color="#DC2626" />}
            <span style={{ flex: 1, color: 'var(--adm-text-title)', fontWeight: 700 }}>Vencimento {day(c.due_date)}</span>
            <span style={muted}>{c.status === 'paid' ? `Pago em ${day(c.paid_at)}` : 'Em aberto'}</span>
            <strong style={{ color: 'var(--adm-text-title)' }}>{money(c.amount)}</strong>
          </div>
        ))}
        {data.payments.length > 0 && <div style={{ ...muted, fontWeight: 800, margin: '14px 0 2px' }}><Receipt size={13} style={{ verticalAlign: -2 }} /> Pagamentos recebidos</div>}
        {data.payments.map(p => (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--adm-border)', fontSize: '0.84rem' }}>
            <span style={{ flex: 1, color: 'var(--adm-text-title)' }}>{day(p.paid_at)}</span>
            <span style={muted}>{METHOD[p.method] || p.method}</span>
            <strong style={{ color: 'var(--adm-text-title)' }}>{money(p.amount)}</strong>
          </div>
        ))}
      </div>

      <div style={{ ...card, borderColor: 'rgba(220,38,38,0.35)' }}>
        <h3 style={{ ...h3, color: '#DC2626' }}>Cancelar minha conta</h3>
        {pending && until ? (
          <>
            <p style={{ ...muted, margin: '0 0 14px' }}>
              Cancelamento agendado. Você usa a conta normalmente até {day(until.toISOString())}. Depois ela fica encerrada e, em {day(pending.scheduled_for)}, todos os dados são apagados sem possibilidade de recuperação. Até lá, você pode desistir.
            </p>
            <button type="button" style={btn} onClick={() => void undo()} disabled={busy !== null}>
              {busy === 'undo' ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}Desistir do cancelamento
            </button>
          </>
        ) : step === 0 ? (
          <>
            <p style={{ ...muted, margin: '0 0 14px' }}>Encerra a assinatura e, ao final, apaga todos os dados da conta. Você escolhe com calma: nada acontece antes da sua confirmação.</p>
            <button type="button" style={danger} onClick={() => setStep(1)}>Quero cancelar minha conta</button>
          </>
        ) : step === 1 ? (
          <>
            <p style={{ ...muted, margin: '0 0 10px' }}>Veja o que acontece:</p>
            <ol style={{ ...muted, margin: '0 0 14px', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <li><strong>Hoje:</strong> a cobrança para. {accessEnds ? `Você continua usando tudo até ${accessEnds}, o fim do período já pago.` : 'Esta conta não tem período pago em aberto, por isso o acesso é encerrado agora.'}</li>
              <li><strong>Depois disso:</strong> a conta fica encerrada por 30 dias. Ninguém entra, mas você pode reativá-la a qualquer momento nesse prazo e tudo volta como estava.</li>
              <li><strong>Passados os 30 dias:</strong> contatos, leads, conversas, arquivos, contratos, equipe e conexões de WhatsApp são apagados de vez, sem chance de recuperação. Ficam só o registro de cobranças e o comprovante da exclusão, sem conteúdo.</li>
            </ol>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" title={EXPORT_ENABLED ? undefined : EXPORT_LOCKED_NOTE} style={{ ...btn, ...(EXPORT_ENABLED ? null : { opacity: 0.5, cursor: 'not-allowed' }) }} onClick={() => void exportData()} disabled={!EXPORT_ENABLED || busy !== null}>
                {busy === 'export' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{busy === 'export' ? `Preparando ${progress}` : 'Baixar meus dados antes'}
              </button>
              <button type="button" style={btn} onClick={() => setStep(0)}>Voltar</button>
              <button type="button" style={danger} onClick={() => setStep(2)}>Continuar</button>
            </div>
            {!EXPORT_ENABLED && <p style={{ ...muted, margin: '8px 0 0' }}>Baixar os dados: {EXPORT_LOCKED_NOTE.toLowerCase()}</p>}
          </>
        ) : (
          <>
            <p style={{ ...muted, margin: '0 0 12px' }}>Para confirmar, digite o nome da empresa: <strong>{del?.company}</strong></p>
            <input style={{ ...input, marginBottom: 12 }} value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Nome da empresa" />
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" style={btn} onClick={() => { setStep(0); setConfirm(''); }}>Voltar</button>
              <button type="button" style={{ ...danger, opacity: confirm.trim() ? 1 : 0.5 }} onClick={() => void cancel()} disabled={busy !== null || !confirm.trim()}>
                {busy === 'cancel' ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}Confirmar cancelamento
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
