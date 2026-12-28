// Conversa com um agente de IA. Diretoria/Master e quem a Diretoria liberou conversam (uma pessoa por agente); os demais só leem os avisos.
// Usada em Conversas, na aba Agentes e na janela lateral.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, BookOpen, ExternalLink, GraduationCap, Megaphone, Mic, Minus, PanelRight, Paperclip, Send, Square, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentChatStore, useAgentChat, type AgentChatMessage, type AgentChatSession, type ChatAgent, type ChatFile } from '../../../services/agentChatStore';
import { followupCampaignService, type CampaignRow } from '../../../services/followupCampaignService';
import { isTeamChatDirector } from '../../../services/teamChatStore';
import type { Collaborator } from '../../../types/admin';
import { CampaignChip, CampaignDialog } from '../followups/CampaignDialog';
import { controlStyle } from '../funnelViews/FunnelToolbar';
import { iconButtonStyle } from './teamChatUi';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { useAudioRecorder } from './useAudioRecorder';
import { AgentMemory, ChatFiles } from './AgentMemory';

const MAX_FILE_BYTES = 25 * 1024 * 1024;

const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 };
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir.');
const COMMANDS = [
  { name: '/treino', help: 'Ensinar o avatar: ele guarda na memória (use de novo para sair)' },
  { name: '/plano', help: 'Planejar ações sem executar (use de novo para sair)' },
  { name: '/clear', help: 'Limpar a conversa e começar do zero' },
];

export const useCanChatWithAgents = () => {
  const { collaborators, currentUser } = useAdminState();
  const me = collaborators.find(c => c.id === currentUser?.id);
  return isTeamChatDirector(me || (currentUser as unknown as Collaborator));
};

export const ChatAgentAvatar: React.FC<{ agent?: ChatAgent; size: number }> = ({ agent, size }) => agent?.avatarUrl
  ? <img src={agent.avatarUrl} alt="" style={{ width: size, height: size, borderRadius: 999, objectFit: 'cover', flexShrink: 0, border: '2px solid #8B5CF6', boxSizing: 'border-box' }} />
  : <span style={{ width: size, height: size, borderRadius: 999, flexShrink: 0, display: 'grid', placeItems: 'center', background: '#EDE9FE', color: '#7C3AED' }}><Bot size={size / 2} /></span>;

/** Texto longo que veio num bloco só ganha parágrafos de duas frases (apenas na tela). */
const paragraphs = (text: string) => (text.includes('\n') || text.length < 220)
  ? text
  : text.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú])/).reduce((out, sentence, i) => out + (i === 0 ? '' : i % 2 === 0 ? '\n\n' : ' ') + sentence, '');

