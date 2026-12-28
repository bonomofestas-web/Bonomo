// Central de Gestão > Privacidade: dados do responsável (usados em /termos e /privacidade) e pedidos de exclusão de conta.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Play, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { FEEDBACK_KINDS, feedbackService, type FeedbackRow } from '../../../services/billingService';
import { privacyService, type AuditRow, type DeletionRequestRow, type LegalInfo } from '../../../services/privacyService';
import { AMBER, GREEN, Pill, RED, Table, card, iconBtn, label, muted } from './platformUi';

const field: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
};
const primary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 14px', gap: 6, fontSize: '0.8rem', fontWeight: 700, background: 'var(--adm-accent)', color: '#fff', borderColor: 'var(--adm-accent)' };
const STATUS: Record<DeletionRequestRow['status'], { text: string; color: string }> = {
  pending: { text: 'Aguardando prazo', color: AMBER }, running: { text: 'Executando', color: AMBER },
  cancelled: { text: 'Cancelado', color: '#6B7280' }, done: { text: 'Concluído', color: GREEN }, failed: { text: 'Com pendências', color: RED },
};
const dt = (v: string | null) => (v ? new Date(v).toLocaleString('pt-BR') : '—');

export const PlatformPrivacy: React.FC = () => {
  const [legal, setLegal] = useState<LegalInfo | null>(null);
  const [form, setForm] = useState({ name: '', document: '', email: '', city: '', trade_name: '', address: '', state_registration: '', city_registration: '', phone: '', responsible: '', support_whatsapp: '', support_url: '' });
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [requests, setRequests] = useState<DeletionRequestRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, r, a] = await Promise.all([privacyService.legalAdmin(), privacyService.deletionRequests(), privacyService.auditList()]);
      setLegal(l); setRequests(r); setAudit(a);
      void feedbackService.list().then(setFeedback).catch(() => setFeedback([]));
      setForm({ name: l.name || '', document: l.document || '', email: l.email || '', city: l.city || '', trade_name: l.trade_name || '', address: l.address || '', state_registration: l.state_registration || '', city_registration: l.city_registration || '', phone: l.phone || '', responsible: l.responsible || '', support_whatsapp: l.support_whatsapp || '', support_url: l.support_url || '' });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível carregar.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try { setLegal(await privacyService.saveLegal(form)); toast.success('Dados salvos.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
    finally { setSaving(false); }
  };
  const runNow = async (r: DeletionRequestRow) => {
    if (!window.confirm(`Apagar agora a conta "${r.company_name}", sem esperar o prazo? Não tem volta.`)) return;
    setRunning(r.id);
    try { await privacyService.runNow(r.id); toast.success('Exclusão executada.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'A exclusão terminou com pendências.'); }
    finally { setRunning(null); void load(); }
  };

  const reactivate = async (r: DeletionRequestRow) => {
    if (!window.confirm(`Reativar a conta "${r.company_name}"? O cancelamento é desfeito e o acesso volta.`)) return;
    try { await privacyService.reactivate(r.master_id); toast.success('Conta reativada.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível reativar.'); }
    finally { void load(); }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const field2 = (title: string, k: keyof typeof form, placeholder?: string): React.ReactElement => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={label}>{title}</span>
      <input style={field} value={form[k]} onChange={set(k)} placeholder={placeholder} />
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ ...card, padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <strong style={{ color: 'var(--adm-text-title)' }}>Responsável pelos dados</strong>
          {legal && <Pill color={legal.ready ? GREEN : AMBER}>{legal.ready ? 'Termos e privacidade publicados' : 'Páginas ainda não publicadas'}</Pill>}
        </div>
        <p style={{ ...muted, margin: '0 0 14px' }}>Aparece nas páginas públicas (/termos, /privacidade e demais políticas). Tudo é opcional: sem preencher, os textos usam o nome do sistema e o suporte dentro da conta. O WhatsApp e o link de suporte são usados nos botões "Falar com o suporte" e "Renovar" de todas as contas.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 14 }}>
          {field2('Nome ou razão social', 'name')}
          {field2('Nome fantasia', 'trade_name')}
          {field2('CPF ou CNPJ', 'document', 'Opcional')}
          {field2('Inscrição estadual', 'state_registration')}
          {field2('Inscrição municipal', 'city_registration')}
          {field2('Endereço completo', 'address')}
          {field2('Telefone administrativo', 'phone')}
          {field2('Responsável', 'responsible')}
          {field2('E-mail de contato (privacidade)', 'email')}
          {field2('Cidade do foro', 'city')}
          {field2('WhatsApp do suporte', 'support_whatsapp', 'Ex.: 5511999999999')}
          {field2('Link de suporte (https)', 'support_url', 'Opcional, usado se não houver WhatsApp')}
        </div>
        <button type="button" style={primary} onClick={save} disabled={saving}>{saving && <Loader2 size={14} className="animate-spin" />}Salvar</button>
      </div>

      <div style={{ ...card, padding: 20 }}>
        <strong style={{ color: 'var(--adm-text-title)' }}>Pedidos de exclusão de conta</strong>
        <p style={{ ...muted, margin: '4px 0 12px' }}>A conta funciona até o fim do período pago, fica encerrada por 30 dias (recuperável) e depois é apagada pelo processo diário. "Reativar" desfaz o cancelamento; "Executar agora" pula o prazo e não tem volta.</p>
        {requests.length === 0 ? <p style={muted}>Nenhum pedido até agora.</p> : (
          <Table
            head={['Empresa', 'Pedido em', 'Acesso até', 'Apaga em', 'Situação', 'Comprovante', '']}
            rows={requests.map(r => {
              const rc = r.receipt;
              const rows = rc?.deleted ? Object.values(rc.deleted).reduce((a, b) => a + b, 0) : 0;
              return [
                r.company_name || '—', dt(r.requested_at), dt(r.access_until || r.requested_at), dt(r.scheduled_for),
                <Pill key="s" color={STATUS[r.status].color}>{STATUS[r.status].text}</Pill>,
                rc ? <span key="c" style={muted}>{rc.error ? rc.error : `${rows} registros, ${rc.files?.removed ?? 0} arquivos, ${rc.authUsersRemoved ?? 0} logins${rc.warnings?.length ? `; ${rc.warnings.join(' ')}` : ''}`}</span> : '—',
                r.status === 'pending' || r.status === 'failed'
                  ? <span key="b" style={{ display: 'inline-flex', gap: 6 }}>
                    {r.status === 'pending' && <button type="button" style={{ ...iconBtn, width: 'auto', padding: '0 10px', gap: 6, fontSize: '0.76rem', fontWeight: 700 }} onClick={() => reactivate(r)}><Undo2 size={13} />Reativar</button>}
                    <button type="button" style={{ ...iconBtn, width: 'auto', padding: '0 10px', gap: 6, fontSize: '0.76rem', fontWeight: 700 }} onClick={() => runNow(r)} disabled={running !== null}>
                    {running === r.id ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}Executar agora
                  </button></span> : '',
              ];
            })}
          />
        )}
      </div>

      <div style={{ ...card, padding: 20 }}>
        <strong style={{ color: 'var(--adm-text-title)' }}>Registro de ações da Gestão</strong>
        <p style={{ ...muted, margin: '4px 0 12px' }}>Mudanças em plano, cobranças, pagamentos, privar conta, usuários e cancelamentos feitas por pessoas logadas. As 150 mais recentes.</p>
        {audit.length === 0 ? <p style={muted}>Nada registrado ainda.</p> : (
          <Table
            head={['Quando', 'Quem', 'O quê', 'Campos']}
            rows={audit.map(a => [
              dt(a.at), a.actor_email || '—', `${a.op} em ${a.table_name}`,
              <span key="d" style={muted}>{a.changes ? Object.keys(a.changes).slice(0, 4).join(', ') : ''}</span>,
            ])}
          />
        )}
      </div>

      <div style={{ ...card, padding: 20 }}>
        <strong style={{ color: 'var(--adm-text-title)' }}>Feedback do beta</strong>
        <p style={{ ...muted, margin: '4px 0 12px' }}>Enviado pelos clientes em Configurações, seção Suporte.</p>
        {feedback.length === 0 ? <p style={muted}>Nenhum feedback ainda.</p> : (
          <Table
            head={['Quando', 'Conta', 'Tipo', 'Mensagem', '']}
            rows={feedback.map(f => [
              dt(f.created_at), `${f.account || '—'}${f.email ? ` (${f.email})` : ''}`, FEEDBACK_KINDS.find(k => k.id === f.kind)?.label || f.kind,
              <span key="m" style={{ ...muted, whiteSpace: 'pre-wrap' }}>{f.message}</span>,
              f.status !== 'done'
                ? <button key="b" type="button" style={{ ...iconBtn, width: 'auto', padding: '0 10px', fontSize: '0.76rem', fontWeight: 700 }} onClick={() => { void feedbackService.setStatus(f.id, 'done').then(load); }}>Resolvido</button>
                : <Pill key="p" color={GREEN}>Resolvido</Pill>,
            ])}
          />
        )}
      </div>
    </div>
  );
};
