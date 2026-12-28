import React, { useState } from 'react';
import { AlertCircle, Check, CheckCheck, ChevronDown, Clock, Copy, CornerUpLeft, Download, FileText, Forward, Pencil, RotateCcw, SmilePlus, Trash2, X } from 'lucide-react';
import type { Collaborator } from '../../../types/admin';
import type { TeamConversation, TeamMessage, TeamReactionKey } from '../../../types/teamChat';
import { TEAM_REACTION_KEYS } from '../../../types/teamChat';
import { REACTION_META, TeamAvatar, formatBytes, formatDuration } from './teamChatUi';

interface Props {
  message: TeamMessage;
  conversation: TeamConversation;
  myId: string;
  byId: Map<string, Collaborator>;
  replyTo?: TeamMessage | null;
  showAuthor: boolean;
  /** Ultima bolha do bloco do mesmo autor (recebe o canto de cauda). */
  isLastInGroup?: boolean;
  onReply: (m: TeamMessage) => void;
  onEdit: (m: TeamMessage) => void;
  onDelete: (m: TeamMessage) => void;
  onReact: (m: TeamMessage, r: TeamReactionKey) => void;
  onRetry: (m: TeamMessage) => void;
  onDiscard: (m: TeamMessage) => void;
  onJumpTo: (id: string) => void;
  onOpenImage: (url: string) => void;
  onForward: (m: TeamMessage) => void;
  onCopied?: () => void;
}

const linkify = (text: string): React.ReactNode[] => {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) => (/^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline', wordBreak: 'break-all' }}>{p}</a>
    : <React.Fragment key={i}>{p}</React.Fragment>));
};

