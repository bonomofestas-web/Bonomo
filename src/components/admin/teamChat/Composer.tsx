import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { CornerUpLeft, FileText, Loader2, Mic, Paperclip, Pencil, Send, Square, Trash2, X } from 'lucide-react';
import type { Collaborator } from '../../../types/admin';
import type { TeamAttachment, TeamMessage } from '../../../types/teamChat';
import { teamChatService } from '../../../services/teamChatService';
import { teamChatStore } from '../../../services/teamChatStore';
import { formatBytes, formatDuration, iconButtonStyle } from './teamChatUi';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { MobileKeyboard } from '../MobileKeyboard';

const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface ComposerHandle {
  addFiles: (files: File[]) => void;
  focus: () => void;
}

interface Props {
  conversationId: string;
  masterId: string;
  byId: Map<string, Collaborator>;
  replyTo: TeamMessage | null;
  editing: TeamMessage | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onError: (msg: string) => void;
}

interface Staged {
  id: string;
  file: File;
  preview?: string;
}

const draftKey = (id: string) => `f5_team_draft_${id}`;

export const Composer = React.forwardRef<ComposerHandle, Props>(({
  conversationId, masterId, byId, replyTo, editing, onCancelReply, onCancelEdit, onError,
}, ref) => {
  const [text, setText] = useState(() => {
    try { return localStorage.getItem(draftKey(conversationId)) || ''; } catch { return ''; }
  });
  const [staged, setStaged] = useState<Staged[]>([]);
  const [uploading, setUploading] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordMs, setRecordMs] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Celular: mesmo teclado proprio do WhatsApp (preferencia compartilhada em f5_custom_keyboard)
  const isMobile = useIsMobile();
  const [customKb, setCustomKb] = useState<boolean>(() => {
    try { return localStorage.getItem('f5_custom_keyboard') !== '0'; } catch { return true; }
  });
  const [kbOpen, setKbOpen] = useState(false);
  const useCustomKb = isMobile && customKb;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelRecordRef = useRef(false);

  // Rascunho por conversa
  useEffect(() => {
    try { setText(localStorage.getItem(draftKey(conversationId)) || ''); } catch { setText(''); }
    setStaged([]);
  }, [conversationId]);

  useEffect(() => {
    if (editing) {
      setText(editing.body);
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [editing]);

  useEffect(() => {
    if (replyTo) textareaRef.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  // Prévias de imagem liberadas só ao sair da tela (as removidas são liberadas na hora)
  const stagedRef = useRef<Staged[]>([]);
  stagedRef.current = staged;
  useEffect(() => () => {
    stagedRef.current.forEach(s => s.preview && URL.revokeObjectURL(s.preview));
  }, []);

  useEffect(() => () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recorderRef.current?.stream.getTracks().forEach(t => t.stop());
  }, []);

  const addFiles = (files: File[]) => {
    const ok: Staged[] = [];
    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) {
        onError(`${f.name} passa de 25 MB`);
        continue;
      }
      ok.push({ id: crypto.randomUUID(), file: f, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined });
    }
    if (ok.length) setStaged(s => [...s, ...ok].slice(0, 10));
  };

  useImperativeHandle(ref, () => ({ addFiles, focus: () => textareaRef.current?.focus() }));

  const updateText = (v: string) => {
    setText(v);
    if (!editing) {
      try {
        if (v) localStorage.setItem(draftKey(conversationId), v); else localStorage.removeItem(draftKey(conversationId));
      } catch { /* sem espaço */ }
      if (v.trim()) teamChatStore.notifyTyping(conversationId);
    }
  };

  const uploadAll = async (items: Staged[]): Promise<TeamAttachment[]> => {
    const out: TeamAttachment[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const url = await teamChatService.uploadAttachment(it.file, masterId, conversationId, pct => {
        setUploading(Math.round(((i + pct / 100) / items.length) * 100));
      });
      out.push({ url, name: it.file.name || 'arquivo', mime: it.file.type || 'application/octet-stream', size: it.file.size });
    }
    return out;
  };

  const submit = async () => {
    const body = text.trim();
    if (editing) {
      try {
        await teamChatStore.edit(editing, body);
        setText('');
        onCancelEdit();
      } catch (e) {
        onError(e instanceof Error ? e.message : 'Não foi possível editar');
      }
      return;
    }
    if (!body && staged.length === 0) return;
    if (body.length > 4000) { onError('Mensagem muito longa (máximo 4000 caracteres)'); return; }

    const replyId = replyTo?.id || null;
    const files = staged;
    setText('');
    setStaged([]);
    onCancelReply();
    try { localStorage.removeItem(draftKey(conversationId)); } catch { /* ignora */ }

    if (files.length === 0) {
      void teamChatStore.send(conversationId, { kind: 'text', body, replyToId: replyId });
      return;
    }
    try {
      setUploading(0);
      const images = files.filter(f => f.file.type.startsWith('image/'));
      const others = files.filter(f => !f.file.type.startsWith('image/'));
      let captionUsed = false;
      if (images.length) {
        const att = await uploadAll(images);
        await teamChatStore.send(conversationId, { kind: 'image', body, attachments: att, replyToId: replyId });
        captionUsed = true;
      }
      for (let i = 0; i < others.length; i++) {
        const [att] = await uploadAll([others[i]]);
        const useCaption = !captionUsed && i === 0;
        await teamChatStore.send(conversationId, {
          kind: att.mime.startsWith('audio/') ? 'audio' : 'file',
          body: useCaption ? body : '',
          attachments: [att],
          replyToId: useCaption ? replyId : null,
        });
        if (useCaption) captionUsed = true;
      }
      if (!captionUsed && body) await teamChatStore.send(conversationId, { kind: 'text', body, replyToId: replyId });
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Falha ao enviar o arquivo');
    } finally {
      setUploading(null);
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError('Este navegador não grava áudio');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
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
        const type = (rec.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(chunksRef.current, { type });
        const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `audio_${Date.now()}.${ext}`, { type });
        try {
          setUploading(0);
          const url = await teamChatService.uploadAttachment(file, masterId, conversationId, pct => setUploading(pct));
          await teamChatStore.send(conversationId, {
            kind: 'audio', body: '', replyToId: replyTo?.id || null,
            attachments: [{ url, name: file.name, mime: type, size: file.size, durationMs: duration }],
          });
          onCancelReply();
        } catch (e) {
          onError(e instanceof Error ? e.message : 'Falha ao enviar o áudio');
        } finally {
          setUploading(null);
        }
      };
      recorderRef.current = rec;
      recordStartRef.current = Date.now();
      rec.start();
      setRecording(true);
      recordTimerRef.current = setInterval(() => setRecordMs(Date.now() - recordStartRef.current), 250);
    } catch {
      onError('Permita o uso do microfone para gravar áudio');
    }
  };

  const stopRecording = (cancel: boolean) => {
    cancelRecordRef.current = cancel;
    recorderRef.current?.stop();
    recorderRef.current = null;
  };

  const banner = (editing || replyTo) && (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 10, background: 'var(--adm-bg-input)', borderLeft: '3px solid var(--adm-accent)', marginBottom: 6 }}>
      {editing ? <Pencil size={14} color="var(--adm-accent)" /> : <CornerUpLeft size={14} color="var(--adm-accent)" />}
      <div style={{ flex: 1, minWidth: 0, fontSize: '0.74rem' }}>
        <div style={{ fontWeight: 700, color: 'var(--adm-text-title)' }}>
          {editing ? 'Editando mensagem' : `Respondendo ${(replyTo?.senderId && byId.get(replyTo.senderId)?.name) || ''}`}
        </div>
        <div style={{ color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {(editing || replyTo)?.body || 'Anexo'}
        </div>
      </div>
      <button type="button" style={{ ...iconButtonStyle, width: 26, height: 26 }} onClick={() => { if (editing) { setText(''); onCancelEdit(); } else onCancelReply(); }} title="Cancelar">
        <X size={14} />
      </button>
    </div>
  );

  return (
    <div style={{ padding: '10px 14px calc(14px + env(safe-area-inset-bottom, 0px))', marginBottom: kbOpen ? 'var(--f5-kb-h, 0px)' : 0, borderTop: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
      {useCustomKb && kbOpen && createPortal(
        <MobileKeyboard
          editorRef={textareaRef}
          isDarkMode={document.body.classList.contains('admin-theme-dark')}
          onHide={() => { setKbOpen(false); textareaRef.current?.blur(); }}
          onUseNative={() => {
            setCustomKb(false);
            try { localStorage.setItem('f5_custom_keyboard', '0'); } catch { /* ignora */ }
            setKbOpen(false);
            requestAnimationFrame(() => textareaRef.current?.focus());
          }}
        />,
        document.body
      )}
      {banner}

      {staged.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          {staged.map(s => (
            <div key={s.id} style={{ position: 'relative', border: '1px solid var(--adm-border)', borderRadius: 10, overflow: 'hidden', background: 'var(--adm-bg-input)' }}>
              {s.preview ? (
                <img src={s.preview} alt={s.file.name} style={{ width: 72, height: 72, objectFit: 'cover', display: 'block' }} />
              ) : (
                <div style={{ width: 150, height: 72, padding: 8, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2, boxSizing: 'border-box' }}>
                  <FileText size={16} color="var(--adm-accent)" />
                  <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.file.name}</span>
                  <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>{formatBytes(s.file.size)}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  if (s.preview) URL.revokeObjectURL(s.preview);
                  setStaged(list => list.filter(x => x.id !== s.id));
                }}
                style={{ position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.6)', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title="Remover"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {uploading !== null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginBottom: 6 }}>
          <Loader2 size={13} className="animate-spin" /> Enviando arquivo... {uploading}%
        </div>
      )}

      {recording ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px' }}>
          <button type="button" style={iconButtonStyle} onClick={() => stopRecording(true)} title="Descartar áudio"><Trash2 size={17} /></button>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#EF4444', animation: 'pulse 1.2s infinite' }} />
          <span style={{ flex: 1, fontSize: '0.84rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Gravando {formatDuration(recordMs)}</span>
          <button type="button" onClick={() => stopRecording(false)} title="Enviar áudio" style={{ ...iconButtonStyle, background: 'var(--adm-accent)', color: '#FFF', borderRadius: '50%' }}>
            <Square size={14} />
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
          {!editing && (
            <>
              <button type="button" style={iconButtonStyle} onClick={() => fileInputRef.current?.click()} title="Anexar arquivo ou imagem">
                <Paperclip size={18} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                onChange={e => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }}
              />
            </>
          )}
          <textarea
            ref={textareaRef}
            value={text}
            rows={1}
            placeholder={editing ? 'Edite a mensagem' : 'Escreva uma mensagem'}
            onChange={e => updateText(e.target.value)}
            inputMode={useCustomKb ? 'none' : undefined}
            onFocus={() => { if (useCustomKb) setKbOpen(true); }}
            onBlur={() => setKbOpen(false)}
            onPaste={e => {
              const files = Array.from(e.clipboardData.files || []);
              if (files.length) { e.preventDefault(); addFiles(files); }
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              } else if (e.key === 'Escape') {
                if (editing) { setText(''); onCancelEdit(); } else if (replyTo) onCancelReply();
              }
            }}
            style={{
              flex: 1, resize: 'none', minHeight: 38, maxHeight: 160, padding: '9px 12px', borderRadius: 12,
              border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)',
              fontSize: '0.86rem', fontFamily: 'inherit', lineHeight: 1.4, outline: 'none', boxSizing: 'border-box',
            }}
          />
          {text.trim() || staged.length > 0 || editing ? (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={uploading !== null}
              title={editing ? 'Salvar' : 'Enviar'}
              style={{ ...iconButtonStyle, width: 38, height: 38, background: 'var(--adm-accent)', color: '#FFF', borderRadius: '50%' }}
            >
              <Send size={16} />
            </button>
          ) : (
            <button type="button" onClick={() => void startRecording()} disabled={uploading !== null} title="Gravar áudio" style={{ ...iconButtonStyle, width: 38, height: 38 }}>
              <Mic size={18} />
            </button>
          )}
        </div>
      )}
    </div>
  );
});
Composer.displayName = 'Composer';
