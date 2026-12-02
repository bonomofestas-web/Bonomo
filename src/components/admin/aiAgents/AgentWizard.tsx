import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Check, Copy, PlugZap, Server, X, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Select, Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentService, type AgentArea, type AiAgent } from '../../../services/agentService';
import { ImageUploadField } from '../ImageUploadField';
import { refreshAgentStore } from './agentStore';
import { BOT_COLOR, BOT_TINT } from './AgentStatus';
import { AgentGuide } from './AgentGuide';

/**
 * Assistente de criação de agente: um assunto por tela, em linguagem comum.
 * O agente nasce DESLIGADO e só entra em operação no último passo ("Ativar").
 */

const PERMISSIONS: Array<{ scope: string; title: string; help: string; locked?: boolean }> = [
  { scope: 'leads:read', title: 'Ver os clientes do funil', help: 'Obrigatório: sem isso o agente não enxerga ninguém.', locked: true },
  { scope: 'whatsapp:read', title: 'Ler as conversas', help: 'Para entender o que o cliente já disse.' },
  { scope: 'whatsapp:send', title: 'Responder no WhatsApp', help: 'Envia mensagens de verdade para o cliente.' },
  { scope: 'leads:write', title: 'Preencher a ficha e mover de etapa', help: 'Atualiza dados do cliente e anda no funil.' },
  { scope: 'activities:write', title: 'Registrar anotações', help: 'Deixa notas no histórico para a equipe.' },
  { scope: 'tasks:write', title: 'Criar tarefas e pedir ajuda da equipe', help: 'Quando não consegue resolver, cria uma tarefa para uma pessoa.' },
];

const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, background: 'var(--adm-bg-card)' };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.86rem', outline: 'none', fontFamily: 'inherit' };
const label: React.CSSProperties = { fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'block', marginBottom: 4 };
const help: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: '4px 0 0' };
const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer' };
const primary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 16px', borderRadius: 9, fontSize: '0.8rem' };
const code: React.CSSProperties = { ...input, fontFamily: 'monospace', fontSize: '0.72rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0, flex: 1 };

const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success('Copiado.')); };

const STEPS = ['Como funciona', 'Quem é', 'O que pode fazer', 'Limites', 'Conexão', 'Conferir e ativar'];

/** Rascunho salvo neste navegador (nunca guarda chave nem segredo). */
interface Draft { step: number; name: string; area: AgentArea; funnelId: string; scopes: string[]; maxPerHour: number; avatarUrl: string }
const readDraft = (key: string): Draft | null => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };

