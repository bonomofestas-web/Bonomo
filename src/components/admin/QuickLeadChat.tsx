import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Check, CheckCheck, CircleSlash, Clock, ExternalLink, FileText, Forward, Loader2, Mic, Paperclip, Send, Smile, Square, Trash2, Upload, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../context/AdminStateContext';
import { isCollaboratorAssignedToLead, isManagerLike } from '../../utils/funnelResponsibility';
import { formatPhone } from '../../utils/phoneFormatter';
import {
  cleanSenderName, closeLeadConversation, mediaKindOfFile, reactToLeadMessage, resolveLeadSender, sendToLead,
} from '../../utils/leadMessaging';
import { WA_EMOJI_GRID, WaMessageMenu, WaReactions } from './whatsapp/WaMessageMenu';
import { WaForwardModal } from './whatsapp/WaForwardModal';
import { WaSaveHistoryModal } from './whatsapp/WaSaveHistoryModal';
import type { Lead, LeadActivity } from '../../types/admin';

/**
 * Conversa rápida de WhatsApp a partir do Acesso Rápido (topo do portal).
 * Texto, emoji, foto, vídeo, documento, áudio gravado, reagir, encaminhar, salvar no histórico e encerrar.
 * Mesmas regras de número do Workspace (utils/leadMessaging).
 */

const drafts = new Map<string, string>();
const MAX_FILE_BYTES = 60 * 1024 * 1024;

const isIncoming = (a: LeadActivity) => a.metadata?.fromMe === false || /recebid|compartilhad/i.test(a.title || '');
const isSessionEnd = (a: LeadActivity) => a.metadata?.isSessionEnd === true || /conversa encerrada/i.test(a.title || '');
const MEDIA_LABELS = new Set(['Foto', 'Vídeo', 'Mensagem de voz', 'Figurinha', 'Documento', 'Arquivo de mídia', 'Áudio']);

interface Props {
  lead: Lead;
  anchor: DOMRect;
  onClose: () => void;
  onOpenFull: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export const QuickLeadChat: React.FC<Props> = ({ lead, anchor, onClose, onOpenFull, onMouseEnter, onMouseLeave }) => {
  const {
    sources, funnels, venueShareMembership, currentUser, viewingAsCollaborator,
    updateLeadData, updateLeadActivity, markLeadAsRead, prefetchLeadConversations,
  } = useAdminState();
  const effectiveUser = viewingAsCollaborator || currentUser;
  const ctx = { sources, funnels, venueShareMembership, currentUser, updateLeadData, updateLeadActivity };
  const [text, setText] = useState(() => drafts.get(lead.id) || '');
  const [loading, setLoading] = useState(!(lead.activities && lead.activities.length > 0));
  const [hovered, setHovered] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [staged, setStaged] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordMs, setRecordMs] = useState(0);
  const [forwardAct, setForwardAct] = useState<LeadActivity | null>(null);
  const [historyAct, setHistoryAct] = useState<LeadActivity | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelRecordRef = useRef(false);

  useEffect(() => {
    if ((lead.unreadCount || 0) > 0) void markLeadAsRead(lead.id);
    if (!(lead.activities && lead.activities.length > 0)) {
      prefetchLeadConversations([lead.id], 30).finally(() => setLoading(false));
    }
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [lead.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if ((lead.unreadCount || 0) > 0) void markLeadAsRead(lead.id);
  }, [lead.unreadCount]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recorderRef.current?.stream.getTracks().forEach(t => t.stop());
  }, []);

  const messages = useMemo(
    () => (lead.activities || []).filter(a => a.type === 'contact').slice(-40),
    [lead.activities],
  );

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const sender = useMemo(() => resolveLeadSender(lead, sources, funnels, venueShareMembership), [sources, funnels, venueShareMembership, lead]);
  const canSend = Boolean(effectiveUser && (isManagerLike(effectiveUser) || isCollaboratorAssignedToLead(lead, effectiveUser)));
  // Com modal, gravação ou envio em andamento o pop-up não fecha ao tirar o mouse
  const locked = Boolean(forwardAct || historyAct || recording || uploading);

  const sendText = async () => {
    const body = text.trim();
    if (!body) return;
    if (!canSend) { toast.warning('Só o responsável pelo lead (ou a gestão) pode responder.'); return; }
    setText('');
    drafts.delete(lead.id);
    setEmojiOpen(false);
    await sendToLead(ctx, lead, { kind: 'text', text: body });
  };

