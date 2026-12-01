import React, { useState } from 'react';
import { AlertCircle, Check, CheckCheck, Clock, CornerUpLeft, Download, FileText, Pencil, RotateCcw, SmilePlus, Trash2, X } from 'lucide-react';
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
  onReply: (m: TeamMessage) => void;
  onEdit: (m: TeamMessage) => void;
  onDelete: (m: TeamMessage) => void;
  onReact: (m: TeamMessage, r: TeamReactionKey) => void;
  onRetry: (m: TeamMessage) => void;
  onDiscard: (m: TeamMessage) => void;
  onJumpTo: (id: string) => void;
  onOpenImage: (url: string) => void;
}

const linkify = (text: string): React.ReactNode[] => {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) => (/^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline', wordBreak: 'break-all' }}>{p}</a>
    : <React.Fragment key={i}>{p}</React.Fragment>));
};

export const MessageBubble: React.FC<Props> = ({
  message, conversation, myId, byId, replyTo, showAuthor,
  onReply, onEdit, onDelete, onReact, onRetry, onDiscard, onJumpTo, onOpenImage,
}) => {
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
      onMouseLeave={() => { setHover(false); setPickerOpen(false); setReadersOpen(false); }}
      style={{ display: 'flex', flexDirection: mine ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 8, margin: showAuthor ? '10px 0 2px' : '2px 0', position: 'relative' }}
    >
      {!mine && conversation.kind === 'group' && (
        <div style={{ width: 28 }}>{showAuthor && <TeamAvatar collaborator={sender} size={28} />}</div>
      )}

      <div style={{ maxWidth: 'min(72%, 560px)', display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {!mine && conversation.kind === 'group' && showAuthor && (
          <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-accent)', margin: '0 0 3px 4px' }}>{sender?.name || 'Ex-colaborador'}</span>
        )}

        <div style={{
          background: deleted ? 'transparent' : bubbleBg,
          color: deleted ? 'var(--adm-text-muted)' : bubbleColor,
          border: deleted ? '1px dashed var(--adm-border)' : mine ? 'none' : '1px solid var(--adm-border)',
          borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
          padding: images.length > 0 && !message.body ? 4 : '8px 12px',
          fontSize: '0.86rem', lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          opacity: message.pending ? 0.7 : 1,
          boxShadow: deleted ? 'none' : '0 1px 2px rgba(0,0,0,0.08)',
        }}>
          {deleted ? (
            <span style={{ fontStyle: 'italic', fontSize: '0.8rem' }}>Mensagem apagada</span>
          ) : (
            <>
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
                style={{ background: 'none', border: 'none', padding: 0, cursor: conversation.kind === 'group' ? 'pointer' : 'default', display: 'inline-flex', color: allRead ? '#14A9D7' : 'var(--adm-text-muted)' }}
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
          <button type="button" style={actionBtn} title="Reagir" onClick={() => setPickerOpen(o => !o)}><SmilePlus size={13} /></button>
          <button type="button" style={actionBtn} title="Responder" onClick={() => onReply(message)}><CornerUpLeft size={13} /></button>
          {mine && message.kind === 'text' && (
            <button type="button" style={actionBtn} title="Editar" onClick={() => onEdit(message)}><Pencil size={13} /></button>
          )}
          {mine && (
            <button type="button" style={actionBtn} title="Apagar" onClick={() => onDelete(message)}><Trash2 size={13} /></button>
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
