// Central de Gestão > Privacidade: dados do responsável (usados em /termos e /privacidade) e pedidos de exclusão de conta.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { toast } from 'sonner';
import { privacyService, type DeletionRequestRow, type LegalInfo } from '../../../services/privacyService';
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
  const [form, setForm] = useState({ name: '', document: '', email: '', city: '' });
  const [requests, setRequests] = useState<DeletionRequestRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, r] = await Promise.all([privacyService.legalAdmin(), privacyService.deletionRequests()]);
      setLegal(l); setRequests(r);
      setForm({ name: l.name || '', document: l.document || '', email: l.email || '', city: l.city || '' });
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
        <p style={{ ...muted, margin: '0 0 14px' }}>Aparece nas páginas /termos e /privacidade. Enquanto nome, e-mail e cidade não estiverem preenchidos, as páginas dizem que o documento ainda não está disponível.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 14 }}>
          {field2('Nome ou razão social', 'name')}
          {field2('CPF ou CNPJ', 'document', 'Opcional')}
          {field2('E-mail de contato (privacidade)', 'email')}
          {field2('Cidade do foro', 'city')}
        </div>
        <button type="button" style={primary} onClick={save} disabled={saving}>{saving && <Loader2 size={14} className="animate-spin" />}Salvar</button>
      </div>

      <div style={{ ...card, padding: 20 }}>
        <strong style={{ color: 'var(--adm-text-title)' }}>Pedidos de exclusão de conta</strong>
        <p style={{ ...muted, margin: '4px 0 12px' }}>O prazo de desistência é de 15 dias. Depois dele, a exclusão roda sozinha no processo diário. "Executar agora" pula o prazo.</p>
        {requests.length === 0 ? <p style={muted}>Nenhum pedido até agora.</p> : (
          <Table
            head={['Empresa', 'Pedido em', 'Executa em', 'Situação', 'Comprovante', '']}
            rows={requests.map(r => {
              const rc = r.receipt;
              const rows = rc?.deleted ? Object.values(rc.deleted).reduce((a, b) => a + b, 0) : 0;
              return [
                r.company_name || '—', dt(r.requested_at), dt(r.scheduled_for),
                <Pill key="s" color={STATUS[r.status].color}>{STATUS[r.status].text}</Pill>,
                rc ? <span key="c" style={muted}>{rc.error ? rc.error : `${rows} registros, ${rc.files?.removed ?? 0} arquivos, ${rc.authUsersRemoved ?? 0} logins${rc.warnings?.length ? `; ${rc.warnings.join(' ')}` : ''}`}</span> : '—',
                r.status === 'pending' || r.status === 'failed'
                  ? <button key="b" type="button" style={{ ...iconBtn, width: 'auto', padding: '0 10px', gap: 6, fontSize: '0.76rem', fontWeight: 700 }} onClick={() => runNow(r)} disabled={running !== null}>
                    {running === r.id ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}Executar agora
                  </button> : '',
              ];
            })}
          />
        )}
      </div>
    </div>
  );
};
