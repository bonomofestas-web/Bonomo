import { AgentFunnelPicker } from './AgentFunnelPicker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Check, Copy, PlugZap, Server, X, AlertTriangle, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { Select, Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentService, type AgentArea, type AiAgent, type AiProvider } from '../../../services/agentService';
import { ImageUploadField } from '../ImageUploadField';
import { refreshAgentStore } from './agentStore';
import { BOT_COLOR, BOT_TINT } from './AgentStatus';
import { AgentGuide } from './AgentGuide';

/**
 * Assistente de criação de agente: um assunto por tela, em linguagem comum.
 * - "Via saída" (external): ferramenta do cliente; o F5 entrega chave + aviso de mensagem.
 * - "Via API" (internal): o F5 roda o agente com a chave do provedor; aqui ficam instruções e informações.
 * O agente é gravado no servidor ao sair de "Quem é" e a CADA passo depois disso (avançar, voltar ou fechar):
 * nada do que foi preenchido se perde. Nasce DESLIGADO e só entra em operação em "Ativar".
 */

type Mode = 'external' | 'internal';
type StepId = 'how' | 'who' | 'behave' | 'perms' | 'limits' | 'connect' | 'aikey' | 'review';

const STEPS: Record<Mode, Array<{ id: StepId; title: string }>> = {
  external: [
    { id: 'how', title: 'Como funciona' }, { id: 'who', title: 'Quem é' }, { id: 'perms', title: 'O que pode fazer' },
    { id: 'limits', title: 'Limites' }, { id: 'connect', title: 'Conexão' }, { id: 'review', title: 'Conferir e ativar' },
  ],
  internal: [
    { id: 'how', title: 'Como funciona' }, { id: 'who', title: 'Quem é' }, { id: 'behave', title: 'Como atende' },
    { id: 'perms', title: 'O que pode fazer' }, { id: 'limits', title: 'Limites' }, { id: 'aikey', title: 'Chave da IA' },
    { id: 'review', title: 'Conferir e salvar' },
  ],
};

const PERMISSIONS: Array<{ scope: string; title: string; help: string; locked?: boolean }> = [
  { scope: 'leads:read', title: 'Ver os clientes do funil', help: 'Obrigatório: sem isso o avatar não enxerga ninguém.', locked: true },
  { scope: 'whatsapp:read', title: 'Ler as conversas', help: 'Para entender o que o cliente já disse, inclusive fotos, áudios e vídeos (por link).' },
  { scope: 'whatsapp:send', title: 'Responder no WhatsApp', help: 'Envia mensagens, fotos, áudios, vídeos e documentos de verdade para o cliente.' },
  { scope: 'leads:write', title: 'Preencher a ficha e mover de etapa', help: 'Atualiza dados, adiciona a debutante e outras pessoas na ficha e anda no funil.' },
  { scope: 'agenda:write', title: 'Agendar visita e degustação', help: 'Marca nos horários livres da unidade, como a equipe faz. Sem agenda configurada, ele avisa que não é possível.' },
  { scope: 'activities:write', title: 'Registrar anotações', help: 'Deixa notas no histórico para a equipe.' },
  { scope: 'tasks:write', title: 'Criar tarefas e pedir ajuda da equipe', help: 'Quando não consegue resolver, cria uma tarefa para uma pessoa.' },
];
const PROVIDERS: Record<AiProvider, string> = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI (ChatGPT)', google: 'Google (Gemini)' };

const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, background: 'var(--adm-bg-card)' };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.86rem', outline: 'none', fontFamily: 'inherit' };
const label: React.CSSProperties = { fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'block', marginBottom: 4 };
const help: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: '4px 0 0' };
const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer' };
const primary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 16px', borderRadius: 9, fontSize: '0.8rem' };
const code: React.CSSProperties = { ...input, fontFamily: 'monospace', fontSize: '0.72rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0, flex: 1 };

const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success('Copiado.')); };
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));

/** Rascunho neste navegador só até o agente existir no servidor (nunca guarda chave nem segredo). */
interface Draft { step: number; mode: Mode; name: string; area: AgentArea; funnelId: string; scopes: string[]; maxPerHour: number; avatarUrl: string; instructions: string; companyInfo: string; funnelIds?: string[] }
const readDraft = (key: string): Draft | null => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };

