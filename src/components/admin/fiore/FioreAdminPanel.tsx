import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Bot, ListOrdered, RefreshCw, CheckCircle2, ChevronDown, ChevronRight, Copy, KeyRound, Loader2, Plus, QrCode, Trash2, Webhook, X } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '../../ui';
import { fioreService, type FioreQueueItem, type FioreSettings } from '../../../services/fioreService';
import { KeyRevealModal, WebhookSecretModal } from '../AdminAiAgentsPanel';
import { FioreNumberModal } from './FioreNumberModal';
import { buildFioreGuide, FIORE_WEBHOOK_PAYLOAD } from './fioreGuide';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 18, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760 };
const input: React.CSSProperties = { padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, transparent)', color: 'var(--adm-text-title)', fontSize: '0.86rem', minWidth: 0 };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, border: 'none', cursor: 'pointer', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.82rem' };
const ghost: React.CSSProperties = { ...btn, background: 'transparent', color: 'var(--adm-text-title)', border: '1px solid var(--adm-border)' };
const hint: React.CSSProperties = { margin: 0, fontSize: '0.8rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' };
const title: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const red: React.CSSProperties = { color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' };

/** Passo a passo de conexão do agente (igual ao dos agentes): chave de liberação, webhook com segredo e orientações. */
const FioreAgentModal: React.FC<{ s: FioreSettings; onClose: () => void; onChanged: () => Promise<void> }> = ({ s, onClose, onChanged }) => {
  const [url, setUrl] = useState(s.webhook_url || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [revealKey, setRevealKey] = useState<{ key: string; mcpUrl: string } | null>(null);
  const [revealSecret, setRevealSecret] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const guide = buildFioreGuide({ mcpUrl: s.mcp_url });

  const newKey = async () => {
    if (s.key && !window.confirm('Gerar uma nova chave revoga a atual. Continuar?')) return;
    setBusy(true); setError('');
    try { const r = await fioreService.createKey(); setRevealKey({ key: r.key, mcpUrl: r.mcp_url }); await onChanged(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const saveAndTest = async (rotate = false) => {
    setBusy(true); setError(''); setTestMsg(null);
    try {
      const r = await fioreService.platformSet({ webhook_url: url.trim(), regenerate_secret: rotate || !s.has_secret });
      await onChanged();
      if (r.secret) setRevealSecret(r.secret);
      const t = await fioreService.testWebhook();
      setTestMsg(t.ok ? { ok: true, text: `Teste enviado: o seu agente respondeu ${t.status}.` } : { ok: false, text: t.error || `O seu agente respondeu ${t.status}.` });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const step: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 12, borderTop: '1px solid var(--adm-border)' };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ ...card, width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Bot size={18} color="var(--adm-accent)" />
          <span style={{ flex: 1, fontWeight: 800, fontSize: '1rem', color: 'var(--adm-text-title)' }}>Conectar o agente do Fiore</span>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>
        <p style={hint}>Igual ao agente tradicional: o seu agente (OpenBot, Claude etc.) usa a chave de liberação para ler os dados pelo MCP e recebe os avisos pelo webhook.</p>

        <div style={step}>
          <div style={{ fontWeight: 800, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: 6 }}><KeyRound size={15} /> 1. Chave de liberação do F5</div>
          <p style={hint}>{s.key ? `Chave ativa: ${s.key.key_prefix}… ${s.key.last_used_at ? `(último uso em ${new Date(s.key.last_used_at).toLocaleString('pt-BR')})` : '(ainda não usada)'}.` : 'Nenhuma chave gerada.'} A chave aparece uma única vez, na hora de gerar.</p>
          <div><button type="button" style={btn} disabled={busy} onClick={() => void newKey()}><KeyRound size={14} /> {s.key ? 'Gerar nova chave' : 'Gerar chave'}</button></div>
        </div>

        <div style={step}>
          <div style={{ fontWeight: 800, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: 6 }}><Webhook size={15} /> 2. Webhook do agente</div>
          <p style={hint}>URL https do seu agente. O F5 avisa aqui cada mensagem, boas-vindas e tarefa. O segredo de assinatura aparece uma única vez.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input style={{ ...input, flex: '1 1 260px' }} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://..." />
            <button type="button" style={btn} disabled={busy || !url.trim()} onClick={() => void saveAndTest()}>
              {busy ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} Salvar e enviar teste
            </button>
            {s.has_secret && <button type="button" style={ghost} disabled={busy || !url.trim()} onClick={() => { if (window.confirm('Um novo segredo invalida o atual. Continuar?')) void saveAndTest(true); }}>Gerar novo segredo</button>}
          </div>
          {testMsg && <div style={{ ...hint, color: testMsg.ok ? 'var(--adm-green, #10B981)' : 'var(--adm-red, #EF4444)' }}>{testMsg.text}</div>}
        </div>

        <div style={step}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setGuideOpen(o => !o)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, padding: 0, flex: 1, fontWeight: 800, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>
              {guideOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} <BookOpen size={14} /> 3. Orientações para o seu agente
            </button>
            <button type="button" style={ghost} onClick={() => { void navigator.clipboard.writeText(guide).then(() => toast.success('Orientações copiadas.')); }}><Copy size={13} /> Copiar</button>
          </div>
          <p style={hint}>Cole nas instruções da ferramenta que roda o agente. Diz o que ele pode e não pode fazer. A chave e o segredo não entram no texto.</p>
          {guideOpen && <pre style={{ margin: 0, maxHeight: 300, overflowY: 'auto', padding: 12, borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, transparent)', color: 'var(--adm-text-title)', fontSize: '0.72rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'inherit', lineHeight: 1.5 }}>{guide}</pre>}
        </div>
        {error && <div style={red}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button type="button" style={btn} onClick={onClose}>Concluir</button></div>
      </div>
      {revealKey && <KeyRevealModal apiKey={revealKey.key} mcpUrl={revealKey.mcpUrl} serverName="f5-fiore" onClose={() => setRevealKey(null)} />}
      {revealSecret && (
        <WebhookSecretModal secret={revealSecret} onClose={() => setRevealSecret(null)} payloadExample={FIORE_WEBHOOK_PAYLOAD}
          note="Eventos: fiore.message.received, fiore.welcome (uma vez, ao cadastrar o número), fiore.task.due e fiore.connection_requested. Atenda o que a mensagem pedir pelas ferramentas MCP e chame finish ao terminar." />
      )}
    </div>
  );
};

const KIND: Record<FioreQueueItem['kind'], string> = { message: 'Mensagem', task: 'Tarefa agendada', welcome: 'Boas-vindas' };
const STATUS: Record<FioreQueueItem['status'], { text: string; color: string }> = {
  active: { text: 'Em atendimento', color: 'var(--adm-green, #10B981)' },
  queued: { text: 'Na fila', color: '#F59E0B' },
  done: { text: 'Concluído', color: 'var(--adm-text-muted)' },
  failed: { text: 'Falhou', color: 'var(--adm-red, #EF4444)' },
};
const mins = (a: string, b?: string | null) => { const m = Math.max(0, Math.round(((b ? +new Date(b) : Date.now()) - +new Date(a)) / 60000)); return m < 1 ? 'menos de 1 min' : `${m} min`; };

/** Fila do Fiore: quem está sendo atendido e quem espera. Só identificação e tempos, nunca o conteúdo das mensagens. */
const FioreQueuePanel: React.FC = () => {
  const [items, setItems] = useState<FioreQueueItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setItems((await fioreService.queue()).items); setError(''); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => clearInterval(t);
  }, [load]);
  const live = (items || []).filter(i => i.status === 'active' || i.status === 'queued').sort((a, b) => (a.status === b.status ? +new Date(a.first_message_at) - +new Date(b.first_message_at) : a.status === 'active' ? -1 : 1));
  const past = (items || []).filter(i => i.status === 'done' || i.status === 'failed').slice(0, 15);
  const row = (i: FioreQueueItem) => (
    <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--adm-border)', flexWrap: 'wrap' }}>
      <div style={{ width: 28, textAlign: 'center', fontWeight: 800, color: 'var(--adm-text-muted)' }}>{i.position ? `${i.position}º` : ''}</div>
      <div style={{ flex: 1, minWidth: 160 }}>
        <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{i.person}{i.account ? <span style={{ fontWeight: 500, color: 'var(--adm-text-muted)' }}> · {i.account}</span> : null}</div>
        <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
          {KIND[i.kind]}{i.messages ? ` · ${i.messages} mensagem(ns)` : ''} · final {i.phone_tail}{i.number ? ` · via ${i.number}` : ''}
          {i.status === 'queued' && ` · esperando há ${mins(i.first_message_at)}`}
          {i.status === 'active' && ` · atendendo há ${mins(i.started_at || i.first_message_at)}`}
          {(i.status === 'done' || i.status === 'failed') && ` · ${mins(i.first_message_at, i.finished_at)} no total`}
          {i.attempts > 1 && ` · ${i.attempts} tentativas`}
        </div>
        {i.error && <div style={{ fontSize: '0.74rem', color: 'var(--adm-red, #EF4444)' }}>{i.error}</div>}
      </div>
      <span style={{ fontSize: '0.74rem', fontWeight: 800, color: STATUS[i.status].color }}>{STATUS[i.status].text}</span>
    </div>
  );
  return (
    <div style={card}>
      <div style={{ ...title, justifyContent: 'space-between' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><ListOrdered size={18} color="var(--adm-accent)" /> Fila do Fiore</span>
        <button type="button" aria-label="Atualizar" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }} onClick={() => void load()}><RefreshCw size={15} /></button>
      </div>
      <p style={hint}>Atualiza sozinha a cada 10 segundos. Mostra quem fala com o Fiore, sem o conteúdo das conversas.</p>
      {error && <div style={red}>{error}</div>}
      {!items ? <Loader2 size={18} className="spin" /> : (
        <>
          {live.length === 0 ? <p style={hint}>Ninguém na fila agora.</p> : live.map(row)}
          {past.length > 0 && <div style={{ ...hint, fontWeight: 800, paddingTop: 8 }}>Últimos atendimentos</div>}
          {past.map(row)}
        </>
      )}
    </div>
  );
};

/** Central de Gestão: números do Fiore (apelido + QR Code) e conexão do agente. Só admin da plataforma. */
export const FioreAdminPanel: React.FC = () => {
  const [s, setS] = useState<FioreSettings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [numberModal, setNumberModal] = useState<{ id: string; name: string } | 'new' | null>(null);
  const [agentModal, setAgentModal] = useState(false);
  const [maxc, setMaxc] = useState('1');

  const load = useCallback(async () => {
    try { const r = await fioreService.platformGet(); setS(r); setMaxc(String(r.max_concurrent || 1)); setError(''); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (patch: Parameters<typeof fioreService.platformSet>[0]) => {
    setBusy(true);
    try { await fioreService.platformSet(patch); await load(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  if (!s) return <div style={card}>{error ? <span style={red}>{error}</span> : <Loader2 size={18} className="spin" />}</div>;
  const ready = s.instances.some(i => i.status === 'connected') && !!s.key && !!s.webhook_url && s.has_secret;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={card}>
        <div style={title}><Bot size={20} color="var(--adm-accent)" /> Fiore Assistente</div>
        <p style={hint}>O assistente que conversa pelo WhatsApp com os usuários cadastrados em cada conta. Conecte um número, conecte o agente e ligue.</p>
        <Switch label="Fiore ligado" checked={s.enabled} disabled={busy} onChange={e => void save({ enabled: e.target.checked })} />
        {s.enabled && !ready && <div style={{ ...hint, color: '#F59E0B' }}>Falta conectar: {[!s.instances.some(i => i.status === 'connected') && 'um número', !s.key && 'a chave', !(s.webhook_url && s.has_secret) && 'o webhook'].filter(Boolean).join(', ')}.</div>}
        <p style={hint}>Fila agora: {s.queue.active} em atendimento, {s.queue.queued} esperando.</p>
      </div>

      <div style={card}>
        <div style={title}><QrCode size={18} color="var(--adm-accent)" /> Números do Fiore</div>
        <p style={hint}>Números de WhatsApp internos da F5, usados só para os clientes falarem com o Fiore. Pode ter vários.</p>
        {s.instances.length === 0 && <p style={hint}>Nenhum número ainda.</p>}
        {s.instances.map(i => (
          <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--adm-border)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{i.name}</div>
              <div style={{ fontSize: '0.76rem', color: i.status === 'connected' ? 'var(--adm-green, #10B981)' : 'var(--adm-text-muted)' }}>{i.status === 'connected' ? `Conectado${i.phone ? ` · ${i.phone}` : ''}` : 'Desconectado'}</div>
            </div>
            {i.status !== 'connected' && <button type="button" style={btn} onClick={() => setNumberModal({ id: i.id, name: i.name })}>Conectar (QR Code)</button>}
            <button type="button" aria-label="Remover número" disabled={busy} onClick={() => { if (window.confirm(`Remover o número "${i.name}"?`)) { setBusy(true); void fioreService.removeInstance(i.id).then(load).catch(e => setError(e.message)).finally(() => setBusy(false)); } }}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={16} /></button>
          </div>
        ))}
        <div><button type="button" style={btn} onClick={() => setNumberModal('new')}><Plus size={14} /> Adicionar número</button></div>
      </div>

      <div style={card}>
        <div style={title}><Webhook size={18} color="var(--adm-accent)" /> Agente</div>
        <p style={hint}>
          Chave de liberação: {s.key ? `ativa (${s.key.key_prefix}…)` : 'não gerada'} · Webhook: {s.webhook_url && s.has_secret ? 'configurado' : 'não configurado'}.
        </p>
        <div><button type="button" style={btn} onClick={() => setAgentModal(true)}><KeyRound size={14} /> {s.key || s.webhook_url ? 'Gerenciar conexão do agente' : 'Conectar agente'}</button></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--adm-border)' }}>
          <span style={hint}>Conversas ao mesmo tempo (fila):</span>
          <input style={{ ...input, width: 70 }} type="number" min={1} max={20} value={maxc} onChange={e => setMaxc(e.target.value)} />
          <button type="button" style={ghost} disabled={busy} onClick={() => void save({ max_concurrent: Number(maxc) || 1 })}>Salvar</button>
        </div>
      </div>
      <FioreQueuePanel />
      {error && <div style={red}>{error}</div>}

      {numberModal && <FioreNumberModal existing={numberModal === 'new' ? undefined : numberModal} onClose={() => setNumberModal(null)} onDone={() => void load()} />}
      {agentModal && <FioreAgentModal s={s} onClose={() => setAgentModal(false)} onChanged={load} />}
    </div>
  );
};
