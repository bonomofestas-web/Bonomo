// Gestão: configurar o avatar pedido, NA conta do cliente (asAccount). Tudo fica gravado com o master_id do cliente:
// a chave, o webhook e a credencial de IA nunca vão para a conta da Gestão (trava no banco: f5_guard_agent_owner).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, Check, KeyRound, Loader2, PlugZap, Rocket, Server, Settings2, Undo2, Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { ImageUploadField } from '../ImageUploadField';
import { AgentFunnelPicker } from '../aiAgents/AgentFunnelPicker';
import { KeyRevealModal } from '../AdminAiAgentsPanel';
import { agentService, asAccount, SCOPE_LABELS, type AiAgent, type AiProvider } from '../../../services/agentService';
import { avatarService } from '../../../services/avatarService';
import { platformSupportService, type SupportAvatar } from '../../../services/platformSupportService';
import { card, label, muted, primary, secondary } from './platformUi';

const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, var(--adm-bg-card))', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit' };
const step = (n: number, title: string, done: boolean, icon: React.ReactNode) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>
    <span style={{ width: 24, height: 24, borderRadius: 999, display: 'grid', placeItems: 'center', fontSize: '0.72rem', background: done ? '#10B981' : 'var(--adm-border)', color: done ? '#fff' : 'var(--adm-text-title)' }}>{done ? <Check size={13} /> : n}</span>
    {icon}{title}
  </div>
);
const PROVIDERS: Record<AiProvider, string> = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI (ChatGPT)', google: 'Google (Gemini)' };