/** Negrito e links; o resto sai como o agente escreveu. */
const rich = (text: string) => text.split(/(\*\*[^*\n]+\*\*|https?:\/\/[^\s)]+)/g).map((part, i) => {
  if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
  if (/^https?:\/\//.test(part)) return <a key={i} href={part} target="_blank" rel="noreferrer" style={{ color: 'var(--adm-accent)' }}>{part}</a>;
  return part;
});

interface Props {
  agentId: string;
  variant?: 'full' | 'floating';
  onBack?: () => void;
  onMinimize?: () => void;
  onClose?: () => void;
  header?: React.ReactNode;
}

export const AgentChatPane: React.FC<Props> = ({ agentId, variant = 'full', onBack, onMinimize, onClose, header }) => {
  const { funnels, currentUser } = useAdminState();
  const chat = useAgentChat();
  const isDirector = useCanChatWithAgents();
  const level = chat.access[agentId];
  const canChat = isDirector || Boolean(level);
  const canTrain = isDirector || level === 'train';
  const agent = chat.agents.find(a => a.id === agentId);
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [session, setSession] = useState<AgentChatSession | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [openCampaignId, setOpenCampaignId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const end = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [showMemory, setShowMemory] = useState(false);
  const addFiles = (list: File[]) => {
    const ok = list.filter(f => f.size <= MAX_FILE_BYTES);
    if (ok.length < list.length) toast.error('Cada arquivo pode ter até 25 MB.');
    if (ok.length) setFiles(prev => [...prev, ...ok].slice(0, 10));
  };
  const [dragOver, setDragOver] = useState(false);
  const audio = useAudioRecorder(file => addFiles([file]), msg => toast.error(msg));
  const masterId = chat.masterId;

  const load = useCallback(async () => {
    if (!masterId) return;
    try {
      const [msgs, live, rows] = await Promise.all([
        agentChatStore.messages(agentId),
        canChat ? agentChatStore.session(agentId) : Promise.resolve(null),
        isDirector ? followupCampaignService.list(masterId, agentId) : Promise.resolve([]),
      ]);
      setMessages(msgs); setSession(live); setCampaigns(rows);
      void agentChatStore.markRead(agentId);
    } catch (e) { toast.error(errorText(e)); }
  }, [agentId, masterId, canChat, isDirector]);

  useEffect(() => { setMessages([]); setSession(null); setCampaigns([]); setText(''); setFiles([]); setShowMemory(false); }, [agentId]);
  useEffect(() => { void load(); }, [load, chat.version, now]);
  // confere de tempos em tempos se a vez da outra pessoa acabou
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

  const busyWith = session && session.user_id !== currentUser?.id ? session.user_name : null;
  const myMode = session?.user_id === currentUser?.id ? session?.mode : 'chat';
  const planning = myMode === 'plan';
  const training = myMode === 'train';
  const last = messages[messages.length - 1];
  const waiting = canChat && !busyWith && last?.author === 'user';
  const options = !busyWith && last?.author === 'agent' && last.kind === 'chat' ? last.options || [] : [];
  const suggestions = text.startsWith('/') && !text.includes(' ') ? COMMANDS.filter(c => c.name.startsWith(text.toLowerCase())
    && (isDirector || c.name === '/clear' || (c.name === '/treino' && canTrain))) : [];

  const send = async (value: string, withFiles = false) => {
    const body = value.trim();
    // comandos não levam anexo
    const staged = withFiles && !/^\/clear$/i.test(body) ? files : [];
    if ((!body && !staged.length) || busy) return;
    setBusy(true);
    setText('');
    try {
      const uploaded: ChatFile[] = [];
      for (const f of staged) {
        const url = await cloudflareR2Service.uploadFile(f, `agent-chat/${masterId}/${agentId}`);
        uploaded.push({ url: new URL(url, window.location.origin).href, name: f.name, mime: f.type || 'application/octet-stream', size: f.size });
      }
      await agentChatStore.send(agentId, body, uploaded);
      if (staged.length) setFiles([]);
      await load();
    }
    catch (e) { setText(body); toast.error(errorText(e)); void load(); }
    finally { setBusy(false); }
  };

  const openCampaign = campaigns.find(c => c.id === openCampaignId) || null;
  const column: React.CSSProperties = { width: '100%', maxWidth: 760, margin: '0 auto', boxSizing: 'border-box' };

  return (
    <div
      style={{ flex: 1, height: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-app)', position: 'relative' }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false); }}
      onDrop={e => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setDragOver(false); addFiles(Array.from(e.dataTransfer.files || [])); }}
    >
      {dragOver && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(var(--brand-rgb, 20, 169, 215),0.12)', border: '2px dashed var(--adm-accent)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: 'var(--adm-accent)', fontWeight: 800, gap: 8 }}>
          <Upload size={20} /> Solte para anexar
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', borderBottom: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
        {onBack && <button type="button" aria-label="Voltar" onClick={onBack} style={iconButtonStyle}><ArrowLeft size={15} /></button>}
        <ChatAgentAvatar agent={agent} size={32} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ display: 'block', fontSize: '0.86rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{agent?.name || 'Avatar'}</strong>
          <span style={{ ...muted, fontSize: '0.66rem' }}>Avatar de IA{planning ? ' · modo plano' : training ? ' · modo treino' : ''}</span>
        </div>
        {variant === 'full' && header}
        {canTrain && !busyWith && (
          <button type="button" disabled={busy} aria-pressed={training} onClick={() => void send(training ? '/treino sair' : '/treino')} style={controlStyle(training)} title={training ? 'Sair do modo treino' : 'Ensinar o avatar'}>
            <GraduationCap size={14} /> {variant === 'full' ? 'Treinar' : ''}
          </button>
        )}
        {canTrain && (
          <button type="button" aria-pressed={showMemory} title="Memória do avatar" aria-label="Memória do avatar" onClick={() => setShowMemory(v => !v)} style={{ ...iconButtonStyle, ...(showMemory ? { color: 'var(--adm-accent)', background: 'var(--adm-accent-bg)' } : {}) }}><BookOpen size={15} /></button>
        )}
        {canChat && session?.user_id === currentUser?.id && (
          <button type="button" onClick={() => void agentChatStore.release(agentId).catch(e => toast.error(errorText(e)))} style={controlStyle()} title="Libera o avatar para outra pessoa conversar">Encerrar</button>
        )}
        {variant === 'full' && <button type="button" title="Deixar na lateral" aria-label="Deixar na lateral" onClick={() => agentChatStore.dock(agentId, true)} style={iconButtonStyle}><PanelRight size={15} /></button>}
        {onMinimize && <button type="button" aria-label="Minimizar" title="Minimizar" onClick={onMinimize} style={iconButtonStyle}><Minus size={15} /></button>}
        {onClose && <button type="button" aria-label="Fechar" title="Fechar" onClick={onClose} style={iconButtonStyle}><X size={15} /></button>}
      </div>

      {variant === 'full' && campaigns.length > 0 && (
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '8px 14px', borderBottom: '1px solid var(--adm-border)', flexShrink: 0 }}>
          {campaigns.map(c => (
            <button key={c.id} type="button" onClick={() => setOpenCampaignId(c.id)} style={controlStyle()}>
              <Megaphone size={13} /> {c.name} <CampaignChip status={c.status} />
            </button>
          ))}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14 }}>
        <div style={{ ...column, minHeight: '100%', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {showMemory ? <AgentMemory agentId={agentId} version={chat.version + messages.length} /> : <>
          {messages.length === 0 && (
            <p style={{ ...muted, margin: 'auto', textAlign: 'center' }}>
              {canChat ? 'Converse com o avatar. Digite / para ver os comandos.' : 'Nenhum aviso deste avatar.'}
            </p>
          )}
          {messages.map(m => {
            const mine = m.author === 'user';
            const campaign = m.campaign_id ? campaigns.find(c => c.id === m.campaign_id) : null;
            return (
              <div key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%', fontSize: '0.84rem', lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: m.author === 'system' ? 'var(--adm-text-muted)' : 'var(--adm-text-title)', padding: '8px 12px', borderRadius: 14, ...(mine ? { background: 'var(--adm-accent-bg)', borderBottomRightRadius: 4 } : { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderBottomLeftRadius: 4 }) }}>
                {m.kind === 'notice' && <div style={{ fontSize: '0.64rem', fontWeight: 800, color: '#F59E0B', textTransform: 'uppercase' }}>Aviso</div>}
                {rich(mine ? m.text : paragraphs(m.text))}
                <ChatFiles files={m.attachments || []} />
                {m.lead_id && (
                  <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('admin_open_lead', { detail: { leadId: m.lead_id } }))} style={{ ...controlStyle(), display: 'flex', marginTop: 6 }}>
                    <ExternalLink size={13} /> Abrir lead{m.leads ? `: ${m.leads.name || m.leads.code}` : ''}
                  </button>
                )}
                {campaign && (
                  <button type="button" onClick={() => setOpenCampaignId(campaign.id)} style={{ ...controlStyle(), display: 'flex', marginTop: 6 }}>
                    <Megaphone size={13} /> {campaign.status === 'draft' ? 'Conferir e iniciar' : 'Ver andamento'}: {campaign.name} <CampaignChip status={campaign.status} />
                  </button>
                )}
                <div style={{ fontSize: '0.6rem', color: 'var(--adm-text-muted)', marginTop: 3, textAlign: mine ? 'right' : 'left' }}>{when(m.created_at)}</div>
              </div>
            );
          })}
          {waiting && last && (
            <p style={muted}>{Date.now() - new Date(last.created_at).getTime() > 90_000 ? 'O avatar ainda não respondeu. Confira a ferramenta dele ou envie de novo.' : 'O avatar está pensando...'}</p>
          )}
          </>}
          <div ref={end} />
        </div>
      </div>

      <div style={{ ...column, padding: '0 12px 12px', flexShrink: 0 }}>
        {!canChat ? (
          <p style={{ ...muted, textAlign: 'center', paddingTop: 10 }}>Avisos do avatar. Não é possível responder.</p>
        ) : agent && (!agent.active || !agent.external) ? (
          <p style={{ ...muted, textAlign: 'center', paddingTop: 10 }}>{agent.external ? 'Avatar desativado. Ative em Configurações para conversar.' : 'Avatar Via API está em desenvolvimento.'}</p>
        ) : busyWith ? (
          <p style={{ ...muted, textAlign: 'center', padding: 10, borderRadius: 12, border: '1px solid var(--adm-border)' }}>
            O avatar está conversando com <strong>{busyWith}</strong>. Aguarde essa conversa terminar.
          </p>
        ) : (
          <>
            {options.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingBottom: 8 }}>
                {options.map(o => <button key={o} type="button" disabled={busy} onClick={() => void send(o)} style={controlStyle()}>{o}</button>)}
              </div>
            )}
            {suggestions.map(c => (
              <button key={c.name} type="button" onClick={() => void send(c.name)} style={{ ...controlStyle(), width: '100%', justifyContent: 'flex-start', marginBottom: 4 }}>
                <strong>{c.name}</strong> <span style={muted}>{c.help}</span>
              </button>
            ))}
            {files.map((f, i) => (
              <div key={`${f.name}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, ...muted }}>
                <Paperclip size={12} /> <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                <button type="button" aria-label="Remover anexo" onClick={() => setFiles(files.filter((_, x) => x !== i))} style={iconButtonStyle}><X size={12} /></button>
              </div>
            ))}
            <form onSubmit={e => { e.preventDefault(); void send(text, true); }} style={{ display: 'flex', alignItems: 'flex-end', gap: 8, padding: 8, borderRadius: 16, border: `1px solid ${planning ? '#8B5CF6' : training ? '#F59E0B' : 'var(--adm-border)'}`, background: 'var(--adm-bg-card)' }}>
              <input ref={fileInput} type="file" multiple hidden onChange={e => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
              <button type="button" title="Anexar arquivo ou imagem" aria-label="Anexar arquivo ou imagem" onClick={() => fileInput.current?.click()} style={{ ...iconButtonStyle, height: 34 }}><Paperclip size={15} /></button>
              {audio.recording ? (
                <>
                  <button type="button" title="Parar e anexar" aria-label="Parar e anexar" onClick={() => audio.stop()} style={{ ...iconButtonStyle, height: 34, color: '#EF4444' }}><Square size={15} /></button>
                  <button type="button" title="Descartar gravação" aria-label="Descartar gravação" onClick={() => audio.stop(true)} style={{ ...iconButtonStyle, height: 34 }}><Trash2 size={15} /></button>
                </>
              ) : (
                <button type="button" title="Gravar áudio" aria-label="Gravar áudio" onClick={() => void audio.start()} style={{ ...iconButtonStyle, height: 34 }}><Mic size={15} /></button>
              )}
              <textarea
                onPaste={e => { const pasted = Array.from(e.clipboardData.files); if (pasted.length) { e.preventDefault(); addFiles(pasted); } }}
                value={text}
                onChange={e => setText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text, true); } }}
                rows={Math.min(6, text.split('\n').length)}
                maxLength={4000}
                placeholder={audio.recording ? 'Gravando áudio...' : training ? 'Ensine algo: escreva, grave ou anexe' : planning ? 'O que vamos planejar?' : `Mensagem para ${agent?.name || 'o avatar'}`}
                aria-label="Mensagem para o avatar"
                style={{ flex: 1, minWidth: 0, resize: 'none', border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', lineHeight: 1.5, padding: '6px 4px' }}
              />
              <button type="submit" disabled={busy || audio.recording || (!text.trim() && !files.length)} title="Enviar" aria-label="Enviar" style={{ ...controlStyle(true), height: 34, width: 34, padding: 0 }}><Send size={15} /></button>
            </form>
          </>
        )}
      </div>

      {openCampaign && (
        <CampaignDialog masterId={masterId} campaign={openCampaign} funnelName={funnels.find(f => f.id === openCampaign.funnel_id)?.name || 'Funil'} onChanged={load} onClose={() => setOpenCampaignId(null)} />
      )}
    </div>
  );
};
