// Central de Gestão > Solicitações: fila única de pedidos de todas as contas (avatares, configuração, Marketplace) e modelos de avatar padrão.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { avatarService, REQUEST_KIND, REQUEST_STATUS, type AvatarTemplate, type PlatformRequest, type RequestStatus } from '../../../services/avatarService';
import { AMBER, Dialog, Field, GREEN, Pill, RED, Table, Tabs, card, dateTime, field, muted, primary, secondary, textarea } from './platformUi';

const TONE: Record<RequestStatus, string> = { aberto: AMBER, em_andamento: '#3B82F6', concluido: GREEN, recusado: RED };
const EMPTY: AvatarTemplate = { id: '', name: '', role_title: '', description: '', photo_url: null, area: 'comercial', active: true, sort_order: 100 };

const RequestWindow: React.FC<{ req: PlatformRequest; onClose: () => void; onSaved: () => void; onOpenAccount?: (id: string) => void }> = ({ req, onClose, onSaved, onOpenAccount }) => {
  const [status, setStatus] = useState<RequestStatus>(req.status);
  const [response, setResponse] = useState(req.response || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await avatarService.updateRequest(req.id, status, response.trim() || null); toast.success('Solicitação atualizada.'); onSaved(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog title={req.title} sub={`${req.account_name || 'Conta'} - ${REQUEST_KIND[req.kind]}`} onClose={onClose}
      footer={<><button type="button" style={secondary} onClick={onClose}>Fechar</button><button type="button" style={primary} disabled={busy} onClick={() => void save()}>Salvar</button></>}>
      {req.body && <div style={{ ...muted, whiteSpace: 'pre-wrap', fontSize: '0.82rem' }}>{req.body}</div>}
      {(req.attachments || []).length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ ...muted, fontWeight: 800 }}>Anexos do cliente</div>
          {(req.attachments || []).map(a => <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem' }}>{a.name}</a>)}
        </div>
      )}
      <div style={muted}>Pedido de {req.requested_by_name || '—'} {req.requested_by_email ? `(${req.requested_by_email})` : ''} em {dateTime(req.created_at)}</div>
      <Field title="Situação">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(Object.keys(REQUEST_STATUS) as RequestStatus[]).map(s => (
            <button key={s} type="button" onClick={() => setStatus(s)} style={{ ...secondary, borderColor: status === s ? TONE[s] : undefined, color: status === s ? TONE[s] : undefined }}>{REQUEST_STATUS[s]}</button>
          ))}
        </div>
      </Field>
      <Field title="Resposta para o cliente" hint="O dono da conta vê este texto no pedido dele."><textarea style={textarea} rows={3} value={response} onChange={e => setResponse(e.target.value)} /></Field>
      {onOpenAccount && <button type="button" style={secondary} onClick={() => onOpenAccount(req.master_id)}>Abrir a conta</button>}
    </Dialog>
  );
};

const TemplateWindow: React.FC<{ initial: AvatarTemplate; isNew: boolean; onClose: () => void; onSaved: () => void }> = ({ initial, isNew, onClose, onSaved }) => {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<AvatarTemplate>) => setD(x => ({ ...x, ...p }));
  const save = async () => {
    setBusy(true);
    try {
      const id = d.id.trim() || d.name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      await avatarService.saveTemplate({ ...d, id }); toast.success('Avatar padrão salvo.'); onSaved();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog title={isNew ? 'Novo avatar padrão' : `Editar ${initial.name}`} onClose={onClose}
      footer={<><button type="button" style={secondary} onClick={onClose}>Cancelar</button><button type="button" style={primary} disabled={busy || !d.name.trim()} onClick={() => void save()}>Salvar</button></>}>
      <Field title="Nome"><input style={field} value={d.name} onChange={e => set({ name: e.target.value })} /></Field>
      <Field title="Função"><input style={field} value={d.role_title} onChange={e => set({ role_title: e.target.value })} /></Field>
      <Field title="Descrição (vira a orientação inicial)"><textarea style={textarea} rows={4} maxLength={4000} value={d.description} onChange={e => set({ description: e.target.value })} /></Field>
      <Field title="Link da foto"><input style={field} value={d.photo_url || ''} onChange={e => set({ photo_url: e.target.value || null })} /></Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Field title="Área"><Select value={d.area} onChange={e => set({ area: e.target.value as any })}><option value="comercial">Comercial</option><option value="pos_venda">Pós-venda</option></Select></Field>
        <Field title="Disponível"><label style={{ display: 'flex', gap: 8, alignItems: 'center', height: 36 }}><input type="checkbox" checked={d.active} onChange={e => set({ active: e.target.checked })} /> Sim</label></Field>
      </div>
    </Dialog>
  );
};