export const AvatarSetupPanel: React.FC<{ avatar: SupportAvatar; masterId: string; ticketId: string; onChanged: () => void }> = ({ avatar, masterId, ticketId, onChanged }) => {
  const [agent, setAgent] = useState<AiAgent | null>(null);
  const [structure, setStructure] = useState<{ venues: Array<{ id: string; name: string }>; funnels: Array<{ id: string; name: string; venue_id: string | null; is_post_sale: boolean | null }> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [venueId, setVenueId] = useState(avatar.venue_id || '');
  const [funnelIds, setFunnelIds] = useState<string[]>([]);
  const [hookUrl, setHookUrl] = useState('');
  const [cred, setCred] = useState({ provider: 'anthropic' as AiProvider, model: '', apiKey: '' });
  const [prompt, setPrompt] = useState({ instructions: '', companyInfo: '' });
  const [revealed, setRevealed] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!avatar.agent_id) return;
    try {
      const [list, st] = await asAccount(masterId, () => Promise.all([agentService.list(), agentService.accountStructure()]));
      const a = list.agents.find(x => x.id === avatar.agent_id) || null;
      setAgent(a); setStructure(st);
      if (a) {
        const ids = a.agent_funnel_ids?.length ? a.agent_funnel_ids : a.agent_funnel_id ? [a.agent_funnel_id] : [];
        setFunnelIds(ids);
        setHookUrl(a.webhook?.url || '');
        setPrompt({ instructions: a.agent_config.instructions || '', companyInfo: a.agent_config.company_info || '' });
        const fv = st.funnels.find(f => f.id === ids[0])?.venue_id;
        if (fv) setVenueId(fv);
      }
    } catch (e: any) { toast.error(e.message || 'Não foi possível carregar o avatar na conta.'); }
  }, [avatar.agent_id, masterId]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string, note?: string) => {
    setBusy(true);
    try {
      await fn();
      if (note) await platformSupportService.note(ticketId, note).catch(() => undefined);
      toast.success(ok); await load(); onChanged();
    } catch (e: any) { toast.error(e.message || 'Não foi possível concluir.'); } finally { setBusy(false); }
  };
  const inAccount = <T,>(fn: () => Promise<T>) => asAccount(masterId, fn);

  const area = agent?.role || avatar.area || 'comercial';
  const funnelOptions = useMemo(() => (structure?.funnels || [])
    .filter(f => Boolean(f.is_post_sale) === (area === 'pos_venda') && (!venueId || f.venue_id === venueId))
    .map(f => ({ id: f.id, name: f.name })), [structure, area, venueId]);
  const isInternal = agent?.agent_config.mode === 'internal';
  const activeKeys = (agent?.keys || []).filter(k => !k.revoked_at);
  const connected = isInternal ? Boolean(agent?.aiCredential) : activeKeys.length > 0 && Boolean(agent?.webhook);
  const savedFunnels = agent ? (agent.agent_funnel_ids?.length ? agent.agent_funnel_ids : agent.agent_funnel_id ? [agent.agent_funnel_id] : []) : [];
  const placed = savedFunnels.length > 0;

  // Passo 1: criar na conta (desligado). A etapa vira "Em configuração" e o cliente é avisado.
  if (!avatar.agent_id) {
    return (
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {step(1, 'Criar o avatar na conta do cliente', false, <Bot size={15} />)}
        <p style={{ ...muted, margin: 0 }}>Cria {avatar.name} desligado, no setor e no negócio pedidos. A etapa passa para "Em configuração" e o cliente recebe o aviso por e-mail, WhatsApp e Suporte.</p>
        <button type="button" style={{ ...primary, alignSelf: 'flex-start' }} disabled={busy}
          onClick={() => void run(async () => { await avatarService.provision(avatar.id); await avatarService.notifyReady(avatar.id, 'em_configuracao').catch(() => false); }, 'Avatar criado na conta. Cliente avisado.', 'Avatar criado na conta do cliente.')}>
          {busy ? <Loader2 size={14} className="spin" /> : <Bot size={14} />} Criar na conta e começar a configurar
        </button>
      </div>
    );
  }
  if (!agent || !structure) return <div style={card}><Loader2 size={16} className="spin" /></div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {revealed && <KeyRevealModal apiKey={revealed} mcpUrl={`${window.location.origin}/api/mcp`} onClose={() => setRevealed(null)} />}

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {step(2, 'Dados e onde atua', placed, <Settings2 size={15} />)}
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <ImageUploadField label="Foto" value={agent.avatar_url || ''} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="64px"
            onChange={v => { if (/^(https?:\/\/|\/)/.test(v) || !v) void run(() => inAccount(() => agentService.update({ agentId: agent.id, avatarUrl: v })), 'Foto atualizada.'); }} />
          <div style={{ flex: 1, minWidth: 220, display: 'grid', gap: 8 }}>
            <div><span style={label}>Setor</span><div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{area === 'pos_venda' ? 'Pós-venda' : 'Comercial'}{avatar.area && avatar.area !== area ? ` (cliente pediu ${avatar.area === 'pos_venda' ? 'Pós-venda' : 'Comercial'})` : ''}</div></div>
            <div><span style={label}>Negócio</span>
              <Select value={venueId} style={input} disabled={agent.active} onChange={e => { setVenueId(e.target.value); setFunnelIds([]); }}>
                <option value="">Escolha o negócio</option>
                {structure.venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </div>
          </div>
        </div>
        <div><span style={label}>Funis ({area === 'pos_venda' ? 'Pós-venda' : 'Comercial'})</span>
          <AgentFunnelPicker options={funnelOptions} value={funnelIds} onChange={setFunnelIds} />
        </div>
        <button type="button" style={{ ...primary, alignSelf: 'flex-start' }} disabled={busy || !funnelIds.length}
          onClick={() => void run(() => inAccount(() => agentService.update({ agentId: agent.id, funnelIds })), 'Funis salvos.', `Funis definidos: ${funnelIds.map(id => structure.funnels.find(f => f.id === id)?.name || id).join(', ')}.`)}>
          Salvar onde atua
        </button>
      </div>

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {step(3, 'Conexão', connected, <PlugZap size={15} />)}
        <div style={{ display: 'inline-flex', gap: 4, padding: 3, borderRadius: 10, border: '1px solid var(--adm-border)', alignSelf: 'flex-start' }}>
          {(['external', 'internal'] as const).map(mo => {
            const on = (mo === 'internal') === isInternal;
            return <button key={mo} type="button" disabled={busy || agent.active} onClick={() => { if (!on) void run(() => inAccount(() => agentService.update({ agentId: agent.id, mode: mo })), 'Modo alterado.', `Modo: ${mo === 'internal' ? 'via API (o F5 roda)' : 'via saída (ferramenta externa)'}.`); }}
              style={{ ...secondary, border: 'none', background: on ? 'var(--adm-accent)' : 'transparent', color: on ? '#fff' : 'var(--adm-text-title)' }}>
              {mo === 'external' ? <><PlugZap size={13} /> Via saída</> : <><Server size={13} /> Via API</>}
            </button>;
          })}
        </div>

        {!isInternal ? (<>
          <div style={{ ...label, display: 'flex', alignItems: 'center', gap: 6 }}><KeyRound size={13} /> Chave do F5 ({activeKeys.length} ativa{activeKeys.length === 1 ? '' : 's'})</div>
          {activeKeys.map(k => <div key={k.id} style={muted}><code>{k.key_prefix}...</code> · {k.name} · {k.scopes.length} permissões</div>)}
          <button type="button" style={{ ...secondary, alignSelf: 'flex-start' }} disabled={busy}
            onClick={() => void run(async () => { const r = await inAccount(() => agentService.createKey({ agentId: agent.id, name: 'Configuração F5', scopes: Object.keys(SCOPE_LABELS) })); setRevealed(r.key); }, 'Chave gerada: copie agora, ela aparece uma única vez.', 'Chave do F5 gerada para a conexão.')}>
            <KeyRound size={13} /> Gerar chave do F5
          </button>
          <div style={{ ...label, display: 'flex', alignItems: 'center', gap: 6 }}><Webhook size={13} /> Aviso de mensagem (webhook)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input style={{ ...input, flex: 1, minWidth: 240 }} placeholder="https://..." value={hookUrl} onChange={e => setHookUrl(e.target.value)} />
            <button type="button" style={secondary} disabled={busy || hookUrl.trim().length < 12}
              onClick={() => void run(async () => { const r = await inAccount(() => agentService.saveWebhook({ agentId: agent.id, url: hookUrl.trim() })); if (r.secret) setSecret(r.secret); }, 'Webhook salvo.', `Webhook configurado: ${hookUrl.trim()}.`)}>
              Salvar
            </button>
            {agent.webhook && <button type="button" style={secondary} disabled={busy}
              onClick={() => void run(async () => { const r = await inAccount(() => agentService.testWebhook(agent.id)); if (!r.ok) throw new Error(r.error || `Teste falhou (HTTP ${r.status}).`); }, 'Teste entregue.', 'Teste do webhook entregue.')}>Testar</button>}
          </div>
          {secret && <div style={{ ...muted, padding: 10, borderRadius: 10, border: '1px solid var(--adm-border)' }}>Segredo do webhook (aparece uma vez): <code style={{ wordBreak: 'break-all' }}>{secret}</code></div>}
          {agent.webhook && <div style={muted}>Última entrega: {agent.webhook.last_status || 'nenhuma'}{agent.webhook.last_error ? ` · ${agent.webhook.last_error}` : ''}</div>}
        </>) : (<>
          <div><span style={label}>Instruções de atendimento</span><textarea style={{ ...input, minHeight: 100 }} value={prompt.instructions} onChange={e => setPrompt(p => ({ ...p, instructions: e.target.value }))} /></div>
          <div><span style={label}>Informações da empresa</span><textarea style={{ ...input, minHeight: 80 }} value={prompt.companyInfo} onChange={e => setPrompt(p => ({ ...p, companyInfo: e.target.value }))} /></div>
          <button type="button" style={{ ...secondary, alignSelf: 'flex-start' }} disabled={busy}
            onClick={() => void run(() => inAccount(() => agentService.update({ agentId: agent.id, instructions: prompt.instructions, companyInfo: prompt.companyInfo })), 'Instruções salvas.', 'Instruções e informações da empresa atualizadas.')}>Salvar instruções</button>
          <div style={muted}>{agent.aiCredential ? `Chave de IA: ${PROVIDERS[agent.aiCredential.provider]} · termina em ${agent.aiCredential.key_last4}` : 'Nenhuma chave de IA cadastrada.'}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
            <Select value={cred.provider} style={input} onChange={e => setCred(c => ({ ...c, provider: e.target.value as AiProvider }))}>
              {(Object.keys(PROVIDERS) as AiProvider[]).map(p => <option key={p} value={p}>{PROVIDERS[p]}</option>)}
            </Select>
            <input style={input} placeholder="Modelo (opcional)" value={cred.model} onChange={e => setCred(c => ({ ...c, model: e.target.value }))} />
            <input style={input} type="password" autoComplete="off" placeholder="Chave da API do provedor" value={cred.apiKey} onChange={e => setCred(c => ({ ...c, apiKey: e.target.value }))} />
            <button type="button" style={secondary} disabled={busy || cred.apiKey.trim().length < 20}
              onClick={() => void run(async () => { await inAccount(() => agentService.saveAiCredential({ agentId: agent.id, provider: cred.provider, model: cred.model, apiKey: cred.apiKey.trim() })); setCred(c => ({ ...c, apiKey: '' })); }, 'Chave de IA salva criptografada.', 'Chave de IA cadastrada.')}>Salvar chave</button>
          </div>
        </>)}
      </div>

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {step(4, 'Enviar para treinamento', avatar.status === 'configurado', <Rocket size={15} />)}
        {avatar.status !== 'configurado' ? (<>
          <p style={{ ...muted, margin: 0 }}>Quando estiver tudo pronto: a etapa passa para "Em treinamento", o avatar manda a primeira mensagem ao cliente nas Mensagens e o cliente recebe o aviso por e-mail, WhatsApp e Suporte.</p>
          <button type="button" style={{ ...primary, alignSelf: 'flex-start' }} disabled={busy || !placed || !connected}
            onClick={() => void run(async () => { await avatarService.setStatus(avatar.id, 'configurado', null); await avatarService.notifyReady(avatar.id, 'configurado').catch(() => false); }, 'Enviado para treinamento. Cliente avisado.', 'Avatar enviado para treinamento.')}>
            <Rocket size={14} /> Enviar para treinamento
          </button>
          {(!placed || !connected) && <span style={muted}>Falta: {[!placed && 'escolher os funis', !connected && (isInternal ? 'cadastrar a chave de IA' : 'gerar a chave e salvar o webhook')].filter(Boolean).join(' e ')}.</span>}
        </>) : (<>
          <p style={{ ...muted, margin: 0 }}>{avatar.released_at ? 'O cliente terminou o treinamento e liberou o avatar.' : 'Aguardando o cliente concluir o treinamento pelas Mensagens e liberar o avatar.'}</p>
          {!avatar.released_at && <button type="button" style={{ ...secondary, alignSelf: 'flex-start' }} disabled={busy}
            onClick={() => void run(() => avatarService.setStatus(avatar.id, 'em_configuracao', null), 'Voltou para configuração.', 'Avatar voltou para configuração (saiu do treinamento).')}>
            <Undo2 size={14} /> Voltar para configuração
          </button>}
        </>)}
      </div>
    </div>
  );
};
