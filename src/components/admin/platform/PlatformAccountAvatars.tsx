// Ficha da conta > Avatares: avatares padrão adicionados, pedidos personalizados, situação e criação do avatar na conta.
import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { AVATAR_STATUS, avatarService, type AccountAvatar, type AvatarStatus, type AvatarTemplate } from '../../../services/avatarService';
import { AMBER, GREEN, Pill, Table, card, label, muted, primary, secondary } from './platformUi';

const TONE: Record<AvatarStatus, string> = { pendente: AMBER, em_configuracao: '#3B82F6', configurado: GREEN };

export const PlatformAccountAvatars: React.FC<{ accountId: string }> = ({ accountId }) => {
  const [data, setData] = useState<{ custom_limit: number | null; items: AccountAvatar[] } | null>(null);
  const [tpls, setTpls] = useState<AvatarTemplate[]>([]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const [d, t] = await Promise.all([avatarService.accountAvatars(accountId), avatarService.templates()]); setData(d); setTpls(t.filter(x => x.active)); }
    catch (e: any) { toast.error(e.message); setData(s => s || { custom_limit: null, items: [] }); }
  }, [accountId]);
  useEffect(() => { void load(); }, [load]);
  if (!data) return <div style={muted}><Loader2 size={16} className="spin" /></div>;

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast.success(ok); await load(); } catch (e: any) { toast.error(e.message); }
    setBusy(null);
  };
  const free = tpls.filter(t => !data.items.some(i => i.template_id === t.id));
  const custom = data.items.filter(i => i.is_custom).length;

  return (
    <div style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <Bot size={16} /><div style={{ ...label, flex: 1 }}>Avatares da conta</div>
        <span style={muted}>Personalizados: {custom} de {data.custom_limit == null ? 'sem limite' : data.custom_limit}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ minWidth: 240 }}>
          <Select value={pick} onChange={e => setPick(e.target.value)} placeholder="Adicionar avatar padrão">
            {free.map(t => <option key={t.id} value={t.id}>{t.name}{t.role_title ? ` - ${t.role_title}` : ''}</option>)}
          </Select>
        </div>
        <button type="button" style={primary} disabled={!pick || busy === 'add'} onClick={() => void run('add', () => avatarService.addTemplate(accountId, pick).then(() => setPick('')), 'Avatar adicionado como pendente.')}><Plus size={14} /> Adicionar</button>
      </div>
      <Table head={['Avatar', 'Tipo', 'Situação', 'Pedido', '']} empty="Nenhum avatar pendente nesta conta. Os que já funcionam continuam na tela de Avatares da conta."
        rows={data.items.map(a => [
          <b key="n">{a.name}</b>, a.is_custom ? 'Personalizado' : 'Padrão',
          <Pill key="s" color={TONE[a.status]}>{AVATAR_STATUS[a.status]}</Pill>,
          <span key="b" style={{ ...muted, whiteSpace: 'pre-wrap' }}>{a.brief || '—'}</span>,
          <div key="a" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {!a.agent_id && <button type="button" style={secondary} disabled={busy === a.id} onClick={() => void run(a.id, () => avatarService.provision(a.id), 'Avatar criado na conta (desligado). Configure a conexão e marque como configurado.')}>Criar na conta</button>}
            {a.agent_id && a.status !== 'configurado' && <button type="button" style={secondary} disabled={busy === a.id} onClick={() => void run(a.id, async () => { await avatarService.setStatus(a.id, 'configurado', null); const mailed = await avatarService.notifyReady(a.id).catch(() => false); toast.info(mailed ? 'O dono foi avisado por e-mail.' : 'O dono verá o aviso na tela do F5 (e-mail não enviado: Resend não configurado ou sem e-mail).'); }, 'Marcado como configurado.')}>Marcar configurado</button>}
            {a.status === 'configurado' && <button type="button" style={secondary} disabled={busy === a.id} onClick={() => void run(a.id, () => avatarService.setStatus(a.id, 'em_configuracao', null), 'Voltou para em configuração.')}>Reabrir</button>}
          </div>,
        ])} />
      <div style={{ ...muted, marginTop: 8 }}>Criar na conta cadastra o avatar desligado. A conexão (webhook, API, chave) é configurada na tela de Avatares da própria conta; depois marque como configurado para o cliente poder ligar.</div>
    </div>
  );
};