export const PlatformRequests: React.FC<{ onOpenAccount?: (id: string) => void; templatesOnly?: boolean }> = ({ onOpenAccount, templatesOnly }) => {
  const [tab, setTab] = useState<'queue' | 'templates'>(templatesOnly ? 'templates' : 'queue');
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [reqs, setReqs] = useState<PlatformRequest[] | null>(null);
  const [tpls, setTpls] = useState<AvatarTemplate[] | null>(null);
  const [openReq, setOpenReq] = useState<PlatformRequest | null>(null);
  const [editing, setEditing] = useState<{ t: AvatarTemplate; isNew: boolean } | null>(null);

  const load = useCallback(async () => {
    try { const [r, t] = await Promise.all([avatarService.requests(), avatarService.templates()]); setReqs(r); setTpls(t); }
    catch (e: any) { toast.error(e.message); setReqs(s => s || []); setTpls(s => s || []); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!reqs || !tpls) return <div style={muted}><Loader2 size={16} className="spin" /></div>;

  const openCount = reqs.filter(r => r.status === 'aberto' || r.status === 'em_andamento').length;
  const shown = filter === 'open' ? reqs.filter(r => r.status === 'aberto' || r.status === 'em_andamento') : reqs;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!templatesOnly && <Tabs value={tab} onChange={id => setTab(id as 'queue' | 'templates')} tabs={[{ id: 'queue', label: `Fila (${openCount} em aberto)` }, { id: 'templates', label: 'Avatares padrão' }]} />}
      {templatesOnly && <div style={muted}>Catálogo de avatares do F5: o que aparece para os clientes pedirem a implementação. Os pedidos chegam no Suporte (#IMP).</div>}
      {tab === 'queue' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Tabs value={filter} onChange={id => setFilter(id as 'open' | 'all')} tabs={[{ id: 'open', label: 'Em aberto' }, { id: 'all', label: 'Todas' }]} />
          <div style={card}>
            <Table head={['Quando', 'Conta', 'Tipo', 'Pedido', 'Situação', '']} empty="Nenhuma solicitação."
              rows={shown.map(r => [
                dateTime(r.created_at), <b key="a">{r.account_name || '—'}</b>, REQUEST_KIND[r.kind], r.title,
                <Pill key="s" color={TONE[r.status]}>{REQUEST_STATUS[r.status]}</Pill>,
                <button key="b" type="button" style={secondary} onClick={() => setOpenReq(r)}>Abrir</button>,
              ])} />
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div><button type="button" style={primary} onClick={() => setEditing({ t: EMPTY, isNew: true })}><Plus size={15} /> Novo avatar padrão</button></div>
          <div style={card}>
            <Table head={['Avatar', 'Função', 'Área', 'Situação', '']} empty="Nenhum avatar padrão cadastrado."
              rows={tpls.map(t => [
                <b key="n">{t.name}</b>, t.role_title || '—', t.area === 'pos_venda' ? 'Pós-venda' : 'Comercial',
                <Pill key="p" color={t.active ? GREEN : '#6B7280'}>{t.active ? 'Disponível' : 'Oculto'}</Pill>,
                <div key="b" style={{ display: 'flex', gap: 6 }}>
                  <button type="button" style={secondary} onClick={() => setEditing({ t, isNew: false })}><Pencil size={14} /> Editar</button>
                  <button type="button" style={secondary} aria-label={`Apagar ${t.name}`} onClick={() => { if (window.confirm(`Apagar "${t.name}"? Os avatares já adicionados às contas continuam.`)) void avatarService.deleteTemplate(t.id).then(load).catch(e => toast.error(e.message)); }}><Trash2 size={14} /></button>
                </div>,
              ])} />
          </div>
        </div>
      )}
      {openReq && <RequestWindow req={openReq} onClose={() => setOpenReq(null)} onSaved={() => { setOpenReq(null); void load(); }} onOpenAccount={onOpenAccount ? (id) => { setOpenReq(null); onOpenAccount(id); } : undefined} />}
      {editing && <TemplateWindow initial={editing.t} isNew={editing.isNew} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
};