export const AgentWizard: React.FC<{ onClose: () => void; onDone: () => Promise<void> | void; resume?: AiAgent | null }> = ({ onClose, onDone, resume }) => {
  const { funnels, venues, sources, currentUser } = useAdminState();
  const draftKey = `f5-agent-draft:${currentUser?.id || 'anon'}`;
  const [draft] = useState(() => (resume ? null : readDraft(draftKey)));
  const [step, setStep] = useState(resume ? 4 : draft?.step ?? 0);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(resume?.name ?? draft?.name ?? '');
  const [area, setArea] = useState<AgentArea>(resume?.role ?? draft?.area ?? 'comercial');
  const [funnelId, setFunnelId] = useState(resume?.agent_funnel_id ?? draft?.funnelId ?? '');
  const [scopes, setScopes] = useState<string[]>(resume?.keys.find(k => !k.revoked_at)?.scopes ?? draft?.scopes ?? PERMISSIONS.map(p => p.scope));
  const [maxPerHour, setMaxPerHour] = useState(resume?.agent_config.max_messages_per_hour ?? draft?.maxPerHour ?? 30);
  const [avatarUrl, setAvatarUrl] = useState(resume?.avatar_url ?? draft?.avatarUrl ?? '');
  const [agentId, setAgentId] = useState(resume?.id ?? '');
  const hasOldKey = Boolean(resume?.keys.some(k => !k.revoked_at));

  useEffect(() => {
    if (agentId) { localStorage.removeItem(draftKey); return; }
    if (!name.trim() && !funnelId) return;
    localStorage.setItem(draftKey, JSON.stringify({ step, name, area, funnelId, scopes, maxPerHour, avatarUrl } satisfies Draft));
  }, [agentId, draftKey, step, name, area, funnelId, scopes, maxPerHour, avatarUrl]);

  const discardDraft = () => { localStorage.removeItem(draftKey); setStep(0); setName(''); setFunnelId(''); setAvatarUrl(''); setScopes(PERMISSIONS.map(p => p.scope)); setMaxPerHour(30); onClose(); };
  const [apiKey, setApiKey] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [hookSecret, setHookSecret] = useState('');
  const [hookTest, setHookTest] = useState<'none' | 'ok' | 'fail'>('none');

  const options = useMemo(() => funnels.filter(f => Boolean(f.isPostSale) === (area === 'pos_venda')), [funnels, area]);
  const funnel = funnels.find(f => f.id === funnelId);
  const hasNumber = Boolean((sources as any[]).some(s => s.type === 'whatsapp_api' && s.funnelId === funnelId));
  const mcpUrl = `${window.location.origin}/api/mcp`;
  const command = `claude mcp add --transport http f5 ${mcpUrl} --header "Authorization: Bearer ${apiKey}"`;

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e: any) { toast.error(e.message || 'Não foi possível concluir.'); } finally { setBusy(false); }
  };

  /** Ao sair do passo "Limites": cria o agente (desligado) e a chave de acesso. */
  const prepare = () => guard(async () => {
    if (!agentId) {
      const created = await agentService.create({ name: name.trim(), area, funnelId, maxMessagesPerHour: maxPerHour, mode: 'external', active: false, avatarUrl: avatarUrl || undefined });
      setAgentId(created.id);
      const key = await agentService.createKey({ agentId: created.id, name: 'Conexão principal', scopes });
      setApiKey(key.key);
      await onDone();
    }
    setStep(4);
  });

  /** Ao retomar um agente: a chave antiga não pode ser mostrada de novo, então gera outra e revoga as anteriores. */
  const newKey = () => guard(async () => {
    for (const k of resume?.keys.filter(x => !x.revoked_at) || []) await agentService.revokeKey(k.id);
    const key = await agentService.createKey({ agentId, name: 'Conexão principal', scopes });
    setApiKey(key.key);
    await onDone();
  });

  const saveHook = () => guard(async () => {
    const r = await agentService.saveWebhook({ agentId, url: hookUrl.trim() });
    if (r.secret) setHookSecret(r.secret);
    setHookTest('none');
    toast.success('Endereço salvo.');
  });
  const testHook = () => guard(async () => {
    const r = await agentService.testWebhook(agentId);
    setHookTest(r.ok ? 'ok' : 'fail');
    if (r.ok) toast.success('O seu agente respondeu ao teste.'); else toast.error(r.error || 'O endereço não respondeu ao teste.');
  });
  const activate = () => guard(async () => {
    await agentService.update({ agentId, active: true });
    await refreshAgentStore();
    await onDone();
    toast.success(`${name} está em operação.`);
    onClose();
  });

  const canNext = step === 0 ? true : step === 1 ? Boolean(name.trim() && funnelId) : step === 2 ? scopes.length > 0 : true;

  const checks = [
    { ok: Boolean(apiKey) || hasOldKey, text: 'Chave de acesso criada' },
    { ok: hasNumber, text: 'O funil tem um número de WhatsApp ligado', warn: 'Sem número no funil, o agente não consegue responder.' },
    { ok: hookTest === 'ok', text: 'Aviso de mensagem testado', warn: 'Sem o aviso, a sua ferramenta precisa consultar o F5 por conta própria.' },
  ];

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.55)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(680px, 100%)', maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={18} color={BOT_COLOR} />
            <strong style={{ flex: 1, color: 'var(--adm-text-title)' }}>Novo agente · passo {step + 1} de {STEPS.length}: {STEPS[step]}</strong>
            <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
          </div>
          <div style={{ display: 'flex', gap: 4, marginTop: 10 }}>
            {STEPS.map((s, i) => <div key={s} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= step ? BOT_COLOR : 'var(--adm-border)' }} />)}
          </div>
        </div>

        <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {step === 0 && (
            <>
              <p style={{ ...help, margin: 0, fontSize: '0.82rem' }}>De onde vem a inteligência do seu agente?</p>
              <div style={{ ...box, border: `2px solid ${BOT_COLOR}`, background: BOT_TINT, display: 'flex', gap: 12 }}>
                <PlugZap size={22} color={BOT_COLOR} />
                <div>
                  <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>Conectar uma ferramenta que eu já tenho</strong>
                  <p style={help}>A conversa é configurada na sua ferramenta (ex.: OpenBot). O F5 entrega uma chave e avisa quando chega mensagem. Tenha em mãos: acesso à ferramenta.</p>
                </div>
              </div>
              <div style={{ ...box, display: 'flex', gap: 12, opacity: 0.55 }}>
                <Server size={22} color="var(--adm-text-muted)" />
                <div>
                  <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>O F5 roda o agente (ChatGPT, Claude ou Gemini)</strong>
                  <p style={help}>O texto de atendimento e as informações ficam aqui no F5. Ainda não disponível.</p>
                </div>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <ImageUploadField label="Foto do agente (opcional)" value={avatarUrl} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="84px"
                onChange={v => { if (/^(https?:\/\/|\/)/.test(v) || !v) setAvatarUrl(v); }} />
              <div>
                <span style={label}>Nome do agente</span>
                <input style={input} value={name} maxLength={80} placeholder="Ex.: Rafaela" onChange={e => setName(e.target.value)} />
                <p style={help}>É o nome que a equipe vê nos cards e no histórico.</p>
              </div>
              <div>
                <span style={label}>Onde ele trabalha</span>
                <Select value={area} style={input} onChange={e => { setArea(e.target.value as AgentArea); setFunnelId(''); }}>
                  <option value="comercial">Comercial (vendas)</option>
                  <option value="pos_venda">Pós-venda (clientes com contrato)</option>
                </Select>
              </div>
              <div>
                <span style={label}>Em qual funil</span>
                <Select value={funnelId} placeholder="Escolha um funil" style={input} onChange={e => setFunnelId(e.target.value)}>
                  {options.map(f => <option key={f.id} value={f.id}>{f.name}{venues.find(v => v.id === f.venueId) ? ` · ${venues.find(v => v.id === f.venueId)!.name}` : ''}</option>)}
                </Select>
                <p style={help}>Cada agente cuida de um único funil. Com dois agentes no mesmo funil, os clientes novos são divididos entre eles, e cada cliente fica sempre com o mesmo.</p>
              </div>
            </>
          )}

          {step === 2 && PERMISSIONS.map(p => (
            <div key={p.scope} style={{ ...box, display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1 }}>
                <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{p.title}</strong>
                <p style={help}>{p.help}</p>
              </div>
              <Switch checked={scopes.includes(p.scope)} disabled={p.locked || Boolean(agentId)} onChange={e => setScopes(prev => (e.target.checked ? [...prev, p.scope] : prev.filter(x => x !== p.scope)))} />
            </div>
          ))}

          {step === 3 && (
            <>
              <div>
                <span style={label}>No máximo quantas mensagens por hora</span>
                <input style={{ ...input, maxWidth: 160 }} type="number" min={1} max={500} value={maxPerHour} disabled={Boolean(agentId)} onChange={e => setMaxPerHour(Number(e.target.value))} />
                <p style={help}>Protege o número de WhatsApp. 30 é um bom começo.</p>
              </div>
              <div style={{ ...box, fontSize: '0.76rem', color: 'var(--adm-text-title)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong>Regras que valem para todo agente</strong>
                <span>Atende uma pessoa por vez; os outros clientes esperam na fila dele.</span>
                <span>Se alguém da equipe responder ou trabalhar no cliente, o agente para. Só volta quando clicarem em "Reativar agente".</span>
                <span>Quando não consegue resolver, cria uma tarefa para a equipe, sem dizer ao cliente que vai chamar alguém.</span>
                <span>Se não responder em 2 minutos, o cliente passa para a equipe.</span>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div style={{ ...box, borderColor: '#D97706' }}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>1. Entregue esta chave à sua ferramenta</strong>
                {!apiKey && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <span style={{ ...help, flex: 1, margin: 0 }}>{hasOldKey ? 'A chave já foi mostrada uma vez e não pode ser exibida de novo. Se não guardou, gere outra.' : 'Ainda não há chave.'}</span>
                    <button type="button" style={ghost} disabled={busy} onClick={newKey}>Gerar nova chave</button>
                  </div>
                )}
                <p style={help}>Ela aparece só agora. Se perder, gere outra depois na ficha do agente.</p>
                {apiKey && <><div style={{ display: 'flex', gap: 8, marginTop: 8 }}><pre style={code}>{apiKey}</pre><button type="button" style={ghost} onClick={() => copy(apiKey)}><Copy size={13} /> Copiar</button></div>
                <p style={help}>Se a ferramenta pedir um comando de conexão (MCP):</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}><pre style={code}>{command}</pre><button type="button" style={ghost} onClick={() => copy(command)}><Copy size={13} /></button></div></>}
              </div>
              <div style={box}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>2. Para ela ser avisada quando chegar mensagem (recomendado)</strong>
                <p style={help}>Peça à ferramenta o endereço (https) para receber avisos e cole aqui.</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <input style={{ ...input, flex: 1, minWidth: 240 }} placeholder="https://..." value={hookUrl} maxLength={500} onChange={e => setHookUrl(e.target.value)} />
                  <button type="button" style={ghost} disabled={busy || hookUrl.trim().length < 12} onClick={saveHook}>Salvar</button>
                  <button type="button" style={ghost} disabled={busy || !hookUrl.trim()} onClick={testHook}>Enviar teste</button>
                </div>
                {hookSecret && (
                  <>
                    <p style={{ ...help, fontWeight: 800, color: '#D97706' }}>Entregue também este segredo à ferramenta (aparece só agora):</p>
                    <div style={{ display: 'flex', gap: 8 }}><pre style={code}>{hookSecret}</pre><button type="button" style={ghost} onClick={() => copy(hookSecret)}><Copy size={13} /> Copiar</button></div>
                  </>
                )}
              </div>
            </>
          )}

          {step === 4 && (
            <div style={box}><AgentGuide name={name} area={area} funnel={funnel?.name || ''} instructions={resume?.agent_config.instructions} /></div>
          )}

          {step === 5 && (
            <>
              {checks.map(c => (
                <div key={c.text} style={{ ...box, display: 'flex', gap: 10, alignItems: 'flex-start', borderColor: c.ok ? '#10B981' : '#D97706' }}>
                  {c.ok ? <Check size={18} color="#10B981" /> : <AlertTriangle size={18} color="#D97706" />}
                  <div>
                    <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{c.text}</strong>
                    {!c.ok && c.warn && <p style={help}>{c.warn}</p>}
                  </div>
                </div>
              ))}
              <p style={{ ...help, fontSize: '0.78rem' }}>
                Ao ativar, {name || 'o agente'} passa a atender o funil {funnel?.name || ''}: os clientes sem conversa com a equipe ficam com ele; os que alguém já atende continuam com a pessoa.
              </p>
            </>
          )}
        </div>

        <div style={{ padding: 14, borderTop: '1px solid var(--adm-border)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" style={ghost} disabled={busy} onClick={() => (step === 0 || (resume && step === 4) ? onClose() : setStep(step - 1))}><ArrowLeft size={14} /> {step === 0 || (resume && step === 4) ? 'Fechar' : 'Voltar'}</button>
            {!agentId && (name || funnelId) && <button type="button" style={{ ...ghost, border: 'none', color: 'var(--adm-text-muted)' }} onClick={discardDraft}>Descartar rascunho</button>}
          </div>
          {step < 5 ? (
            <button type="button" className="adm-btn-primary" style={primary} disabled={busy || !canNext} onClick={() => (step === 3 ? prepare() : setStep(step + 1))}>
              {step === 3 && !agentId ? 'Criar e conectar' : 'Avançar'} <ArrowRight size={14} />
            </button>
          ) : (
            <button type="button" className="adm-btn-primary" style={primary} disabled={busy || !(apiKey || hasOldKey)} onClick={activate}><Check size={14} /> Ativar agente</button>
          )}
        </div>
      </div>
    </div>
  );
};