  // Arquivo solto/colado/escolhido fica anexado aguardando o envio (a mensagem digitada vira legenda)
  const stageFiles = (files: File[]) => {
    if (!canSend) { toast.warning('Só o responsável pelo lead (ou a gestão) pode responder.'); return; }
    const ok = files.filter(f => { if (f.size > MAX_FILE_BYTES) { toast.error(`${f.name} passa de 60 MB`); return false; } return true; });
    if (ok.length) { setStaged(prev => [...prev, ...ok].slice(0, 10)); inputRef.current?.focus(); }
  };
  const sendStaged = async () => { const files = staged; setStaged([]); await sendFiles(files); };

  const sendFiles = async (files: File[]) => {
    if (!canSend) { toast.warning('Só o responsável pelo lead (ou a gestão) pode responder.'); return; }
    const caption = text.trim();
    setUploading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (f.size > MAX_FILE_BYTES) { toast.error(`${f.name} passa de 60 MB`); continue; }
        const kind = mediaKindOfFile(f);
        // Legenda vai junto do primeiro arquivo que aceita legenda (foto, vídeo, documento)
        const useCaption = i === 0 && caption && kind !== 'audio';
        await sendToLead(ctx, lead, { kind, file: f, fileName: f.name, text: useCaption ? caption : '' });
        if (useCaption) { setText(''); drafts.delete(lead.id); }
      }
    } finally {
      setUploading(false);
    }
  };

  const startRecording = async () => {
    if (!canSend) { toast.warning('Só o responsável pelo lead (ou a gestão) pode responder.'); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast.error('Este navegador não grava áudio'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/ogg; codecs=opus', 'audio/webm; codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      cancelRecordRef.current = false;
      rec.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const duration = Date.now() - recordStartRef.current;
        setRecording(false);
        setRecordMs(0);
        if (cancelRecordRef.current || duration < 700) return;
        const type = (rec.mimeType || 'audio/ogg').split(';')[0];
        const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([new Blob(chunksRef.current, { type })], `voice_${Date.now()}.${ext}`, { type });
        setUploading(true);
        try {
          await sendToLead(ctx, lead, { kind: 'voice', file, fileName: file.name, durationMs: duration });
        } finally {
          setUploading(false);
        }
      };
      recorderRef.current = rec;
      recordStartRef.current = Date.now();
      rec.start();
      setRecording(true);
      recordTimerRef.current = setInterval(() => setRecordMs(Date.now() - recordStartRef.current), 250);
    } catch {
      toast.error('Permita o uso do microfone para gravar áudio');
    }
  };

  const stopRecording = (cancel: boolean) => {
    cancelRecordRef.current = cancel;
    recorderRef.current?.stop();
    recorderRef.current = null;
  };

  const closeConversation = () => {
    if (!canSend) { toast.warning('Só o responsável pelo lead (ou a gestão) pode encerrar.'); return; }
    closeLeadConversation(ctx, lead);
    toast.success('Conversa encerrada');
  };

  const isPhone = window.innerWidth <= 768;
  const width = isPhone ? window.innerWidth - 16 : 400;
  const height: number | string = isPhone ? 'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 16px)' : Math.min(560, window.innerHeight - anchor.bottom - 20);
  const left = isPhone ? 8 : Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8));
  const top: number | string = isPhone ? 'calc(env(safe-area-inset-top, 0px) + 8px)' : anchor.bottom + 8;
  const fmt = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const iconBtn: React.CSSProperties = { width: 34, height: 34, borderRadius: 10, border: 'none', background: 'transparent', color: 'var(--adm-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 };

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={() => { if (!locked) onMouseLeave(); }}
      onKeyDown={e => { if (e.key === 'Escape' && !locked) onClose(); }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false); }}
      onDrop={e => { setDragOver(false); const f = Array.from(e.dataTransfer.files || []); if (f.length) { e.preventDefault(); stageFiles(f); } }}
      style={{
        position: 'fixed', top, left, width, height, zIndex: 1050, display: 'flex', flexDirection: 'column',
        background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, overflow: 'hidden',
        boxShadow: '0 18px 48px rgba(0,0,0,0.38)', fontFamily: "'Inter', sans-serif",
      }}
    >
      {dragOver && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(16,185,129,0.12)', border: '2px dashed #10B981', borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: '#10B981', fontWeight: 800, gap: 8 }}>
          <Upload size={20} /> Solte para anexar
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderBottom: '1px solid var(--adm-border)' }}>
        {lead.avatarUrl ? (
          <img src={lead.avatarUrl} alt={lead.name} style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover' }} />
        ) : (
          <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'rgba(16,185,129,0.15)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.72rem' }}>
            {(lead.name || 'L').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()}
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lead.name || lead.code}</div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {formatPhone(lead.phone || '')}{sender ? ` · via ${cleanSenderName(sender)}` : ''}
          </div>
        </div>
        <button type="button" onClick={closeConversation} title="Marcar a conversa como encerrada" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
          <CircleSlash size={12} /> Encerrar
        </button>
        <button type="button" onClick={onOpenFull} title="Abrir conversa completa" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
          <ExternalLink size={12} /> Completa
        </button>
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--adm-bg-app)' }}>
        {loading && messages.length === 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 20, color: 'var(--adm-text-muted)' }}><Loader2 size={16} className="animate-spin" /></div>
        )}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--adm-text-muted)', padding: 20 }}>Sem mensagens ainda.</div>
        )}
        {messages.map(m => {
          if (isSessionEnd(m)) {
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: 'center', margin: '4px 0' }}>
                <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', padding: '2px 10px', borderRadius: 999 }}>
                  {m.text || 'Conversa encerrada'}
                </span>
              </div>
            );
          }
          const incoming = isIncoming(m);
          const time = new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
          const shownText = m.mediaUrl && MEDIA_LABELS.has(String(m.text || '').trim()) ? '' : m.text;
          const forwarded = Boolean(m.metadata?.isForwarded);
          return (
            <div key={m.id} onMouseEnter={() => setHovered(m.id)} onMouseLeave={() => setHovered(h => (h === m.id ? null : h))}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexDirection: incoming ? 'row' : 'row-reverse' }}>
                <div style={{
                  maxWidth: '78%', padding: '6px 10px', borderRadius: incoming ? '12px 12px 12px 4px' : '12px 12px 4px 12px',
                  background: incoming ? 'var(--adm-bg-card)' : 'rgba(16,185,129,0.16)', border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-title)', fontSize: '0.8rem', lineHeight: 1.4, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                }}>
                  {forwarded && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.66rem', fontStyle: 'italic', color: 'var(--adm-text-muted)', marginBottom: 2 }}>
                      <Forward size={10} /> Encaminhada
                    </div>
                  )}
                  {m.mediaUrl && (m.mediaType === 'image' || m.mediaType === 'sticker') && (
                    <a href={m.mediaUrl} target="_blank" rel="noopener noreferrer">
                      <img src={m.mediaUrl} alt="" style={{ display: 'block', maxWidth: 220, maxHeight: 220, borderRadius: 8, objectFit: 'cover', marginBottom: shownText ? 4 : 0 }} />
                    </a>
                  )}
                  {m.mediaUrl && m.mediaType === 'video' && (
                    <video src={m.mediaUrl} controls preload="metadata" style={{ display: 'block', maxWidth: 240, borderRadius: 8, marginBottom: shownText ? 4 : 0 }} />
                  )}
                  {m.mediaUrl && m.mediaType === 'audio' && (
                    <audio src={m.mediaUrl} controls preload="metadata" style={{ width: 230, height: 34 }} />
                  )}
                  {m.mediaUrl && m.mediaType === 'document' && (
                    <a href={m.mediaUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'inherit', textDecoration: 'none', padding: '4px 0', marginBottom: shownText ? 4 : 0 }}>
                      <FileText size={16} /> <span style={{ fontWeight: 600 }}>{m.metadata?.fileName || 'Documento'}</span>
                    </a>
                  )}
                  {shownText && <div>{shownText}</div>}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3, fontSize: '0.62rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>
                    {time}
                    {!incoming && (m.status === 'sending' ? <Clock size={11} /> : m.status === 'failed' ? <AlertCircle size={11} color="#EF4444" /> : m.status === 'read' ? <CheckCheck size={11} color="var(--brand, #14A9D7)" /> : m.status === 'delivered' ? <CheckCheck size={11} /> : <Check size={11} />)}
                  </div>
                </div>
                {hovered === m.id && m.status !== 'sending' && (
                  <WaMessageMenu
                    act={m}
                    canReact={incoming}
                    align={incoming ? 'left' : 'right'}
                    onReact={emoji => { void reactToLeadMessage(ctx, lead, m, emoji); }}
                    onForward={() => setForwardAct(m)}
                    onSaveToHistory={() => setHistoryAct(m)}
                    onCopied={() => toast.success('Mensagem copiada')}
                  />
                )}
              </div>
              <WaReactions act={m} align={incoming ? 'left' : 'right'} />
            </div>
          );
        })}
      </div>

      {emojiOpen && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 2, padding: 8, borderTop: '1px solid var(--adm-border)', maxHeight: 150, overflowY: 'auto', background: 'var(--adm-bg-card)' }}>
          {WA_EMOJI_GRID.map(e => (
            <button
              key={e}
              type="button"
              onClick={() => { const next = text + e; setText(next); drafts.set(lead.id, next); inputRef.current?.focus(); }}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '1.15rem', padding: 3, borderRadius: 6, lineHeight: 1 }}
            >
              {e}
            </button>
          ))}
        </div>
      )}

      {staged.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '8px 12px 0', borderTop: '1px solid var(--adm-border)' }}>
          {staged.map((f, i) => (
            <span key={`${f.name}-${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, maxWidth: 170, padding: '3px 8px', borderRadius: 999, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', fontSize: '0.7rem', color: 'var(--adm-text-title)' }}>
              <Paperclip size={11} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
              <button type="button" aria-label="Remover anexo" onClick={() => setStaged(staged.filter((_, x) => x !== i))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'flex', color: 'var(--adm-text-muted)' }}><X size={11} /></button>
            </span>
          ))}
        </div>
      )}

      {uploading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: '0.72rem', color: 'var(--adm-text-muted)', borderTop: '1px solid var(--adm-border)' }}>
          <Loader2 size={12} className="animate-spin" /> Enviando arquivo...
        </div>
      )}

      {recording ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" style={iconBtn} onClick={() => stopRecording(true)} title="Descartar áudio"><Trash2 size={17} /></button>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#EF4444' }} />
          <span style={{ flex: 1, fontSize: '0.84rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Gravando {fmt(recordMs)}</span>
          <button type="button" onClick={() => stopRecording(false)} title="Enviar áudio" style={{ width: 36, height: 36, borderRadius: '50%', border: 'none', background: '#10B981', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Square size={13} />
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, padding: 10, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" style={{ ...iconBtn, color: emojiOpen ? '#10B981' : 'var(--adm-text-muted)' }} onClick={() => setEmojiOpen(o => !o)} title="Emoji" disabled={!canSend}><Smile size={18} /></button>
          <button type="button" style={iconBtn} onClick={() => fileRef.current?.click()} title="Foto, vídeo ou documento" disabled={!canSend || uploading}><Paperclip size={18} /></button>
          <input ref={fileRef} type="file" multiple hidden onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) stageFiles(f); }} />
          <textarea
            ref={inputRef}
            value={text}
            rows={1}
            disabled={!canSend}
            placeholder={canSend ? 'Mensagem (Enter envia)' : 'Somente o responsável pode responder'}
            onChange={e => { setText(e.target.value); drafts.set(lead.id, e.target.value); }}
            onPaste={e => { const f = Array.from(e.clipboardData.files || []); if (f.length) { e.preventDefault(); stageFiles(f); } }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (staged.length) void sendStaged(); else void sendText(); }
            }}
            style={{
              flex: 1, resize: 'none', maxHeight: 110, minHeight: 36, padding: '8px 10px', borderRadius: 10, boxSizing: 'border-box',
              border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)',
              fontSize: '0.82rem', fontFamily: 'inherit', outline: 'none',
            }}
          />
          {text.trim() || staged.length ? (
            <button type="button" onClick={() => (staged.length ? void sendStaged() : void sendText())} disabled={!canSend} title="Enviar" style={{ width: 36, height: 36, borderRadius: '50%', border: 'none', background: '#10B981', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Send size={15} />
            </button>
          ) : (
            <button type="button" onClick={() => void startRecording()} disabled={!canSend || uploading} title="Gravar áudio" style={{ ...iconBtn, width: 36, height: 36 }}>
              <Mic size={18} />
            </button>
          )}
        </div>
      )}

      {forwardAct && <WaForwardModal act={forwardAct} fromLeadId={lead.id} onClose={() => setForwardAct(null)} />}
      {historyAct && <WaSaveHistoryModal act={historyAct} lead={lead} onClose={() => setHistoryAct(null)} />}
    </div>
  );
};
