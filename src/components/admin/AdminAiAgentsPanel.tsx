import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AgentGuide } from './aiAgents/AgentGuide';
import { AgentWizard } from './aiAgents/AgentWizard';
import { AgentOperation } from './aiAgents/AgentOperation';
import { Bot, KeyRound, Copy, Plus, ChevronDown, ChevronRight, ShieldCheck, Activity, Trash2, Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { Select, Checkbox, Switch } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { agentService, SCOPE_LABELS, type AiAgent, type AgentArea, type AiProvider, type AgentAuditItem } from '../../services/agentService';

/**
 * Agentes de IA na tela de Equipe (só Gerência/Diretoria/Master).
 * Cada agente: 1 área (Comercial OU Pós-venda) e exatamente 1 funil. Acesso externo por chave do F5 via MCP (/api/mcp).
 * A chave do F5 aparece uma única vez, no modal logo após gerar. A chave de IA do cliente é enviada ao servidor e
 * nunca volta (só os 4 últimos dígitos).
 */

const AREA_LABEL: Record<AgentArea, string> = { comercial: 'Comercial', pos_venda: 'Pós-venda' };
const PROVIDER_LABEL: Record<AiProvider, string> = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI', google: 'Google (Gemini)' };
const DEFAULT_SCOPES = ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read'];

/** Histórico em frases, para quem não é técnico. */
const ACTIONS: Record<string, string> = {
  whoami: 'Consultou as próprias regras', list_leads: 'Olhou a lista de clientes', get_lead: 'Abriu a ficha', get_conversation: 'Leu a conversa',
  update_lead: 'Preencheu a ficha', move_lead_stage: 'Moveu de etapa', add_note: 'Registrou uma anotação', list_team: 'Consultou a equipe',
  create_task: 'Criou uma tarefa', get_contract: 'Consultou o contrato', send_whatsapp_text: 'Respondeu no WhatsApp', finish_turn: 'Encerrou a vez',
  handoff_to_human: 'Pediu ajuda da equipe', 'webhook.message.received': 'Aviso de mensagem', 'webhook.ping': 'Teste de aviso',
};
const auditPhrase = (i: AgentAuditItem) => `${ACTIONS[i.tool] || i.tool}${i.lead_name ? ` · ${i.lead_name}` : ''}`;

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 16 };
const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.82rem', outline: 'none', fontFamily: 'inherit',
};
const label: React.CSSProperties = { fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: 4, display: 'block' };
const btn: React.CSSProperties = {
  height: 32, padding: '0 12px', borderRadius: 8, fontWeight: 700, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 6,
  background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', cursor: 'pointer', whiteSpace: 'nowrap',
};
// Botão principal: fundo, cor e borda vêm da classe adm-btn-primary (gradiente + texto branco)
const btnPrimary: React.CSSProperties = {
  height: 32, padding: '0 14px', borderRadius: 8, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
};
const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)' };
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');