export const MessageBubble: React.FC<Props> = ({
  message, conversation, myId, byId, replyTo, showAuthor, isLastInGroup = true,
  onReply, onEdit, onDelete, onReact, onRetry, onDiscard, onJumpTo, onOpenImage, onForward, onCopied,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [readersOpen, setReadersOpen] = useState(false);
  const mine = message.senderId === myId;
  const sender = message.senderId ? byId.get(message.senderId) : undefined;
  const deleted = Boolean(message.deletedAt);
  const time = new Date(message.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  if (message.kind === 'system') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0' }}>
        <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', padding: '3px 10px', borderRadius: 999 }}>
          {(sender?.name || 'Alguém')} {message.body}
        </span>
      </div>
    );
  }

  // Quem já leu (outros membros com last_read_at >= envio)
  const readers = mine
    ? conversation.members.filter(m => m.collaboratorId !== myId && m.lastReadAt && m.lastReadAt >= message.createdAt)
    : [];
  const othersCount = conversation.members.filter(m => m.collaboratorId !== myId).length;
  const allRead = othersCount > 0 && readers.length >= othersCount;

  const grouped = new Map<TeamReactionKey, string[]>();
  for (const r of message.reactions) {
    grouped.set(r.reaction, [...(grouped.get(r.reaction) || []), r.collaboratorId]);
  }

  const bubbleBg = mine ? 'var(--adm-accent)' : 'var(--adm-bg-card)';
  const bubbleColor = mine ? '#FFFFFF' : 'var(--adm-text-title)';
  const images = message.attachments.filter(a => a.mime.startsWith('image/'));
  const audios = message.attachments.filter(a => a.mime.startsWith('audio/'));
  const files = message.attachments.filter(a => !a.mime.startsWith('image/') && !a.mime.startsWith('audio/'));

  const actionBtn: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 8,
    border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-muted)', cursor: 'pointer',
  };

  return (
    <div
      id={`team-msg-${message.id}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setPickerOpen(false); setReadersOpen(false); setMenuOpen(false); }}
      style={{ display: 'flex', flexDirection: mine ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 8, margin: showAuthor ? '14px 0 1px' : '1px 0', position: 'relative' }}
    >
      {!mine && conversation.kind === 'group' && (
        <div style={{ width: 28 }}>{showAuthor && <TeamAvatar collaborator={sender} size={28} />}</div>
      )}

      <div style={{ maxWidth: 'min(80%, 560px)', display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {!mine && conversation.kind === 'group' && showAuthor && (
          <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-accent)', margin: '0 0 3px 4px' }}>{sender?.name || 'Ex-colaborador'}</span>
        )}

        <div style={{
          background: deleted ? 'transparent' : bubbleBg,
          color: deleted ? 'var(--adm-text-muted)' : bubbleColor,
          border: deleted ? '1px dashed var(--adm-border)' : mine ? 'none' : '1px solid var(--adm-border)',
          // Cantos por posicao no bloco: o lado do autor fica mais reto no meio do bloco e com cauda na ultima bolha
          borderRadius: mine
            ? `18px ${showAuthor ? 18 : 6}px ${isLastInGroup ? 4 : 6}px 18px`
            : `${showAuthor ? 18 : 6}px 18px 18px ${isLastInGroup ? 4 : 6}px`,
          padding: images.length > 0 && !message.body ? 4 : '8px 12px',
          fontSize: '0.86rem', lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          opacity: message.pending ? 0.7 : 1,
          boxShadow: deleted ? 'none' : '0 1px 2px rgba(0,0,0,0.08)',
        }}>
          {deleted ? (
            <span style={{ fontStyle: 'italic', fontSize: '0.8rem' }}>Mensagem apagada</span>
          ) : (
            <>
              {message.forwarded && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontStyle: 'italic', opacity: 0.8, marginBottom: 3 }}>
                  <Forward size={11} /> Encaminhada
                </div>
              )}
              {replyTo && (
                <button
                  type="button"
                  onClick={() => onJumpTo(replyTo.id)}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', marginBottom: 6,
                    background: mine ? 'rgba(255,255,255,0.16)' : 'var(--adm-bg-input)', border: 'none',
                    borderLeft: `3px solid ${mine ? '#FFFFFF' : 'var(--adm-accent)'}`, borderRadius: 8, padding: '5px 8px',
                    color: 'inherit', fontSize: '0.74rem',
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: 1 }}>{(replyTo.senderId && byId.get(replyTo.senderId)?.name) || 'Mensagem'}</div>
                  <div style={{ opacity: 0.85, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {replyTo.deletedAt ? 'Mensagem apagada' : replyTo.body || (replyTo.kind === 'audio' ? 'Áudio' : replyTo.kind === 'image' ? 'Imagem' : 'Arquivo')}
                  </div>
                </button>
              )}

              {images.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: images.length > 1 ? '1fr 1fr' : '1fr', gap: 4, marginBottom: message.body ? 6 : 0 }}>
                  {images.map(img => (
                    <img
                      key={img.url}
                      src={img.url}
                      alt={img.name}
                      onClick={() => onOpenImage(img.url)}
                      style={{ width: '100%', maxWidth: 320, maxHeight: 320, objectFit: 'cover', borderRadius: 10, cursor: 'zoom-in', display: 'block' }}
                    />
                  ))}
                </div>
              )}

              {audios.map(a => (
                <div key={a.url} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 220 }}>
                  <audio controls preload="metadata" src={a.url} style={{ width: 240, height: 36 }} />
                  {a.durationMs ? <span style={{ fontSize: '0.66rem', opacity: 0.8 }}>{formatDuration(a.durationMs)}</span> : null}
                </div>
              ))}

              {files.map(f => (
                <a
                  key={f.url}
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 10, marginBottom: message.body ? 6 : 0,
                    background: mine ? 'rgba(255,255,255,0.16)' : 'var(--adm-bg-input)', color: 'inherit', textDecoration: 'none',
                  }}
                >
                  <FileText size={18} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                    <span style={{ fontSize: '0.68rem', opacity: 0.8 }}>{formatBytes(f.size)}</span>
                  </span>
                  <Download size={15} />
                </a>
              ))}

              {message.body && <div style={{ padding: images.length > 0 && !files.length ? '0 8px 4px' : 0 }}>{linkify(message.body)}</div>}
            </>
          )}
        </div>

        {grouped.size > 0 && (
          <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
            {[...grouped.entries()].map(([key, who]) => {
              const meta = REACTION_META[key];
              const Icon = meta.icon;
              const iReacted = who.includes(myId);
              return (
                <button
                  key={key}
                  type="button"
                  title={`${meta.label}: ${who.map(id => byId.get(id)?.name || 'Alguém').join(', ')}`}
                  onClick={() => onReact(message, key)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 999, cursor: 'pointer',
                    border: `1px solid ${iReacted ? meta.color : 'var(--adm-border)'}`,
                    background: iReacted ? `${meta.color}22` : 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.7rem', fontWeight: 700,
                  }}
                >
                  <Icon size={12} color={meta.color} /> {who.length}
                </button>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2, fontSize: '0.64rem', color: 'var(--adm-text-muted)', position: 'relative' }}>
          {message.editedAt && !deleted && <span>editada</span>}
          <span>{time}</span>
          {mine && !deleted && (
            message.failed ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#EF4444' }}>
                <AlertCircle size={12} /> Não enviada
                <button type="button" onClick={() => onRetry(message)} title="Tentar de novo" style={{ ...actionBtn, width: 20, height: 20 }}><RotateCcw size={11} /></button>
                <button type="button" onClick={() => onDiscard(message)} title="Descartar" style={{ ...actionBtn, width: 20, height: 20 }}><X size={11} /></button>
              </span>
            ) : message.pending ? (
              <Clock size={12} />
            ) : (
              <button
                type="button"
                onClick={() => conversation.kind === 'group' && setReadersOpen(o => !o)}
                title={allRead ? 'Lida' : readers.length > 0 ? `Lida por ${readers.length}` : 'Enviada'}
                style={{ background: 'none', border: 'none', padding: 0, cursor: conversation.kind === 'group' ? 'pointer' : 'default', display: 'inline-flex', color: allRead ? 'var(--brand, #14A9D7)' : 'var(--adm-text-muted)' }}
              >
                {readers.length > 0 ? <CheckCheck size={13} /> : <Check size={13} />}
              </button>
            )
          )}
          {readersOpen && (
            <div style={{
              position: 'absolute', bottom: 18, right: 0, zIndex: 20, minWidth: 180, padding: 8, borderRadius: 10,
              background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
            }}>
              <div style={{ fontWeight: 700, fontSize: '0.7rem', color: 'var(--adm-text-title)', marginBottom: 4 }}>Lida por</div>
              {readers.length === 0 && <div style={{ fontSize: '0.7rem' }}>Ninguém ainda</div>}
              {readers.map(r => (
                <div key={r.collaboratorId} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', fontSize: '0.72rem', color: 'var(--adm-text-title)' }}>
                  <TeamAvatar collaborator={byId.get(r.collaboratorId)} size={18} /> {byId.get(r.collaboratorId)?.name || 'Alguém'}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {hover && !deleted && !message.pending && !message.failed && (
        <div style={{ display: 'flex', gap: 4, alignSelf: 'center', position: 'relative' }}>
          <button type="button" style={actionBtn} title="Reagir" onClick={() => { setMenuOpen(false); setPickerOpen(o => !o); }}><SmilePlus size={13} /></button>
          <button type="button" style={actionBtn} title="Mais opções" onClick={() => { setPickerOpen(false); setMenuOpen(o => !o); }}><ChevronDown size={14} /></button>
          {menuOpen && (
            <div style={{
              position: 'absolute', top: 30, [mine ? 'right' : 'left']: 0, zIndex: 25, minWidth: 170, padding: 4, borderRadius: 12,
              background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', boxShadow: '0 10px 28px rgba(0,0,0,0.25)',
            }}>
              {[
                { key: 'reply', label: 'Responder', icon: CornerUpLeft, show: true, run: () => onReply(message) },
                { key: 'copy', label: 'Copiar', icon: Copy, show: Boolean(message.body), run: () => { void navigator.clipboard?.writeText(message.body).then(() => onCopied?.()); } },
                { key: 'react', label: 'Reagir', icon: SmilePlus, show: true, run: () => setPickerOpen(true) },
                { key: 'forward', label: 'Encaminhar', icon: Forward, show: true, run: () => onForward(message) },
                { key: 'edit', label: 'Editar', icon: Pencil, show: mine && message.kind === 'text', run: () => onEdit(message) },
                { key: 'delete', label: 'Apagar', icon: Trash2, show: mine, run: () => onDelete(message), danger: true },
              ].filter(o => o.show).map(o => {
                const Icon = o.icon;
                return (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => { setMenuOpen(false); o.run(); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '7px 10px', border: 'none', borderRadius: 8,
                      background: 'transparent', cursor: 'pointer', fontSize: '0.8rem', textAlign: 'left',
                      color: (o as { danger?: boolean }).danger ? '#EF4444' : 'var(--adm-text-title)',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = 'var(--adm-bg-input)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                  >
                    <Icon size={15} /> {o.label}
                  </button>
                );
              })}
            </div>
          )}
          {pickerOpen && (
            <div style={{
              position: 'absolute', bottom: 32, [mine ? 'right' : 'left']: 0, zIndex: 20, display: 'flex', gap: 2, padding: 4,
              borderRadius: 12, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
            }}>
              {TEAM_REACTION_KEYS.map(k => {
                const meta = REACTION_META[k];
                const Icon = meta.icon;
                return (
                  <button
                    key={k}
                    type="button"
                    title={meta.label}
                    onClick={() => { onReact(message, k); setPickerOpen(false); }}
                    style={{ ...actionBtn, border: 'none', width: 30, height: 30 }}
                  >
                    <Icon size={16} color={meta.color} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
