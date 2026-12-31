// Ficha da conta > Avatares: avatares padrão adicionados, pedidos personalizados, situação e criação do avatar na conta.
import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Loader2, Plus, Settings2, X } from 'lucide-react';
import { agentService, asAccount, type AiAgent } from '../../../services/agentService';
import { AccountAvatarConfig } from './AccountAvatarConfig';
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
  const [agents, setAgents] = useState<AiAgent[]>([]);
  const [configId, setConfigId] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [d, t] = await Promise.all([avatarService.accountAvatars(accountId), avatarService.templates()]); setData(d); setTpls(t.filter(x => x.active));
      const l = await asAccount(accountId, () => agentService.list()).catch(() => null);
      if (l) setAgents(l.agents.filter(a => a.agent_config.role !== 'summarizer'));
    }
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
            {a.agent_id && <button type="button" style={secondary} onClick={() => setConfigId(a.agent_id)}><Settings2 size={13} /> Configurar</button>}
            {a.agent_id && a.status !== 'configurado' && <button type="button" style={secondary} disabled={busy === a.id} onClick={() => void run(a.id, async () => { await avatarService.setStatus(a.id, 'configurado', null); const mailed = await avatarService.notifyReady(a.id).catch(() => false); toast.info(mailed ? 'O dono foi avisado por e-mail.' : 'O dono verá o aviso na tela do F5 (e-mail não enviado: Resend não configurado ou sem e-mail).'); }, 'Marcado como configurado.')}>Marcar configurado</button>}
            {a.status === 'configurado' && <button type="button" style={secondary} disabled={busy === a.id} onClick={() => void run(a.id, () => avatarService.setStatus(a.id, 'em_configuracao', null), 'Voltou para em configuração.')}>Reabrir</button>}
          </div>,
        ])} />
      <div style={{ ...muted, marginTop: 8 }}>Criar na conta cadastra o avatar desligado. A conexão (webhook, API, chave) é configurada na tela de Avatares da própria conta; depois marque como configurado para o cliente poder ligar.</div>
      <div style={{ marginTop: 16 }}>
        <div style={{ ...label, marginBottom: 8 }}>Todos os avatares da conta ({agents.length})</div>
        {agents.length === 0 && <div style={muted}>Nenhum avatar criado nesta conta.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {agents.map(a => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, border: '1px solid var(--adm-border)' }}>
              {a.avatar_url ? <img src={a.avatar_url} alt="" style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }} /> : <span style={{ width: 36, height: 36, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(124,58,237,.14)', color: '#7C3AED' }}><Bot size={16} /></span>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>{a.name}</div>
                <div style={muted}>{a.active ? 'Ativo' : 'Pausado'} · {a.role === 'pos_venda' ? 'Pós-venda' : 'Comercial'}</div>
              </div>
              <button type="button" style={secondary} onClick={() => setConfigId(a.id)}><Settings2 size={13} /> Configurar</button>
            </div>
          ))}
        </div>
      </div>
      {configId && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(8,6,16,.55)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div style={{ width: 'min(980px, 100%)', maxHeight: '92vh', overflow: 'auto', overscrollBehavior: 'contain', background: 'var(--adm-bg-app, var(--adm-bg-card))', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <b style={{ flex: 1, color: 'var(--adm-text-title)' }}>Configurar avatar na conta do cliente</b>
              <button type="button" aria-label="Fechar" style={secondary} onClick={() => { setConfigId(null); void load(); }}><X size={14} /></button>
            </div>
            {/* flexShrink 0: o cartão tem overflow hidden e, sem isso, encolhe em vez de a janela rolar */}
            <div style={{ flexShrink: 0 }}><AccountAvatarConfig masterId={accountId} agentId={configId} /></div>
          </div>
        </div>
      )}
    </div>
  );
};