export const AdminAiAgentsPanel: React.FC = () => {
  const { funnels, venues } = useAdminState();
  const [agents, setAgents] = useState<AiAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [resuming, setResuming] = useState<AiAgent | null>(null);
  const [creating, setCreating] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<string | null>(null);

  const mcpUrl = `${window.location.origin}/api/mcp`;

  const reload = useCallback(async () => {
    try {
      const r = await agentService.list();
      setAgents(r.agents);
      setLoadError(null);
    } catch (e: any) {
      // Erro fica visível na tela (não confundir com "nenhum agente"); os agentes já carregados são mantidos
      setLoadError(e.message || 'Falha ao carregar agentes.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const venueName = useCallback((id?: string) => venues.find(v => v.id === id)?.name || '', [venues]);
  const funnelsFor = useCallback((area: AgentArea) =>
    funnels.filter(f => Boolean(f.isPostSale) === (area === 'pos_venda')), [funnels]);
  const funnelLabel = useCallback((id?: string | null) => {
    const f = funnels.find(x => x.id === id);
    if (!f) return 'Funil indisponível';
    const v = venueName(f.venueId);
    return v ? `${f.name} · ${v}` : f.name;
  }, [funnels, venueName]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={18} /> Agentes de IA
          </h2>
          <p style={{ ...muted, margin: '2px 0 0' }}>Colaboradores de IA com 1 funil e permissões próprias. Conectam por MCP com uma chave do F5.</p>
        </div>
        <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={() => setCreating(true)}>
          <Plus size={14} /> Novo agente de IA
        </button>
      </div>

      {(creating || resuming) && <AgentWizard resume={resuming} onClose={() => { setCreating(false); setResuming(null); void reload(); }} onDone={reload} />}

      {loadError && (
        <div style={{ ...card, borderColor: '#EF4444', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', color: '#EF4444', fontWeight: 700, flex: 1 }}>Não foi possível carregar os agentes: {loadError}</span>
          <button type="button" style={btn} onClick={() => { setLoading(true); void reload(); }}>Tentar de novo</button>
        </div>
      )}

      {loading ? (
        <p style={muted}>Carregando agentes...</p>
      ) : agents.length === 0 ? (
        !loadError && <p style={muted}>Nenhum agente de IA ainda. Clique em "Novo agente de IA" para configurar passo a passo.</p>
      ) : (
        agents.map(a => (
          <AgentCard
            key={a.id}
            agent={a}
            open={openId === a.id}
            onToggle={() => setOpenId(id => (id === a.id ? null : a.id))}
            funnelOptions={funnelsFor(a.role)}
            funnelLabel={funnelLabel}
            onChanged={reload}
            onKeyCreated={setRevealedKey}
            onResume={() => setResuming(a)}
            onWebhookSecret={setRevealedWebhookSecret}
          />
        ))
      )}

      {revealedKey && <KeyRevealModal apiKey={revealedKey} mcpUrl={mcpUrl} onClose={() => setRevealedKey(null)} />}
      {revealedWebhookSecret && <WebhookSecretModal secret={revealedWebhookSecret} onClose={() => setRevealedWebhookSecret(null)} />}
    </div>
  );
};

const AgentCard: React.FC<{
  agent: AiAgent;
  open: boolean;
  onToggle: () => void;
  funnelOptions: Array<{ id: string }>;
  funnelLabel: (id?: string | null) => string;
  onChanged: () => Promise<void>;
  onKeyCreated: (key: string) => void;
  onResume: () => void;
  onWebhookSecret: (secret: string) => void;
}> = ({ agent, open, onToggle, funnelOptions, funnelLabel, onChanged, onKeyCreated, onWebhookSecret, onResume }) => {
  const [edit, setEdit] = useState({ funnelId: agent.agent_funnel_id || '', instructions: agent.agent_config.instructions || '', max: agent.agent_config.max_messages_per_hour || 30 });
  const [scopes, setScopes] = useState<string[]>(DEFAULT_SCOPES);
  const [keyName, setKeyName] = useState('');
  const [cred, setCred] = useState({ provider: 'anthropic' as AiProvider, model: '', apiKey: '' });
  const [audit, setAudit] = useState<AgentAuditItem[] | null>(null);
  const [hookUrl, setHookUrl] = useState(agent.webhook?.url || '');
  const [editingKey, setEditingKey] = useState<{ id: string; scopes: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const activeKeys = useMemo(() => agent.keys.filter(k => !k.revoked_at), [agent.keys]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await onChanged(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={onToggle}>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <div style={{ width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--adm-bg-hover, rgba(127,127,127,0.12))' }}><Bot size={16} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}>
            {agent.name}
            <span style={{ fontSize: '0.64rem', fontWeight: 800, padding: '2px 6px', borderRadius: 6, border: '1px solid var(--adm-border)' }}>IA</span>
            <span style={{ fontSize: '0.64rem', fontWeight: 700, padding: '2px 6px', borderRadius: 6, border: '1px solid var(--adm-border)' }}>{AREA_LABEL[agent.role]}</span>
          </div>
          <div style={muted}>{funnelLabel(agent.agent_funnel_id)} · {activeKeys.length} chave(s) ativa(s)</div>
        </div>
        <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {agent.agent_config.setup_pending && !agent.active && <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onResume}>Continuar configuração</button>}
          <span style={muted}>{agent.active ? 'Ativo' : agent.agent_config.setup_pending ? 'Em configuração' : 'Pausado'}</span>
          <Switch checked={agent.active} disabled={busy} onChange={e => run(() => agentService.update({ agentId: agent.id, active: e.target.checked }))} />
        </div>
      </div>

      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          {/* Configuração */}
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div>
              <span style={label}>Funil ({AREA_LABEL[agent.role]})</span>
              <Select value={edit.funnelId} style={input} onChange={e => setEdit(s => ({ ...s, funnelId: e.target.value }))}>
                {funnelOptions.map(f => <option key={f.id} value={f.id}>{funnelLabel(f.id)}</option>)}
              </Select>
            </div>
            <div>
              <span style={label}>Máx. mensagens WhatsApp por hora</span>
              <input style={input} type="number" min={1} max={500} value={edit.max} onChange={e => setEdit(s => ({ ...s, max: Number(e.target.value) }))} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <span style={label}>Instruções da empresa</span>
              <textarea style={{ ...input, minHeight: 70, resize: 'vertical' }} maxLength={8000} value={edit.instructions} onChange={e => setEdit(s => ({ ...s, instructions: e.target.value }))} />
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" style={btn} disabled={busy}
                onClick={() => run(() => agentService.update({ agentId: agent.id, funnelId: edit.funnelId, instructions: edit.instructions, maxMessagesPerHour: edit.max }), 'Agente atualizado.')}>
                Salvar configuração
              </button>
            </div>
          </section>

          <AgentOperation agentId={agent.id} />

          <AgentGuide name={agent.name} area={agent.role} funnel={funnelLabel(agent.agent_funnel_id)} instructions={agent.agent_config.instructions} />

          {/* Chaves do F5 */}
          <section>
            <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <KeyRound size={14} /> Chaves de API do F5 (MCP)
            </div>
            {agent.keys.length === 0 && <p style={muted}>Nenhuma chave gerada.</p>}
            {agent.keys.map(k => (
              <React.Fragment key={k.id}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--adm-border)', opacity: k.revoked_at ? 0.5 : 1 }}>
                {!k.revoked_at && <button type="button" style={btn} onClick={() => setEditingKey(editingKey?.id === k.id ? null : { id: k.id, scopes: k.scopes })}>Permissões</button>}
                <code style={{ fontSize: '0.76rem' }}>{k.key_prefix}...</code>
                <span style={{ ...muted, flex: 1 }}>{k.name} · último uso: {fmt(k.last_used_at)} · {k.scopes.length} permissões</span>
                {k.revoked_at ? <span style={muted}>Revogada</span> : (
                  <button type="button" style={btn} disabled={busy} onClick={() => run(() => agentService.revokeKey(k.id), 'Chave revogada.')}>
                    <Trash2 size={13} /> Revogar
                  </button>
                )}
              </div>
              {editingKey?.id === k.id && (
                <div style={{ padding: '8px 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>
                  {Object.entries(SCOPE_LABELS).map(([s, l]) => (
                    <Checkbox key={s} size={14} checked={editingKey.scopes.includes(s)} label={<span style={{ fontSize: '0.76rem' }}>{l}</span>}
                      onChange={e => setEditingKey({ id: k.id, scopes: e.target.checked ? [...editingKey.scopes, s] : editingKey.scopes.filter(x => x !== s) })} />
                  ))}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy || editingKey.scopes.length === 0}
                      onClick={() => run(async () => { await agentService.updateKeyScopes(k.id, editingKey.scopes); setEditingKey(null); }, 'Permissões atualizadas. A chave continua a mesma.')}>Salvar permissões</button>
                  </div>
                </div>
              )}
              </React.Fragment>
            ))}
            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>
              {Object.entries(SCOPE_LABELS).map(([s, l]) => (
                <Checkbox key={s} size={14} checked={scopes.includes(s)} label={<span style={{ fontSize: '0.76rem' }}>{l}</span>}
                  onChange={e => setScopes(prev => (e.target.checked ? [...prev, s] : prev.filter(x => x !== s)))} />
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input style={{ ...input, maxWidth: 260 }} placeholder="Nome da chave (ex.: OpenBot)" maxLength={60} value={keyName} onChange={e => setKeyName(e.target.value)} />
              <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy || scopes.length === 0}
                onClick={() => run(async () => {
                  const r = await agentService.createKey({ agentId: agent.id, name: keyName || 'Chave', scopes });
                  setKeyName('');
                  onKeyCreated(r.key);
                })}>
                <KeyRound size={13} /> Gerar chave
              </button>
            </div>
          </section>

          {/* Webhook de mensagem recebida */}
          <section>
            <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <Webhook size={14} /> Webhook de mensagem recebida
            </div>
            <p style={{ ...muted, margin: '0 0 8px' }}>
              Quando chegar mensagem num lead do funil deste agente, o F5 chama esta URL (https) na hora, com assinatura. Só mensagens recebidas disparam.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input style={{ ...input, flex: 1, minWidth: 260 }} placeholder="https://seu-agente.exemplo.com/webhook/f5" maxLength={500} value={hookUrl} onChange={e => setHookUrl(e.target.value)} />
              <button type="button" style={btn} disabled={busy || hookUrl.trim().length < 12}
                onClick={() => run(async () => {
                  const r = await agentService.saveWebhook({ agentId: agent.id, url: hookUrl.trim() });
                  if (r.secret) onWebhookSecret(r.secret);
                }, agent.webhook ? 'URL atualizada.' : 'Webhook cadastrado.')}>
                {agent.webhook ? 'Salvar URL' : 'Cadastrar webhook'}
              </button>
            </div>
            {agent.webhook && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <Switch checked={agent.webhook.enabled} disabled={busy} onChange={e => run(() => agentService.toggleWebhook(agent.id, e.target.checked))} />
                  <span style={muted}>
                    {agent.webhook.enabled ? 'Ativo' : agent.webhook.consecutive_failures >= 5 ? 'Pausado por falhas seguidas' : 'Pausado'}
                    {' · segredo termina em '}{agent.webhook.secret_last4}
                    {' · última entrega: '}{fmt(agent.webhook.last_delivery_at)}{agent.webhook.last_status ? ` (HTTP ${agent.webhook.last_status})` : ''}
                  </span>
                </div>
                {agent.webhook.last_error && <span style={{ ...muted, color: '#EF4444' }}>{agent.webhook.last_error}</span>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                    const r = await agentService.testWebhook(agent.id);
                    if (r.ok) toast.success(`Teste entregue (HTTP ${r.status}).`); else toast.error(r.error || 'O teste não foi entregue.');
                  })}>Enviar teste</button>
                  <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                    const r = await agentService.saveWebhook({ agentId: agent.id, url: agent.webhook!.url, rotateSecret: true });
                    if (r.secret) onWebhookSecret(r.secret);
                  })}>Gerar novo segredo</button>
                  <button type="button" style={btn} disabled={busy} onClick={() => run(async () => { await agentService.deleteWebhook(agent.id); setHookUrl(''); }, 'Webhook removido.')}>
                    <Trash2 size={13} /> Remover
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Chave de IA do cliente */}
          <section>
            <div style={{ fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <ShieldCheck size={14} /> Chave da IA (guardada criptografada)
            </div>
            {agent.aiCredential ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={muted}>{PROVIDER_LABEL[agent.aiCredential.provider]} {agent.aiCredential.model ? `· ${agent.aiCredential.model}` : ''} · termina em {agent.aiCredential.key_last4}</span>
                <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                  const r = await agentService.testAiCredential(agent.id);
                  if (r.ok) toast.success('Chave válida no provedor.'); else toast.error(`O provedor recusou a chave (HTTP ${r.status}).`);
                })}>Testar chave</button>
                <button type="button" style={btn} disabled={busy} onClick={() => run(() => agentService.revokeAiCredential(agent.id), 'Chave de IA removida.')}>
                  <Trash2 size={13} /> Remover
                </button>
              </div>
            ) : <p style={muted}>Nenhuma chave de IA cadastrada. Opcional: usada quando o agente rodar dentro do F5.</p>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginTop: 8 }}>
              <Select value={cred.provider} style={input} onChange={e => setCred(c => ({ ...c, provider: e.target.value as AiProvider }))}>
                {(Object.keys(PROVIDER_LABEL) as AiProvider[]).map(p => <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>)}
              </Select>
              <input style={input} placeholder="Modelo (opcional)" value={cred.model} maxLength={80} onChange={e => setCred(c => ({ ...c, model: e.target.value }))} />
              <input style={input} type="password" autoComplete="off" placeholder="Chave da API do provedor" value={cred.apiKey} onChange={e => setCred(c => ({ ...c, apiKey: e.target.value }))} />
              <button type="button" style={btn} disabled={busy || cred.apiKey.trim().length < 20}
                onClick={() => run(async () => {
                  await agentService.saveAiCredential({ agentId: agent.id, provider: cred.provider, model: cred.model, apiKey: cred.apiKey.trim() });
                  setCred(c => ({ ...c, apiKey: '' }));
                }, 'Chave de IA salva criptografada.')}>
                Salvar chave de IA
              </button>
            </div>
          </section>

          {/* Auditoria */}
          <section>
            <button type="button" style={btn} onClick={async () => {
              if (audit) { setAudit(null); return; }
              try { setAudit((await agentService.audit(agent.id)).items); } catch (e: any) { toast.error(e.message); }
            }}>
              <Activity size={13} /> {audit ? 'Ocultar atividade' : 'Ver atividade do agente'}
            </button>
            {audit && (
              <div style={{ marginTop: 8, maxHeight: 260, overflowY: 'auto' }}>
                {audit.length === 0 && <p style={muted}>Sem atividade.</p>}
                {audit.map((i, idx) => (
                  <div key={idx} style={{ ...muted, padding: '4px 0', borderBottom: '1px solid var(--adm-border)' }}>
                    {fmt(i.created_at)} · <strong>{auditPhrase(i)}</strong>{i.result_status === 'ok' ? '' : ` · não conseguiu: ${i.error || i.result_status}`}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

const KeyRevealModal: React.FC<{ apiKey: string; mcpUrl: string; onClose: () => void }> = ({ apiKey, mcpUrl, onClose }) => {
  const claudeCmd = `claude mcp add --transport http f5 ${mcpUrl} --header "Authorization: Bearer ${apiKey}"`;
  const jsonCfg = JSON.stringify({ mcpServers: { f5: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${apiKey}` } } } }, null, 2);
  const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success('Copiado.')); };
  const block: React.CSSProperties = { ...input, fontFamily: 'monospace', fontSize: '0.74rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ ...card, width: 'min(640px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <KeyRound size={16} /> Chave gerada
        </div>
        <p style={{ ...muted, margin: 0, fontWeight: 700 }}>
          Copie agora. Esta chave não será exibida novamente. Se perder, revogue e gere outra.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{apiKey}</pre>
          <button type="button" style={btn} onClick={() => copy(apiKey)}><Copy size={13} /> Copiar</button>
        </div>
        <span style={label}>Claude Code / IDE</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{claudeCmd}</pre>
          <button type="button" style={btn} onClick={() => copy(claudeCmd)}><Copy size={13} /></button>
        </div>
        <span style={label}>Outros clientes MCP (JSON)</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{jsonCfg}</pre>
          <button type="button" style={btn} onClick={() => copy(jsonCfg)}><Copy size={13} /></button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onClose}>Já copiei, fechar</button>
        </div>
      </div>
    </div>
  );
};

const WebhookSecretModal: React.FC<{ secret: string; onClose: () => void }> = ({ secret, onClose }) => {
  const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success('Copiado.')); };
  const block: React.CSSProperties = { ...input, fontFamily: 'monospace', fontSize: '0.74rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 };
  const verify = `// Node.js: validar a assinatura (padrão Standard Webhooks)
import { createHmac, timingSafeEqual } from 'node:crypto';
function valid(rawBody, headers, secret) {
  const id = headers['webhook-id'], ts = headers['webhook-timestamp'], sig = headers['webhook-signature'];
  if (!id || !ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const exp = createHmac('sha256', key).update(id + '.' + ts + '.' + rawBody).digest('base64');
  return sig.split(' ').some(part => {
    const v = part.replace(/^v1,/, '');
    return v.length === exp.length && timingSafeEqual(Buffer.from(v), Buffer.from(exp));
  });
}`;
  const headersDoc = `content-type: application/json
webhook-id: <delivery_id, único por evento>
webhook-timestamp: <unix em SEGUNDOS>
webhook-signature: v1,<base64(HMAC-SHA256(chave, "<id>.<timestamp>.<corpo>"))>`;
  const payload = `{
  "type": "message.received",
  "delivery_id": "uuid",
  "occurred_at": "2026-12-01T12:00:00Z",
  "agent": { "id": "uuid", "name": "Atendente" },
  "lead": { "id": "uuid", "code": "LEAD-XXXX", "name": "Maria", "stage": "novo", "stage_name": "Novo", "unread_count": 1 },
  "message": { "id": "uuid", "type": "text", "text": "Oi, quero um orçamento", "received_at": "2026-12-01T12:00:00Z" }
}`;
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ ...card, width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Webhook size={16} /> Segredo do webhook
        </div>
        <p style={{ ...muted, margin: 0, fontWeight: 700 }}>Copie agora. Este segredo não será exibido novamente. Se perder, gere um novo.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{secret}</pre>
          <button type="button" style={btn} onClick={() => copy(secret)}><Copy size={13} /> Copiar</button>
        </div>
        <span style={label}>O que o seu agente recebe (POST, JSON)</span>
        <pre style={block}>{payload}</pre>
        <span style={label}>Cabeçalhos enviados</span>
        <pre style={block}>{headersDoc}</pre>
        <span style={label}>Como validar a assinatura (a chave é este segredo sem o "whsec_", decodificado de base64)</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{verify}</pre>
          <button type="button" style={btn} onClick={() => copy(verify)}><Copy size={13} /></button>
        </div>
        <p style={{ ...muted, margin: 0 }}>
          Responda 2xx (202 aceito, 200 duplicado) em até 3 s. Só erro temporário (5xx, 429, falha de rede) tem 1 nova tentativa, com o mesmo webhook-id;
          4xx como 401 não é repetido. O webhook pausa após 5 falhas seguidas. Entrega ao menos uma vez: deduplique por webhook-id.
          Se o seu serviço ficar fora do ar, recupere o que perdeu com a ferramenta list_leads (unread_only).
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onClose}>Já copiei, fechar</button>
        </div>
      </div>
    </div>
  );
};