export const AgentWizard: React.FC<{ onClose: () => void; onDone: () => Promise<void> | void; resume?: AiAgent | null }> = ({ onClose, onDone, resume }) => {
  const { funnels, venues, sources, currentUser, activeVenueId } = useAdminState();
  const draftKey = `f5-agent-draft:${currentUser?.id || 'anon'}`;
  const [draft] = useState(() => (resume ? null : readDraft(draftKey)));
  const resumeKey = resume?.keys.find(k => !k.revoked_at) || null;

  const [mode, setMode] = useState<Mode>((resume?.agent_config.mode as Mode) || 'external');
  const steps = STEPS[mode];
  const [step, setStep] = useState(() => {
    if (resume) return Math.min(Math.max(resume.agent_config.wizard_step ?? 2, 1), STEPS[(resume.agent_config.mode as Mode) || 'external'].length - 1);
    return draft?.step ?? 0;
  });
  const current = steps[Math.min(step, steps.length - 1)].id;

  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(resume?.name ?? draft?.name ?? '');
  const [area, setArea] = useState<AgentArea>(resume?.role ?? draft?.area ?? 'comercial');
  const [funnelIds, setFunnelIds] = useState<string[]>(() => {
    const saved = resume?.agent_funnel_ids?.length ? resume.agent_funnel_ids : draft?.funnelIds;
    if (saved?.length) return saved;
    const one = resume?.agent_funnel_id ?? draft?.funnelId;
    return one ? [one] : [];
  });
  const funnelId = funnelIds[0] || '';
  // o agente pertence a uma unidade: a do funil dele
  const [venueId, setVenueId] = useState(() => {
    const fromFunnel = funnels.find(f => f.id === (resume?.agent_funnel_id ?? draft?.funnelId))?.venueId;
    if (fromFunnel) return fromFunnel;
    if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') return activeVenueId;
    return venues.length === 1 ? venues[0].id : '';
  });
  const [scopes, setScopes] = useState<string[]>(resumeKey?.scopes ?? resume?.agent_config.tool_scopes ?? draft?.scopes ?? PERMISSIONS.map(p => p.scope));
  const [maxPerHour, setMaxPerHour] = useState(resume?.agent_config.max_messages_per_hour ?? draft?.maxPerHour ?? 30);
  const [avatarUrl, setAvatarUrl] = useState(resume?.avatar_url ?? draft?.avatarUrl ?? '');
  const [instructions, setInstructions] = useState(resume?.agent_config.instructions ?? draft?.instructions ?? '');
  const [companyInfo, setCompanyInfo] = useState(resume?.agent_config.company_info ?? draft?.companyInfo ?? '');
  const [agentId, setAgentId] = useState(resume?.id ?? '');
  const [keyId, setKeyId] = useState(resumeKey?.id ?? '');
  const savedScopes = useRef<string[]>(resumeKey?.scopes ?? []);

  const [apiKey, setApiKey] = useState('');
  const [hookUrl, setHookUrl] = useState(resume?.webhook?.url ?? '');
  const savedHook = useRef(resume?.webhook?.url ?? '');
  const [hookSecret, setHookSecret] = useState('');
  const [hookTest, setHookTest] = useState<'none' | 'ok' | 'fail'>(resume?.webhook?.last_status && resume.webhook.last_status < 300 ? 'ok' : 'none');

  const [aiProvider, setAiProvider] = useState<AiProvider>(resume?.aiCredential?.provider ?? 'anthropic');
  const [aiModel, setAiModel] = useState(resume?.aiCredential?.model ?? '');
  const [aiKey, setAiKey] = useState('');
  const [hasAiKey, setHasAiKey] = useState(Boolean(resume?.aiCredential));

  // rascunho local só antes de existir no servidor
  useEffect(() => {
    if (agentId) { localStorage.removeItem(draftKey); return; }
    if (!name.trim() && !funnelId) return;
    localStorage.setItem(draftKey, JSON.stringify({ step, mode, name, area, funnelId, funnelIds, scopes, maxPerHour, avatarUrl, instructions, companyInfo } satisfies Draft));
  }, [agentId, draftKey, step, mode, name, area, funnelId, funnelIds, scopes, maxPerHour, avatarUrl, instructions, companyInfo]);

  const discardDraft = () => { localStorage.removeItem(draftKey); onClose(); };

  const options = useMemo(() => funnels.filter(f => Boolean(f.isPostSale) === (area === 'pos_venda') && f.venueId === venueId), [funnels, area, venueId]);
  const funnelNames = funnelIds.map(id => funnels.find(f => f.id === id)?.name).filter(Boolean).join(', ');
  const hasNumber = Boolean((sources as any[]).some(s => s.type === 'whatsapp_api' && funnelIds.includes(s.funnelId)));
  const mcpUrl = `${window.location.origin}/api/mcp`;
  const command = `claude mcp add --transport http f5 ${mcpUrl} --header "Authorization: Bearer ${apiKey}"`;
  const whoIdx = steps.findIndex(s => s.id === 'who');

  /**
   * Grava no servidor tudo o que foi preenchido. Cria o agente (desligado) na primeira vez, depois só atualiza.
   * `nextStep` vira o passo de retomada do "Continuar configuração".
   */
  const persist = async (nextStep: number) => {
    if (step < whoIdx || !name.trim() || !funnelId) return; // ainda não há o mínimo para existir
    const common = {
      name: name.trim(), area, funnelIds, avatarUrl: avatarUrl || undefined, maxMessagesPerHour: maxPerHour, mode,
      instructions: mode === 'internal' ? instructions : undefined, companyInfo: mode === 'internal' ? companyInfo : undefined,
      wizardStep: nextStep,
      toolScopes: mode === 'internal' ? scopes : undefined,
    };
    let id = agentId;
    if (!id) {
      const created = await agentService.create({ ...common, active: false });
      id = created.id;
      setAgentId(id);
    } else {
      await agentService.update({ agentId: id, ...common });
    }
    // Via saída: a ferramenta do cliente precisa de uma chave do F5 (com as permissões escolhidas)
    if (mode === 'external') {
      if (!keyId) {
        const key = await agentService.createKey({ agentId: id, name: 'Conexão principal', scopes });
        setKeyId(key.id);
        setApiKey(key.key);
        savedScopes.current = scopes;
      } else if (!sameSet(scopes, savedScopes.current)) {
        await agentService.updateKeyScopes(keyId, scopes);
        savedScopes.current = scopes;
      }
      // endereço digitado é salvo ao avançar (antes só no botão "Salvar")
      const url = hookUrl.trim();
      if (url && url !== savedHook.current) {
        const r = await agentService.saveWebhook({ agentId: id, url });
        savedHook.current = url;
        if (r.secret) setHookSecret(r.secret);
        setHookTest('none');
      }
    }
    if (mode === 'internal' && aiKey.trim().length >= 20) {
      await agentService.saveAiCredential({ agentId: id, provider: aiProvider, model: aiModel || undefined, apiKey: aiKey.trim() });
      setAiKey('');
      setHasAiKey(true);
    }
    await onDone();
  };

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e: any) { toast.error(e.message || 'Não foi possível concluir.'); } finally { setBusy(false); }
  };

  const go = (next: number) => guard(async () => { await persist(next); setStep(next); });
  const close = () => guard(async () => {
    if (agentId) { await persist(step); toast.success('Configuração salva. Para colocar em operação, use "Continuar configuração".'); }
    onClose();
  });

  /** Chave antiga não pode ser mostrada de novo: gera outra e revoga as anteriores. */
  const newKey = () => guard(async () => {
    for (const k of resume?.keys.filter(x => !x.revoked_at) || []) await agentService.revokeKey(k.id);
    const key = await agentService.createKey({ agentId, name: 'Conexão principal', scopes });
    setKeyId(key.id);
    setApiKey(key.key);
    savedScopes.current = scopes;
    await onDone();
  });
  const testHook = () => guard(async () => {
    await persist(step); // salva o endereço digitado antes de testar
    const r = await agentService.testWebhook(agentId);
    setHookTest(r.ok ? 'ok' : 'fail');
    if (r.ok) toast.success('O seu avatar respondeu ao teste.'); else toast.error(r.error || 'O endereço não respondeu ao teste.');
  });
  const testAi = () => guard(async () => {
    await persist(step);
    const r = await agentService.testAiCredential(agentId);
    if (r.ok) toast.success('Chave válida no provedor.'); else toast.error(`O provedor recusou a chave (HTTP ${r.status}).`);
  });
  const activate = () => guard(async () => {
    await persist(step);
    await agentService.update({ agentId, active: true });
    await refreshAgentStore();
    await onDone();
    toast.success(`${name} está em operação.`);
    onClose();
  });
  const saveInternal = () => guard(async () => {
    await persist(step);
    toast.success('Configuração salva. O F5 começa a rodar este avatar na próxima etapa.');
    onClose();
  });

  const canNext = current === 'how' ? true : current === 'who' ? Boolean(name.trim() && funnelId) : current === 'perms' ? scopes.length > 0 : true;

  const checks = mode === 'external' ? [
    { ok: Boolean(apiKey) || Boolean(keyId), text: 'Chave de acesso criada' },
    { ok: hasNumber, text: 'O funil tem um número de WhatsApp ligado', warn: 'Sem número no funil, o avatar não consegue responder.' },
    { ok: hookTest === 'ok', text: 'Aviso de mensagem testado', warn: 'Sem o aviso, a sua ferramenta precisa consultar o F5 por conta própria.' },
  ] : [
    { ok: instructions.trim().length > 20, text: 'Instruções de atendimento escritas', warn: 'Diga como o avatar deve falar e conduzir a conversa.' },
    { ok: hasAiKey, text: 'Chave da IA salva', warn: 'Sem a chave do provedor o F5 não consegue rodar o avatar.' },
    { ok: hasNumber, text: 'O funil tem um número de WhatsApp ligado', warn: 'Sem número no funil, o avatar não consegue responder.' },
  ];

  const pickMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    setStep(0);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.55)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(680px, 100%)', maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={18} color={BOT_COLOR} />
            <strong style={{ flex: 1, color: 'var(--adm-text-title)' }}>{resume ? 'Continuar avatar' : 'Novo avatar'} · passo {step + 1} de {steps.length}: {steps[step].title}</strong>
            {agentId && <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Salvo automaticamente</span>}
            <button type="button" onClick={close} disabled={busy} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
          </div>
          <div style={{ display: 'flex', gap: 4, marginTop: 10 }}>
            {steps.map((s, i) => <div key={s.id} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= step ? BOT_COLOR : 'var(--adm-border)' }} />)}
          </div>
        </div>

        <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {current === 'how' && (
            <>
              <p style={{ ...help, margin: 0, fontSize: '0.82rem' }}>De onde vem a inteligência do seu avatar?</p>
              {([
                { m: 'external' as Mode, icon: PlugZap, title: 'Via saída: conectar uma ferramenta que eu já tenho', text: 'A conversa é configurada na sua ferramenta (ex.: OpenBot). O F5 entrega uma chave e avisa quando chega mensagem. Aqui você só configura a saída. Tenha em mãos: acesso à ferramenta.' },
                { m: 'internal' as Mode, icon: Server, title: 'Via API: o F5 roda o avatar (em desenvolvimento)', text: 'As instruções de atendimento, as informações da empresa e a chave do provedor ficam aqui no F5. Tenha em mãos: a chave de API do provedor.' },
              ]).map(o => (
                <button key={o.m} type="button" disabled={o.m === 'internal' || (Boolean(agentId) && o.m !== mode && Boolean(resume?.active))} onClick={() => pickMode(o.m)}
                  style={{ ...box, textAlign: 'left', cursor: o.m === 'internal' ? 'not-allowed' : 'pointer', opacity: o.m === 'internal' ? 0.55 : 1, display: 'flex', gap: 12, border: mode === o.m ? `2px solid ${BOT_COLOR}` : box.border, background: mode === o.m ? BOT_TINT : box.background }}>
                  <o.icon size={22} color={mode === o.m ? BOT_COLOR : 'var(--adm-text-muted)'} />
                  <div>
                    <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>{o.title}</strong>
                    <p style={help}>{o.text}</p>
                  </div>
                </button>
              ))}
            </>
          )}

          {current === 'who' && (
            <>
              <ImageUploadField label="Foto do avatar (opcional)" value={avatarUrl} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="84px"
                onChange={v => { if (/^(https?:\/\/|\/)/.test(v) || !v) setAvatarUrl(v); }} />
              <div>
                <span style={label}>Nome do avatar</span>
                <input style={input} value={name} maxLength={80} placeholder="Ex.: Rafaela" onChange={e => setName(e.target.value)} />
                <p style={help}>É o nome que a equipe vê nos cards e no histórico.</p>
              </div>
              <div>
                <span style={label}>Unidade</span>
                <Select value={venueId} placeholder="Escolha a unidade" style={input} onChange={e => { setVenueId(e.target.value); setFunnelIds([]); }}>
                  {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </Select>
                <p style={help}>O avatar pertence a esta unidade: só atende clientes dela.</p>
              </div>
              <div>
                <span style={label}>Onde ele trabalha</span>
                <Select value={area} style={input} onChange={e => { setArea(e.target.value as AgentArea); setFunnelIds([]); }}>
                  <option value="comercial">Comercial (vendas)</option>
                  <option value="pos_venda">Pós-venda (clientes com contrato)</option>
                </Select>
              </div>
              <div>
                <span style={label}>Em quais funis</span>
                <AgentFunnelPicker options={options} value={funnelIds} onChange={setFunnelIds} />
                <p style={help}>O avatar atende uma única unidade e área, mas pode participar de vários funis dela. Os clientes entram numa fila só, por ordem de chegada. Com dois avatares no mesmo funil, os clientes novos são revezados entre eles, e cada cliente fica sempre com o mesmo.</p>
              </div>
            </>
          )}

          {current === 'behave' && (
            <>
              <div>
                <span style={label}>Como o avatar deve atender</span>
                <textarea style={{ ...input, minHeight: 150, resize: 'vertical' }} maxLength={60000} value={instructions} onChange={e => setInstructions(e.target.value)}
                  placeholder={'Ex.: Você é a Rafaela, da Bonomo Festas. Fale de forma acolhedora e curta. Descubra tipo de festa, data, número de convidados e quem decide. Convide para uma visita.'} />
                <p style={help}>Tom de voz, o que perguntar, como conduzir até a visita ou degustação.</p>
              </div>
              <div>
                <span style={label}>Informações da empresa</span>
                <textarea style={{ ...input, minHeight: 150, resize: 'vertical' }} maxLength={200000} value={companyInfo} onChange={e => setCompanyInfo(e.target.value)}
                  placeholder={'Ex.: endereço, pacotes e o que incluem, faixas de preço, formas de pagamento, perguntas frequentes.'} />
                <p style={help}>O avatar só usa o que estiver aqui ou na ficha do cliente. Nada de inventar preço.</p>
              </div>
            </>
          )}

          {current === 'perms' && PERMISSIONS.map(p => (
            <div key={p.scope} style={{ ...box, display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1 }}>
                <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{p.title}</strong>
                <p style={help}>{p.help}</p>
              </div>
              <Switch checked={scopes.includes(p.scope)} disabled={p.locked} onChange={e => setScopes(prev => (e.target.checked ? [...prev, p.scope] : prev.filter(x => x !== p.scope)))} />
            </div>
          ))}

          {current === 'limits' && (
            <>
              <div>
                <span style={label}>No máximo quantas mensagens por hora</span>
                <input style={{ ...input, maxWidth: 160 }} type="number" min={1} max={500} value={maxPerHour} onChange={e => setMaxPerHour(Number(e.target.value))} />
                <p style={help}>Protege o número de WhatsApp. 30 é um bom começo. Fotos, áudios e vídeos também contam.</p>
              </div>
              <div style={{ ...box, fontSize: '0.76rem', color: 'var(--adm-text-title)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong>Regras que valem para todo avatar</strong>
                <span>Atende uma pessoa por vez; os outros clientes esperam na fila dele.</span>
                <span>Se alguém da equipe responder ou trabalhar no cliente, o avatar fica em espera e assume se a equipe demorar. Só sai do cliente quando clicarem em "Desativar avatar".</span>
                <span>Quando não consegue resolver, cria uma tarefa para a equipe, sem dizer ao cliente que vai chamar alguém.</span>
                <span>Se demorar a responder, o próximo cliente da fila é atendido e este continua com o avatar.</span>
              </div>
            </>
          )}

          {current === 'connect' && (
            <>
              <div style={{ ...box, borderColor: '#D97706' }}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>1. Entregue esta chave à sua ferramenta</strong>
                {!apiKey && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <span style={{ ...help, flex: 1, margin: 0 }}>{keyId ? 'A chave já foi mostrada uma vez e não pode ser exibida de novo. Se não guardou, gere outra.' : 'Ainda não há chave.'}</span>
                    <button type="button" style={ghost} disabled={busy || !agentId} onClick={newKey}>Gerar nova chave</button>
                  </div>
                )}
                <p style={help}>Ela aparece só agora. Se perder, gere outra depois na ficha do avatar.</p>
                {apiKey && <><div style={{ display: 'flex', gap: 8, marginTop: 8 }}><pre style={code}>{apiKey}</pre><button type="button" style={ghost} onClick={() => copy(apiKey)}><Copy size={13} /> Copiar</button></div>
                <p style={help}>Se a ferramenta pedir um comando de conexão (MCP):</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}><pre style={code}>{command}</pre><button type="button" style={ghost} onClick={() => copy(command)}><Copy size={13} /></button></div></>}
              </div>
              <div style={box}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>2. Para ela ser avisada quando chegar mensagem (recomendado)</strong>
                <p style={help}>Peça à ferramenta o endereço (https) para receber avisos e cole aqui. É salvo ao avançar.</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <input style={{ ...input, flex: 1, minWidth: 240 }} placeholder="https://..." value={hookUrl} maxLength={500} onChange={e => setHookUrl(e.target.value)} />
                  <button type="button" style={ghost} disabled={busy || hookUrl.trim().length < 12} onClick={testHook}>Salvar e enviar teste</button>
                </div>
                {hookSecret && (
                  <>
                    <p style={{ ...help, fontWeight: 800, color: '#D97706' }}>Entregue também este segredo à ferramenta (aparece só agora):</p>
                    <div style={{ display: 'flex', gap: 8 }}><pre style={code}>{hookSecret}</pre><button type="button" style={ghost} onClick={() => copy(hookSecret)}><Copy size={13} /> Copiar</button></div>
                  </>
                )}
              </div>
              <div style={box}><AgentGuide name={name} area={area} funnel={funnelNames} /></div>
            </>
          )}

          {current === 'aikey' && (
            <div style={box}>
              <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6 }}><KeyRound size={14} /> Chave do provedor de IA</strong>
              <p style={help}>Guardada criptografada no servidor; nunca volta para a tela (só os 4 últimos dígitos).{hasAiKey ? ' Já existe uma chave salva: preencha só se quiser trocar.' : ''}</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginTop: 8 }}>
                <Select value={aiProvider} style={input} onChange={e => setAiProvider(e.target.value as AiProvider)}>
                  {(Object.keys(PROVIDERS) as AiProvider[]).map(p => <option key={p} value={p}>{PROVIDERS[p]}</option>)}
                </Select>
                <input style={input} placeholder="Modelo (opcional)" value={aiModel} maxLength={80} onChange={e => setAiModel(e.target.value)} />
              </div>
              <input style={{ ...input, marginTop: 8 }} type="password" autoComplete="off" placeholder="Cole a chave de API do provedor" value={aiKey} onChange={e => setAiKey(e.target.value)} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button type="button" style={ghost} disabled={busy || (!hasAiKey && aiKey.trim().length < 20)} onClick={testAi}>Salvar e testar</button>
              </div>
            </div>
          )}

          {current === 'review' && (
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
                {mode === 'external'
                  ? `Ao ativar, ${name || 'o avatar'} passa a atender ${funnelIds.length > 1 ? 'os funis' : 'o funil'} ${funnelNames}: os clientes sem conversa com a equipe ficam com ele; os que alguém já atende continuam com a pessoa.`
                  : `Tudo fica salvo. O F5 começa a rodar ${name || 'este avatar'} com a chave do provedor na próxima etapa; até lá ele não atende ninguém.`}
              </p>
            </>
          )}
        </div>

        <div style={{ padding: 14, borderTop: '1px solid var(--adm-border)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" style={ghost} disabled={busy} onClick={() => (step === 0 ? close() : go(step - 1))}><ArrowLeft size={14} /> {step === 0 ? 'Fechar' : 'Voltar'}</button>
            {!agentId && (name || funnelId) && <button type="button" style={{ ...ghost, border: 'none', color: 'var(--adm-text-muted)' }} onClick={discardDraft}>Descartar rascunho</button>}
          </div>
          {current !== 'review' ? (
            <button type="button" className="adm-btn-primary" style={primary} disabled={busy || !canNext} onClick={() => go(step + 1)}>
              {current === 'limits' && mode === 'external' && !keyId ? 'Criar e conectar' : 'Avançar'} <ArrowRight size={14} />
            </button>
          ) : mode === 'external' ? (
            <button type="button" className="adm-btn-primary" style={primary} disabled={busy || !(apiKey || keyId)} onClick={activate}><Check size={14} /> Ativar avatar</button>
          ) : (
            <button type="button" className="adm-btn-primary" style={primary} disabled={busy} onClick={saveInternal}><Check size={14} /> Salvar configuração</button>
          )}
        </div>
      </div>
    </div>
  );
};
